import type { Inicio, Permiso } from "@/lib/api/tipos";
import type { ZonaDetalle } from "@/lib/schemas/defensa";
import { ALMOLOYA, esSeccionAlmoloya, permisoCubreAlmoloya } from "@/lib/territorio/almoloya";

/**
 * El ámbito operativo se fija en Almoloya. El servidor vuelve a comprobar el
 * permiso al consultar las zonas y al recibir capturas.
 */
export function opcionesTerritorioDefensa(inicio: Inicio, accion?: "CAPTURAR" | "CONSULTAR"): { municipios: number[]; distritos: number[]; soloConsulta: boolean } {
  const permisos = inicio.permisos.filter((p) => p.modulo === "DEFENSA" && permisoCubreAlmoloya(p));
  const autorizado = permisos.some((p) => accion === undefined || p.accion === accion);
  return {
    municipios: autorizado ? [ALMOLOYA.municipio] : [],
    distritos: autorizado ? [ALMOLOYA.distritoLocal] : [],
    soloConsulta: !permisos.some((p) => p.accion === "CAPTURAR"),
  };
}

// ------------------------------------------------------------------
// Dónde puede CAPTURAR la cuenta (no sólo consultar)
// ------------------------------------------------------------------
//
// `get_zona_detalle` devuelve las secciones donde la cuenta tiene CONSULTAR
// **o** CAPTURAR, y `ambito_completo` dice que esas autorizaciones cubren toda
// la zona. Eso no basta para capturar: aquí se reproduce la regla de
// `comun.seccion_en_ambito` (ENTIDAD, o MUNICIPIO = municipio_ine, o
// DISTRITO_LOCAL = distrito_local de la sección) exclusivamente para la acción
// CAPTURAR. Es sólo para no ofrecer botones que van a fallar: el servidor
// sigue decidiendo (42501 si no autoriza).

export type SeccionUbicada = { municipio_ine: number; distrito_local: number };

export function capturaEnSeccion(permisos: Permiso[], s: SeccionUbicada): boolean {
  return s.municipio_ine === ALMOLOYA.municipio && s.distrito_local === ALMOLOYA.distritoLocal &&
    permisos.some((p) => p.modulo === "DEFENSA" && p.accion === "CAPTURAR" && permisoCubreAlmoloya(p));
}

type DetalleMinimo = Pick<ZonaDetalle, "ambito_completo"> & { zona: { distrito_local: number }; secciones: { seccion: number; municipio_ine: number; casillas: { casilla_uid: number }[] }[] };

export function zonaEsAlmoloya(detalle: DetalleMinimo): boolean {
  return detalle.zona.distrito_local === ALMOLOYA.distritoLocal && detalle.secciones.length > 0 &&
    detalle.secciones.every((s) => s.municipio_ine === ALMOLOYA.municipio && esSeccionAlmoloya(s.seccion));
}

/** RG: la zona completa está a la vista Y la cuenta tiene CAPTURAR en todas sus secciones. */
export function capturaRgEnZona(permisos: Permiso[], detalle: DetalleMinimo): boolean {
  if (!detalle.ambito_completo || detalle.secciones.length === 0) return false;
  return detalle.secciones.every((s) => capturaEnSeccion(permisos, { municipio_ine: s.municipio_ine, distrito_local: detalle.zona.distrito_local }));
}

/** RC: CAPTURAR en la sección a la que pertenece esa casilla. `false` si la casilla no está en el detalle. */
export function capturaRcEnCasilla(permisos: Permiso[], detalle: DetalleMinimo, casillaUid: number): boolean {
  const s = detalle.secciones.find((x) => x.casillas.some((c) => c.casilla_uid === casillaUid));
  return s !== undefined && capturaEnSeccion(permisos, { municipio_ine: s.municipio_ine, distrito_local: detalle.zona.distrito_local });
}
