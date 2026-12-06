"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { SelectorSeccion, type SeccionElegida } from "@/components/SelectorSeccion";
import { MapaPosiciones } from "@/components/MapaPosiciones";
import { seccionEstadoPromocion } from "@/lib/api/public";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import type { SeccionEstadoPromocion } from "@/lib/api/tipos";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { ALMOLOYA, numeroSeccion } from "@/lib/territorio/almoloya";
import { clavePosicion, estadoCoincide } from "@/lib/promocion/posiciones";

export default function SeccionPage() {
  return (
    <AuthGuard>
      <Seccion />
    </AuthGuard>
  );
}

function Seccion() {
  const { inicio } = useSesion();
  const router = useRouter();
  const [elegida, setElegida] = useState<SeccionElegida | null>(null);
  const [estado, setEstado] = useState<SeccionEstadoPromocion | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ocupadoRef = useRef(false);
  const promocion = inicio.promocion;
  const puedeCapturar = tieneAmbitoPromocion(inicio, "CAPTURAR") && promocion.contrato_version === "PROMOCION-ALMOLOYA-1";

  if (!tieneAmbitoPromocion(inicio)) {
    return (
      <main>
        <BarraSuperior titulo="Ver sección" volverA="/promocion" />
        <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permisos en Promoción para Almoloya del Río." />
      </main>
    );
  }
  if (promocion.modelo !== "ALMOLOYA_V1" || promocion.plantilla_activa === null) {
    return (
      <main>
        <BarraSuperior titulo="Ver sección" volverA="/promocion" />
        <AvisoError titulo="Plantilla no disponible" mensaje="El servidor no devolvió la plantilla activa de Promoción para Almoloya del Río." />
      </main>
    );
  }
  const plantilla = promocion.plantilla_activa;

  async function consultar(s: SeccionElegida) {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    setCargando(true);
    setError(null);
    setElegida(s);
    try {
      const respuesta = await seccionEstadoPromocion(puertoSupabase, s.fila[0]);
      if (!estadoCoincide(respuesta, { id: s.fila[0], numero: s.fila[1], version: s.versionId, municipio: s.municipio, distrito: s.distrito }, plantilla)) {
        setEstado(null);
        setError("La ocupación no corresponde a la sección y la plantilla activas.");
        return;
      }
      setEstado(respuesta);
    } catch (e) {
      setEstado(null);
      setError(e instanceof ErrorApi ? e.mensaje : "No se pudo consultar la sección.");
    } finally {
      ocupadoRef.current = false;
      setCargando(false);
    }
  }

  const r = estado?.resumen;

  return (
    <main>
      <BarraSuperior titulo="Ver sección" volverA="/promocion" descripcion="Ocupación en vivo" />
      {!estado ? <SelectorSeccion inicio={inicio} onElegir={(s) => void consultar(s)} deshabilitado={cargando} /> : null}
      {error ? <AvisoError titulo="No se pudo consultar" mensaje={error} /> : null}
      {cargando ? (
        <p className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> Consultando la sección…
        </p>
      ) : null}

      {estado && r && elegida ? (
        <>
          <section className="tarjeta" data-testid="resumen-seccion">
            <h2>Sección {numeroSeccion(estado.seccion.numero)} · {ALMOLOYA.nombre}</h2>
            <div className="kpis">
              <div className="kpi">
                <span className="kpi-valor">{r.posiciones_cubiertas}/{r.posiciones_previstas}</span>
                <span className="kpi-etiqueta">puestos cubiertos</span>
              </div>
              <div className="kpi">
                <span className="kpi-valor">{r.enlaces_cubiertos}/{r.metas.enlaces}</span>
                <span className="kpi-etiqueta">enlaces</span>
              </div>
              <div className="kpi">
                <span className="kpi-valor">{r.rfv_cubiertos}/{r.metas.rfv}</span>
                <span className="kpi-etiqueta">RFV</span>
              </div>
              <div className="kpi">
                <span className="kpi-valor">{r.familiares_cobertura_minima}/{r.metas.familiares_minimos}</span>
                <span className="kpi-etiqueta">cobertura mínima familiar</span>
              </div>
            </div>
            <p className="pista">
              {r.candidaturas_provisionales} candidaturas provisionales · {r.excedentes} excedentes · {r.retenidas} retenidas.
              Puestos familiares cubiertos: {r.familiares_cubiertos}.
            </p>
          </section>
          <section className="tarjeta">
            <h2>Puestos de la sección</h2>
            <MapaPosiciones
              seccionId={estado.seccion.seccion_version_id}
              metas={r.metas}
              roles={promocion.roles}
              cupo={promocion.candidaturas_por_puesto}
              ocupacion={estado.ocupacion}
              rolInicial="ENLACE"
              deshabilitado={cargando}
              onElegir={
                puedeCapturar
                  ? (posicion) => {
                      const q = new URLSearchParams({
                        sv: String(elegida.fila[0]),
                        numero: String(elegida.fila[1]),
                        municipio: String(elegida.municipio),
                        distrito: String(elegida.distrito),
                        version: String(elegida.versionId),
                        posicion: clavePosicion(elegida.fila[0], posicion),
                      });
                      router.push(`/promocion/capturar?${q.toString()}`);
                    }
                  : undefined
              }
            />
          </section>

          <div className="opciones">
            <button type="button" className="boton secundario" disabled={cargando} onClick={() => void consultar(elegida)}>Actualizar</button>
            <button type="button" className="boton secundario" disabled={cargando} onClick={() => { setEstado(null); setElegida(null); }}>Otra sección</button>
            <Link className="boton secundario" href="/promocion/avance" prefetch={false}>Ver avance general</Link>
          </div>
        </>
      ) : null}
    </main>
  );
}
