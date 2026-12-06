import type { FilaSeccion, Inicio } from "@/lib/api/tipos";
import type { SeccionElegida } from "@/components/SelectorSeccion";
import { ALMOLOYA, esSeccionAlmoloya } from "@/lib/territorio/almoloya";

/**
 * Preselección territorial segura (corrección C-4). Los parámetros de URL son
 * sólo una PISTA: la sección definitiva se toma de la fila que devuelve
 * `captura_catalogo_territorial` para (versión activa, municipio, distrito).
 * Si la fila no existe, el número no coincide o la versión no es la activa,
 * se rechaza y la persona elige a mano.
 */
export type PistaPreseleccion = { sv: number; numero: number; municipio: number; distrito: number; version: number | null };

export function leerPista(params: { get(k: string): string | null }): PistaPreseleccion | null {
  const n = (k: string) => {
    const v = params.get(k);
    if (v === null || v === "") return NaN;
    return Number(v);
  };
  const sv = n("sv");
  const numero = n("numero");
  const municipio = n("municipio");
  const distrito = n("distrito");
  const versionCruda = params.get("version");
  const version = versionCruda === null || versionCruda === "" ? null : Number(versionCruda);
  if (![sv, numero, municipio, distrito].every((x) => Number.isSafeInteger(x) && x > 0)) return null;
  if (version !== null && !Number.isSafeInteger(version)) return null;
  return { sv, numero, municipio, distrito, version };
}

export type ResultadoPreseleccion = { ok: true; seccion: SeccionElegida } | { ok: false; motivo: "VERSION_OBSOLETA" | "FUERA_DE_AMBITO" | "SECCION_INEXISTENTE" | "NUMERO_NO_COINCIDE" };

/**
 * Verifica la pista contra la versión activa de `captura_inicio` y las filas
 * reales del catálogo autorizado para ese municipio y distrito.
 */
export function verificarPreseleccion(
  pista: PistaPreseleccion,
  inicio: Inicio,
  catalogo: { municipio: number; distrito: number; versionId: number; secciones: FilaSeccion[] },
): ResultadoPreseleccion {
  const activa = inicio.territorio.activa?.version_id ?? null;
  if (activa === null || (pista.version !== null && pista.version !== activa) || catalogo.versionId !== activa) return { ok: false, motivo: "VERSION_OBSOLETA" };
  if (catalogo.municipio !== ALMOLOYA.municipio || catalogo.distrito !== ALMOLOYA.distritoLocal
    || catalogo.municipio !== pista.municipio || catalogo.distrito !== pista.distrito) return { ok: false, motivo: "FUERA_DE_AMBITO" };
  const fila = catalogo.secciones.find((s) => s[0] === pista.sv);
  if (!fila) return { ok: false, motivo: "SECCION_INEXISTENTE" };
  if (fila[1] !== pista.numero || !esSeccionAlmoloya(fila[1])) return { ok: false, motivo: "NUMERO_NO_COINCIDE" };
  // La sección definitiva es la FILA del catálogo, no la pista.
  return { ok: true, seccion: { fila, municipio: catalogo.municipio, distrito: catalogo.distrito, versionId: catalogo.versionId } };
}

export function mensajePreseleccion(motivo: Exclude<ResultadoPreseleccion, { ok: true }>["motivo"]): string {
  switch (motivo) {
    case "VERSION_OBSOLETA":
      return "La versión del territorio cambió desde que abriste la sección. Elige la sección de nuevo.";
    case "FUERA_DE_AMBITO":
      return "La sección indicada no corresponde al municipio y distrito autorizados. Elige la sección de nuevo.";
    case "SECCION_INEXISTENTE":
      return "La sección indicada no existe en el catálogo autorizado. Elige la sección de nuevo.";
    case "NUMERO_NO_COINCIDE":
      return "El enlace traía una sección que no coincide con el catálogo. Elige la sección de nuevo.";
  }
}
