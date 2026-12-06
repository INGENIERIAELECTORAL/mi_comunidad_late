"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { avanceResumenPromocion } from "@/lib/api/public";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { ALMOLOYA, esSeccionAlmoloya, numeroSeccion } from "@/lib/territorio/almoloya";
import { AVANCE_INICIAL, datosVisibles, reducirAvance } from "@/lib/promocion/avance-estado";

export default function AvancePage() {
  return (
    <AuthGuard>
      <Avance />
    </AuthGuard>
  );
}

function Avance() {
  const { inicio } = useSesion();
  const autorizado = tieneAmbitoPromocion(inicio);
  const [estado, despachar] = useReducer(reducirAvance, AVANCE_INICIAL);
  const solicitudRef = useRef(0);
  const datos = datosVisibles(estado);

  const cargar = useCallback(async () => {
    if (!autorizado) return;
    const solicitud = ++solicitudRef.current;
    const desglose = "TOTAL";
    despachar({ tipo: "pedir", desglose });
    try {
      const cuerpo = await avanceResumenPromocion(puertoSupabase, desglose);
      if (cuerpo.secciones.some((s) => s.municipio_clave !== ALMOLOYA.municipio || s.distrito_local !== ALMOLOYA.distritoLocal || !esSeccionAlmoloya(s.numero))) {
        despachar({ tipo: "error", solicitud, mensaje: "El servidor devolvió un avance de otro territorio." });
        return;
      }
      despachar({ tipo: "respuesta", solicitud, desglose, cuerpo });
    } catch (e) {
      despachar({ tipo: "error", solicitud, mensaje: e instanceof ErrorApi ? e.mensaje : "No se pudo consultar el avance." });
    }
  }, [autorizado]);

  useEffect(() => {
    queueMicrotask(() => void cargar());
  }, [cargar]);

  if (!autorizado) {
    return (
      <main>
        <BarraSuperior titulo="Avance de Promoción" volverA="/promocion" />
        <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permisos en Promoción para Almoloya del Río." />
      </main>
    );
  }

  const total = datos?.total;
  const porcentaje = datos?.porcentaje;

  return (
    <main>
      <BarraSuperior titulo="Avance de Promoción" volverA="/promocion" descripcion={ALMOLOYA.nombre} />

      {estado.error ? <AvisoError titulo="No se pudo consultar el avance" mensaje={estado.error} /> : null}
      {estado.cargando ? (
        <p className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> Consultando el avance…
        </p>
      ) : null}

      {datos && total ? (
        <>
          <section className="tarjeta" data-testid="avance-total" data-desglose={datos.desglose}>
            <h2>Puestos cubiertos</h2>
            <div className="kpis">
              <div className="kpi">
                <span className="kpi-valor">{total.cubiertas}/{total.previstas}</span>
                <span className="kpi-etiqueta">{typeof porcentaje === "number" ? `${porcentaje}% de la meta` : "puestos cubiertos"}</span>
              </div>
              <div className="kpi">
                <span className="kpi-valor">{total.enlaces}/{total.enlaces_meta}</span>
                <span className="kpi-etiqueta">enlaces</span>
              </div>
              <div className="kpi">
                <span className="kpi-valor">{total.rfv}/{total.rfv_meta}</span>
                <span className="kpi-etiqueta">RFV</span>
              </div>
              <div className="kpi">
                <span className="kpi-valor">{total.familiares_cobertura}/{total.familiares_meta}</span>
                <span className="kpi-etiqueta">cobertura mínima familiar</span>
              </div>
            </div>
            {typeof porcentaje === "number" ? <div className="barra" aria-hidden="true"><span style={{ width: `${porcentaje}%` }} /></div> : null}
            <p className="pista">Puestos familiares cubiertos: {total.familiares}. RFV con el mínimo familiar: {total.rfv_con_minimo}.</p>
            <p className="pista">{total.candidaturas} candidaturas provisionales · {total.excedentes} excedentes · {total.retenidas} retenidas.</p>
          </section>

          <section className="tarjeta" data-testid="avance-secciones">
            <h2>Por sección</h2>
            {datos.secciones.length === 0 ? <p className="pista">El servidor no devolvió secciones.</p> : (
              <ul className="lista">
                {datos.secciones.map(({ numero, seccion_version_id, resumen: r }) => (
                  <li key={seccion_version_id}>
                    <strong>Sección {numeroSeccion(numero)}</strong> · {r.posiciones_cubiertas}/{r.posiciones_previstas} puestos
                    <div className="pista">Enlaces {r.enlaces_cubiertos}/{r.metas.enlaces} · RFV {r.rfv_cubiertos}/{r.metas.rfv} · cobertura familiar {r.familiares_cobertura_minima}/{r.metas.familiares_minimos}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
      <button type="button" className="boton secundario" disabled={estado.cargando} onClick={() => void cargar()}>
        {datos ? "Actualizar" : "Reintentar"}
      </button>
    </main>
  );
}
