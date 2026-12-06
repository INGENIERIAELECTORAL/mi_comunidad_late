"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AvisoError } from "@/components/AvisoError";
import { catalogoTerritorial } from "@/lib/api/public";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import type { Accion, FilaSeccion, Inicio } from "@/lib/api/tipos";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { ALMOLOYA, esSeccionAlmoloya, numeroSeccion } from "@/lib/territorio/almoloya";

export type SeccionElegida = { fila: FilaSeccion; municipio: number; distrito: number; versionId: number };

export function SelectorSeccion({ inicio, accion, onElegir, deshabilitado = false }: {
  inicio: Inicio;
  accion?: Accion;
  onElegir: (s: SeccionElegida) => void;
  deshabilitado?: boolean;
}) {
  const versionId = inicio.territorio.activa?.version_id ?? null;
  const autorizado = tieneAmbitoPromocion(inicio, accion);
  const [secciones, setSecciones] = useState<FilaSeccion[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ocupadoRef = useRef(false);

  const cargar = useCallback(async () => {
    if (ocupadoRef.current || !autorizado || versionId === null) return;
    ocupadoRef.current = true;
    setCargando(true);
    setError(null);
    try {
      const catalogo = await catalogoTerritorial(puertoSupabase, {
        p_modulo: "PROMOCION",
        p_version_id: versionId,
        p_municipio_clave: ALMOLOYA.municipio,
        p_distrito_local: ALMOLOYA.distritoLocal,
      });
      if (catalogo.version_id !== versionId || catalogo.municipio_clave !== ALMOLOYA.municipio || catalogo.distrito_local !== ALMOLOYA.distritoLocal) {
        setError("El catálogo no corresponde al territorio activo.");
        return;
      }
      setSecciones(catalogo.secciones.filter((s) => esSeccionAlmoloya(s[1])).sort((a, b) => a[1] - b[1]));
    } catch (e) {
      setError(e instanceof ErrorApi ? e.mensaje : "No se pudieron cargar las secciones.");
    } finally {
      ocupadoRef.current = false;
      setCargando(false);
    }
  }, [autorizado, versionId]);

  useEffect(() => {
    queueMicrotask(() => void cargar());
  }, [cargar]);

  if (versionId === null) return <AvisoError titulo="Sin versión territorial activa" mensaje="El servidor no tiene una versión de territorio activa." />;
  if (!autorizado) return <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permiso para este territorio." />;

  return (
    <section className="tarjeta">
      <h2>Elige una sección · {ALMOLOYA.nombre}</h2>
      {error ? <AvisoError titulo="No se pudo continuar" mensaje={error} /> : null}
      {cargando ? <p role="status" className="estado-proceso"><span className="indicador" aria-hidden="true" /> Cargando secciones…</p> : null}
      {secciones?.length === 0 ? <p className="aviso">El catálogo autorizado no devolvió secciones.</p> : null}
      {secciones && secciones.length > 0 ? (
        <ul className="fichas grandes">
          {secciones.map((fila) => (
            <li key={fila[0]}>
              <button
                type="button"
                className="ficha-boton"
                disabled={cargando || deshabilitado}
                onClick={() => onElegir({ fila, municipio: ALMOLOYA.municipio, distrito: ALMOLOYA.distritoLocal, versionId })}
              >
                {numeroSeccion(fila[1])}
              </button>
            </li>
          ))}
        </ul>
      ) : (error || secciones?.length === 0) && (
        <button type="button" className="boton" disabled={cargando || deshabilitado} onClick={() => void cargar()}>
          Reintentar secciones
        </button>
      )}
    </section>
  );
}
