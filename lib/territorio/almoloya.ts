import type { Permiso } from "@/lib/api/tipos";

export const ALMOLOYA = {
  entidad: 15,
  municipio: 6,
  nombre: "Almoloya del Río",
  distritoLocal: 29,
  distritoFederal: 23,
  secciones: [151, 152, 153, 154, 155],
  zonaHoraria: "America/Mexico_City",
} as const;

export function numeroSeccion(numero: number): string {
  return String(numero).padStart(4, "0");
}

export function esSeccionAlmoloya(numero: number): boolean {
  return ALMOLOYA.secciones.some((seccion) => seccion === numero);
}

export function permisoCubreAlmoloya(permiso: Permiso): boolean {
  return permiso.entidad === ALMOLOYA.entidad && (
    permiso.alcance_tipo === "ENTIDAD" ||
    (permiso.alcance_tipo === "MUNICIPIO" && permiso.alcance_ref === ALMOLOYA.municipio) ||
    (permiso.alcance_tipo === "DISTRITO_LOCAL" && permiso.alcance_ref === ALMOLOYA.distritoLocal)
  );
}
