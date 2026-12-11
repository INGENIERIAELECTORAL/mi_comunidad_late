import type { FilaOcupacion, MetasPromocion, PosicionPromocion, SeccionEstadoPromocion } from "@/lib/api/tipos";

const FAMILIAR_MAXIMO = 9999999; // Límite de siete dígitos de promocion_recibir_captura.

export function clavePosicion(seccionVersionId: number, posicion: PosicionPromocion): string {
  const enlace = `SV${seccionVersionId}-E${posicion.enlace}`;
  if (posicion.rol === "ENLACE") return enlace;
  const rfv = `${enlace}-R${posicion.rfv}`;
  return posicion.rol === "RFV" ? rfv : `${rfv}-F${posicion.familiar}`;
}

export function enlacesPermitidos(metas: MetasPromocion): number[] {
  return metas.enlaces_permitidos ?? Array.from({ length: metas.enlaces }, (_, i) => i + 1);
}

export function limitesPosicion(metas: MetasPromocion) {
  return {
    enlaces: metas.enlaces_permitidos ? Math.max(0, ...metas.enlaces_permitidos) : metas.enlaces,
    rfvPorEnlace: metas.rfv / metas.enlaces,
    familiaresMinimos: metas.familiares_minimos / metas.rfv,
  };
}

export function leerClavePosicion(clave: string, seccionVersionId: number, metas: MetasPromocion): PosicionPromocion | null {
  const m = /^SV([1-9]\d*)-E([1-9]\d*)(?:-R([1-9]\d*)(?:-F([1-9]\d*))?)?$/.exec(clave);
  if (!m || Number(m[1]) !== seccionVersionId) return null;
  const limite = limitesPosicion(metas);
  const enlace = Number(m[2]);
  if (!enlacesPermitidos(metas).includes(enlace)) return null;
  if (!m[3]) return { rol: "ENLACE", enlace, rfv: null, familiar: null };
  const rfv = Number(m[3]);
  if (rfv > limite.rfvPorEnlace) return null;
  if (!m[4]) return { rol: "RFV", enlace, rfv, familiar: null };
  const familiar = Number(m[4]);
  if (familiar > FAMILIAR_MAXIMO) return null;
  return { rol: "FAMILIAR", enlace, rfv, familiar };
}

export function familiaresDelPuesto(
  ocupacion: FilaOcupacion[],
  seccionVersionId: number,
  metas: MetasPromocion,
  enlace: number,
  rfv: number,
) {
  const minimo = limitesPosicion(metas).familiaresMinimos;
  const extras = new Set<number>();
  for (const fila of ocupacion) {
    const p = leerClavePosicion(fila[0], seccionVersionId, metas);
    if (p?.rol === "FAMILIAR" && p.enlace === enlace && p.rfv === rfv && p.familiar > minimo) extras.add(p.familiar);
  }
  const existentes = [...extras].sort((a, b) => a - b);
  const ultimo = existentes.at(-1) ?? minimo;
  return { existentes, siguiente: ultimo < FAMILIAR_MAXIMO ? ultimo + 1 : null };
}

export function estadoCoincide(
  estado: SeccionEstadoPromocion,
  seccion: { id: number; numero: number; version: number; municipio: number; distrito: number },
  plantilla: number,
): boolean {
  return estado.plantilla_version === plantilla
    && estado.seccion.seccion_version_id === seccion.id
    && estado.seccion.numero === seccion.numero
    && estado.seccion.version_id === seccion.version
    && estado.seccion.municipio_clave === seccion.municipio
    && estado.seccion.distrito_local === seccion.distrito;
}
