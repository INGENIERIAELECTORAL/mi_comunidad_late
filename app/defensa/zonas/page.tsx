"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { IndicadoresAvance } from "@/components/defensa/Indicadores";
import { zonas as rpcZonas } from "@/lib/api/defensa";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import type { ZonaResumen } from "@/lib/schemas/defensa";
import { opcionesTerritorioDefensa } from "@/lib/permisos/ambito-defensa";
import { ALMOLOYA } from "@/lib/territorio/almoloya";

/**
 * Zonas RG del municipio. El servidor devuelve el ámbito autorizado de la
 * cuenta y las claves e identificadores de la organización vigente.
 */
export default function ZonasPage() {
  return (
    <AuthGuard>
      <Zonas />
    </AuthGuard>
  );
}

const LIMITE = 50;

function Zonas() {
  const { inicio } = useSesion();
  const conAcceso = opcionesTerritorioDefensa(inicio).distritos.length > 0;
  const [lista, setLista] = useState<ZonaResumen[] | null>(null);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [pendientesRc, setPendientesRc] = useState<Record<string, number> | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ocupadoRef = useRef(false);

  const pedir = useCallback(
    async (despuesDe: string | null) => {
      if (ocupadoRef.current || !conAcceso) return;
      ocupadoRef.current = true;
      setCargando(true);
      setError(null);
      try {
        const r = await rpcZonas(puertoSupabase, {
          p_cuenta_id: inicio.cuenta.cuenta_id,
          p_distrito_local: ALMOLOYA.distritoLocal,
          p_municipio_ine: ALMOLOYA.municipio,
          p_despues_de: despuesDe,
          p_limite: LIMITE,
        });
        setPendientesRc(r.pendientes_rc_ambito);
        setLista((previa) => (despuesDe === null ? r.zonas : [...(previa ?? []), ...r.zonas]));
        setSiguiente(r.siguiente);
      } catch (e) {
        setError(e instanceof ErrorApi ? e.mensaje : "No se pudieron cargar las zonas.");
      } finally {
        ocupadoRef.current = false;
        setCargando(false);
      }
    },
    [conAcceso, inicio.cuenta.cuenta_id],
  );

  if (!conAcceso) {
    return (
      <main>
        <BarraSuperior titulo="Zonas RG" volverA="/defensa" />
        <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permisos de Defensa en Almoloya del Río." />
      </main>
    );
  }

  const totalPendientes = pendientesRc ? Object.values(pendientesRc).reduce((a, b) => a + b, 0) : 0;

  return (
    <main>
      <BarraSuperior titulo="Zonas RG" volverA="/defensa" descripcion={`${ALMOLOYA.nombre} · Distrito local ${ALMOLOYA.distritoLocal}`} />

      <section className="tarjeta">
        <p>Cada zona tiene un puesto RG titular y uno suplente.</p>
        <button type="button" className="boton" disabled={cargando} aria-busy={cargando} onClick={() => void pedir(null)}>
          {cargando && lista === null ? (
            <>
              <span className="indicador" aria-hidden="true" /> Cargando zonas…
            </>
          ) : (
            error ? "Volver a intentar" : lista ? "Actualizar zonas" : "Ver zonas"
          )}
        </button>
      </section>

      {error ? <AvisoError titulo="No se pudo consultar" mensaje={error} /> : null}

      {lista ? (
        <section className="tarjeta" data-testid="lista-zonas">
          <h2>
            {lista.length} zona{lista.length === 1 ? "" : "s"}
            {siguiente ? " (hay más)" : ""}
          </h2>
          {totalPendientes > 0 ? <p className="pista">{totalPendientes} RC de tu ámbito sin asignar.</p> : null}
          {lista.length === 0 ? (
            <p className="pista">El servidor no devolvió zonas para este distrito con tu permiso.</p>
          ) : (
            <ul className="lista">
              {lista.map((z) => (
                <li key={z.zona_uid} className="zona-fila" data-testid={`zona-${z.zona_uid}`}>
                  <div className="zona-titulo">
                    <strong>
                      Zona {z.clave_rg}
                      {z.etiqueta ? ` · ${z.etiqueta}` : ""}
                    </strong>
                    {z.avance?.parcial ? <span className="etiqueta">ámbito parcial</span> : null}
                  </div>
                  <IndicadoresAvance avance={z.avance} compacto />
                  {z.pendiente_refresco ? <span className="pista">avance pendiente de recalcular</span> : null}
                  <Link className="boton secundario" href={`/defensa/zona?uid=${z.zona_uid}`} prefetch={false}>
                    Ver zona
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {siguiente ? (
            <button type="button" className="boton secundario" disabled={cargando} aria-busy={cargando} onClick={() => void pedir(siguiente)}>
              {cargando ? "Cargando más…" : "Cargar más zonas"}
            </button>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
