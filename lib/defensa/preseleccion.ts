import type { ContextoDefensa } from "@/lib/captura/contexto";
import type { CatalogoVersionDefensa, ZonaDetalle } from "@/lib/schemas/defensa";
import type { Permiso } from "@/lib/api/tipos";
import { capturaRcEnCasilla, capturaRgEnZona, zonaEsAlmoloya } from "@/lib/permisos/ambito-defensa";
import { numeroSeccion } from "@/lib/territorio/almoloya";

/**
 * Preselección segura de Defensa: la URL (zona, rol, calidad, casilla, versión)
 * es sólo una pista. El contexto definitivo se arma con lo que devuelve
 * `get_zona_detalle` (zona autorizada, casilla operable dentro de ella) y la
 * versión activa de `get_catalogo_version`.
 */
export type PistaDefensa = { zona: number; rol: "RG" | "RC"; calidad: "TITULAR" | "SUPLENTE"; casilla: number | null; version: number | null };

export function leerPistaDefensa(params: { get(k: string): string | null }): PistaDefensa | null {
  const zona = Number(params.get("zona"));
  const rol = params.get("rol");
  const calidad = params.get("calidad");
  const casillaCruda = params.get("casilla");
  const versionCruda = params.get("version");
  if (!Number.isSafeInteger(zona) || zona <= 0) return null;
  if (rol !== "RG" && rol !== "RC") return null;
  if (calidad !== "TITULAR" && calidad !== "SUPLENTE") return null;
  const casilla = casillaCruda === null || casillaCruda === "" ? null : Number(casillaCruda);
  if (casilla !== null && (!Number.isSafeInteger(casilla) || casilla <= 0)) return null;
  const version = versionCruda === null || versionCruda === "" ? null : Number(versionCruda);
  if (version !== null && !Number.isSafeInteger(version)) return null;
  if (rol === "RC" && casilla === null) return null;
  if (rol === "RG" && casilla !== null) return null;
  return { zona, rol, calidad, casilla, version };
}

export type ObjetivoVerificado = {
  org_version_id: number;
  zona_uid: number;
  casilla_uid: number | null;
  rol: "RG" | "RC";
  calidad: "TITULAR" | "SUPLENTE";
  etiqueta: string;
};

export type MotivoRechazo = "VERSION_OBSOLETA" | "ZONA_DISTINTA" | "AMBITO_PARCIAL_RG" | "CATALOGO_RC_PENDIENTE" | "CASILLA_INEXISTENTE" | "SIN_CAPTURAR_RG" | "SIN_CAPTURAR_RC";
export type ResultadoObjetivo = { ok: true; objetivo: ObjetivoVerificado } | { ok: false; motivo: MotivoRechazo };

/**
 * `permisos` (de `captura_inicio`) distingue consultar de capturar: el detalle
 * de zona incluye secciones donde la cuenta sólo CONSULTA, así que
 * `ambito_completo` no autoriza por sí solo. RG exige CAPTURAR en todas las
 * secciones de la zona; RC, en la sección de la casilla.
 */
export function verificarObjetivo(pista: PistaDefensa, detalle: ZonaDetalle, catalogo: CatalogoVersionDefensa, permisos: Permiso[]): ResultadoObjetivo {
  if (!catalogo.territorio_compatible || detalle.org_version_id !== catalogo.org_version_id || (pista.version !== null && pista.version !== catalogo.org_version_id)) return { ok: false, motivo: "VERSION_OBSOLETA" };
  if (detalle.zona.zona_uid !== pista.zona || !zonaEsAlmoloya(detalle)) return { ok: false, motivo: "ZONA_DISTINTA" };
  const base = `DL ${detalle.zona.distrito_local} · Zona ${detalle.zona.clave_rg}`;
  if (pista.rol === "RG") {
    if (!detalle.ambito_completo) return { ok: false, motivo: "AMBITO_PARCIAL_RG" };
    if (!capturaRgEnZona(permisos, detalle)) return { ok: false, motivo: "SIN_CAPTURAR_RG" };
    return { ok: true, objetivo: { org_version_id: detalle.org_version_id, zona_uid: detalle.zona.zona_uid, casilla_uid: null, rol: "RG", calidad: pista.calidad, etiqueta: base } };
  }
  if (detalle.secciones.every((s) => s.casillas.length === 0)) return { ok: false, motivo: "CATALOGO_RC_PENDIENTE" };
  for (const s of detalle.secciones) {
    const c = s.casillas.find((x) => x.casilla_uid === pista.casilla);
    if (c) {
      if (!capturaRcEnCasilla(permisos, detalle, c.casilla_uid)) return { ok: false, motivo: "SIN_CAPTURAR_RC" };
      return { ok: true, objetivo: { org_version_id: detalle.org_version_id, zona_uid: detalle.zona.zona_uid, casilla_uid: c.casilla_uid, rol: "RC", calidad: pista.calidad, etiqueta: `${base} · Sección ${numeroSeccion(s.seccion)} · Casilla ${c.etiqueta}` } };
    }
  }
  return { ok: false, motivo: "CASILLA_INEXISTENTE" };
}

export function mensajeObjetivo(motivo: MotivoRechazo): string {
  switch (motivo) {
    case "SIN_CAPTURAR_RG":
      return "Tu cuenta puede consultar esta zona, pero no tiene permiso de captura en todas sus secciones: no puedes registrar RG aquí.";
    case "SIN_CAPTURAR_RC":
      return "Tu cuenta puede consultar esta sección, pero no tiene permiso de captura en ella: no puedes registrar RC en esta casilla.";
    case "VERSION_OBSOLETA":
      return "La versión organizativa cambió desde que abriste la zona. Vuelve a elegir desde la lista de zonas.";
    case "ZONA_DISTINTA":
      return "La zona indicada no coincide con la consultada. Vuelve a elegir desde la lista de zonas.";
    case "AMBITO_PARCIAL_RG":
      return "Tu cuenta no cubre todas las secciones de esta zona: no puedes capturar RG aquí, sólo RC de tus secciones.";
    case "CATALOGO_RC_PENDIENTE":
      return "Catálogo de casillas RC pendiente.";
    case "CASILLA_INEXISTENTE":
      return "La casilla indicada no es operable en esta zona para tu cuenta. Vuelve a elegir desde la zona.";
  }
}

export function contextoDesdeObjetivo(o: ObjetivoVerificado, cuentaId: string, vinculo: { id: string; version: number; nombre: string }): ContextoDefensa {
  return {
    modulo: "DEFENSA",
    org_version_id: o.org_version_id,
    cuenta_id: cuentaId,
    rol: o.rol,
    calidad: o.calidad,
    zona_uid: o.rol === "RG" ? o.zona_uid : null,
    casilla_uid: o.rol === "RC" ? o.casilla_uid : null,
    etiqueta: o.etiqueta,
    vinculo,
  };
}
