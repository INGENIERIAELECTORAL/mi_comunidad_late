"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { Cargando } from "@/components/Cargando";
import { IndicadoresAvance } from "@/components/defensa/Indicadores";
import { zonaDetalle as rpcZonaDetalle } from "@/lib/api/defensa";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import { cupoDe, type CatalogoVersionDefensa, type ZonaDetalle } from "@/lib/schemas/defensa";
import { cargarVersionDefensa } from "@/lib/defensa/version-store";
import { capturaRcEnCasilla, capturaRgEnZona, opcionesTerritorioDefensa, zonaEsAlmoloya } from "@/lib/permisos/ambito-defensa";
import { ALMOLOYA, numeroSeccion } from "@/lib/territorio/almoloya";

/**
 * Detalle de una zona RG: secciones autorizadas, casillas RC operables con sus
 * cupos (titular + suplente) y ocupación. Desde aquí se elige QUÉ capturar:
 * RG titular/suplente de la zona, o RC titular/suplente de una casilla.
 * La ocupación es un conteo anónimo del servidor; el cupo por calidad sale de
 * las reglas aprobadas (`get_catalogo_version`).
 */
export default function ZonaPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<Cargando texto="Preparando la pantalla…" />}>
        <Zona />
      </Suspense>
    </AuthGuard>
  );
}

function Zona() {
  const { auth, inicio } = useSesion();
  const params = useSearchParams();
  const router = useRouter();
  const uid = Number(params.get("uid"));
  const [detalle, setDetalle] = useState<ZonaDetalle | null>(null);
  const [catalogo, setCatalogo] = useState<CatalogoVersionDefensa | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Cada petición lleva su número; sólo la más reciente puede pintar. Así una
  // respuesta tardía de otro `uid` no sobreescribe la zona que se está viendo,
  // y cambiar de zona nunca queda bloqueado por una consulta anterior en vuelo.
  const peticionRef = useRef(0);
  const territorio = opcionesTerritorioDefensa(inicio);
  const conAcceso = territorio.distritos.length > 0;
  const puedeCapturar = !territorio.soloConsulta;

  const cargar = useCallback(async () => {
    if (!conAcceso || !Number.isSafeInteger(uid) || uid <= 0) return;
    const mia = ++peticionRef.current;
    setDetalle(null);
    setCatalogo(null);
    setCargando(true);
    setError(null);
    try {
      const [d, c] = await Promise.all([
        rpcZonaDetalle(puertoSupabase, { p_cuenta_id: inicio.cuenta.cuenta_id, p_zona_uid: uid }),
        cargarVersionDefensa(puertoSupabase, auth.userId),
      ]);
      if (mia !== peticionRef.current) return; // llegó tarde: ya se pidió otra zona
      if (d.zona.zona_uid !== uid || !zonaEsAlmoloya(d)) {
        throw new ErrorApi("get_zona_detalle", "RESPUESTA_INVALIDA", "zona fuera del catálogo solicitado", null, "consulta");
      }
      if (d.org_version_id !== c.org_version_id || !c.territorio_compatible) {
        setError("El catálogo y la zona tienen versiones distintas. Vuelve a intentar.");
        return;
      }
      setDetalle(d);
      setCatalogo(c);
    } catch (e) {
      if (mia !== peticionRef.current) return;
      setError(e instanceof ErrorApi ? e.mensaje : "No se pudo consultar la zona.");
    } finally {
      if (mia === peticionRef.current) setCargando(false);
    }
  }, [auth.userId, conAcceso, inicio.cuenta.cuenta_id, uid]);

  useEffect(() => {
    queueMicrotask(() => void cargar());
  }, [cargar]);

  // Permiso de CAPTURA territorial (no basta consultar): RG en toda la zona; RC por sección.
  const puedeRg = detalle !== null && puedeCapturar && capturaRgEnZona(inicio.permisos, detalle);

  if (!conAcceso) {
    return (
      <main>
        <BarraSuperior titulo="Zona" volverA="/defensa" />
        <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permisos de Defensa en Almoloya del Río." />
      </main>
    );
  }
  if (!Number.isSafeInteger(uid) || uid <= 0) {
    return (
      <main>
        <BarraSuperior titulo="Zona" volverA="/defensa/zonas" />
        <AvisoError titulo="Zona no indicada" mensaje="Vuelve a la lista y elige una zona." />
      </main>
    );
  }

  const irACapturar = (rol: "RG" | "RC", calidad: "TITULAR" | "SUPLENTE", casilla?: number) => {
    if (!detalle) return;
    const q = new URLSearchParams({ zona: String(detalle.zona.zona_uid), rol, calidad, version: String(detalle.org_version_id) });
    if (casilla !== undefined) q.set("casilla", String(casilla));
    router.push(`/defensa/capturar?${q.toString()}`);
  };

  const cupoRgT = cupoDe(catalogo, "RG", "TITULAR", null);
  const cupoRgS = cupoDe(catalogo, "RG", "SUPLENTE", null);
  const rgEspacios = (cupoRgT?.espacios ?? 0) + (cupoRgS?.espacios ?? 0);
  const hayCasillas = detalle?.secciones.some((s) => s.casillas.length > 0) ?? false;

  return (
    <main>
      <BarraSuperior titulo={detalle ? `Zona ${detalle.zona.clave_rg}` : "Zona"} volverA="/defensa/zonas" descripcion={detalle ? `${ALMOLOYA.nombre} · Distrito local ${detalle.zona.distrito_local}` : undefined} />

      {cargando ? (
        <p className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> Consultando la zona…
        </p>
      ) : null}
      {error ? (
        <>
          <AvisoError titulo="No se pudo consultar" mensaje={error} />
          <button type="button" className="boton secundario" onClick={() => void cargar()}>
            Volver a intentar
          </button>
        </>
      ) : null}

      {detalle ? (
        <>
          <section className="tarjeta" data-testid="zona-rg">
            <h2>Representante general (RG)</h2>
            {!detalle.ambito_completo ? (
              <div className="aviso">
                <strong>Ámbito parcial.</strong> Para capturar RG, tu cuenta necesita permiso de captura en todas las secciones de la zona.
              </div>
            ) : null}
            <IndicadoresAvance avance={detalle.avance} />
            {detalle.pendiente_refresco ? <p className="pista">Avance pendiente de recalcular por el servidor.</p> : null}
            <p className="pista">
              {rgEspacios > 0 ? `Puestos RG: ${rgEspacios} (titular y suplente)` : "Cupos RG pendientes"}
              {cupoRgT ? `. Cada puesto admite hasta ${cupoRgT.candidaturasPorEspacio} candidaturas provisionales` : ""}.
            </p>
            {puedeCapturar && detalle.ambito_completo && !puedeRg ? (
              <div className="aviso" data-testid="rg-solo-consulta">
                Tu cuenta puede consultar esta zona completa, pero no tiene permiso de captura en todas sus secciones: el RG no se ofrece aquí.
              </div>
            ) : null}
            {puedeRg ? (
              <div className="casilla-acciones">
                <button type="button" className="boton" onClick={() => irACapturar("RG", "TITULAR")}>
                  Capturar RG titular
                </button>
                <button type="button" className="boton secundario" onClick={() => irACapturar("RG", "SUPLENTE")}>
                  Capturar RG suplente
                </button>
              </div>
            ) : null}
          </section>

          <section className="tarjeta" data-testid="zona-casillas">
            <h2>Secciones y casillas RC</h2>
            {hayCasillas ? (
              <p className="pista">Cada casilla tiene un espacio titular y uno suplente. La coordinación confirma las asignaciones internas.</p>
            ) : (
              <p className="pista">Catálogo de casillas RC pendiente.</p>
            )}
            {detalle.secciones.map((s) => (
              <div key={s.seccion_id} className="posiciones-grupo" data-testid={`seccion-${s.seccion}`}>
                <p className="subtitulo">
                  Sección {numeroSeccion(s.seccion)}
                  {s.casillas.length > 0 && s.avance?.rc_espacios !== undefined && s.avance?.rc_espacios !== null ? ` · RC ${s.avance.rc_espacios_cubiertos ?? 0}/${s.avance.rc_espacios}` : ""}
                </p>
                {s.casillas.map((c) => {
                  const llena = c.espacios !== null && c.ocupados >= c.espacios;
                  const cupoT = cupoDe(catalogo, "RC", "TITULAR", c.tipo);
                  const puedeRc = puedeCapturar && capturaRcEnCasilla(inicio.permisos, detalle, c.casilla_uid);
                  return (
                    <div key={c.casilla_uid} className={`casilla${llena ? " llena" : ""}`} data-testid={`casilla-${c.casilla_uid}`}>
                      <div className="casilla-cab">
                        <strong>
                          Casilla {c.etiqueta} <span className="pista">({c.tipo})</span>
                        </strong>
                        <span className="cupo-chip">
                          {c.ocupados}/{c.espacios ?? "?"} ocupados
                        </span>
                      </div>
                      <span className="pista">
                        {c.confirmados} confirmados internamente{cupoT ? ` · hasta ${cupoT.candidaturasPorEspacio} candidaturas por espacio` : ""}
                        {llena ? " · espacios ocupados: una captura nueva quedará como candidatura adicional o excedente" : ""}
                      </span>
                      {puedeCapturar && !puedeRc ? <span className="pista">Sólo consulta en esta sección: sin permiso de captura.</span> : null}
                      {puedeRc ? (
                        <div className="casilla-acciones">
                          <button type="button" className="boton" onClick={() => irACapturar("RC", "TITULAR", c.casilla_uid)}>
                            RC titular
                          </button>
                          <button type="button" className="boton secundario" onClick={() => irACapturar("RC", "SUPLENTE", c.casilla_uid)}>
                            RC suplente
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </section>

          <div className="opciones">
            <button type="button" className="boton secundario" disabled={cargando} onClick={() => void cargar()}>
              Actualizar
            </button>
            <Link className="boton secundario" href="/pendientes" prefetch={false}>
              Pendientes y acuses
            </Link>
          </div>
        </>
      ) : null}
    </main>
  );
}
