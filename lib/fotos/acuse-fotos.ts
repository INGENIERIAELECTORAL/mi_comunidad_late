import type { VerificacionFoto } from "@/lib/fotos/tipos";

/**
 * Lo que los acuses dicen sobre fotos, y nada más:
 *
 *  · Promoción (`captura_estado` → `promocion.ack`): `fotos[]` con
 *    {tipo, foto_id, version, estado, contenido}. `contenido` es
 *    `comun.foto.contenido_estado` ('PENDIENTE' | 'VERIFICADO'). Es la única
 *    fuente autorizada para decir "verificada".
 *  · Defensa (`estado_capturas` → `_acuse_minimo`): `foto` ∈
 *    'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'SIN_FOTO'. NO expone la
 *    verificación de contenido: para Defensa queda DESCONOCIDA siempre.
 */
export type FotoEnAcusePromocion = { foto_id: string; tipo: string; estado: string; version: number | null; verificacion: VerificacionFoto };

export function fotosDeAcusePromocion(acuse: unknown): FotoEnAcusePromocion[] | null {
  if (typeof acuse !== "object" || acuse === null) return null;
  const fotos = (acuse as { fotos?: unknown }).fotos;
  if (!Array.isArray(fotos)) return null;
  const salida: FotoEnAcusePromocion[] = [];
  for (const f of fotos) {
    if (typeof f !== "object" || f === null) continue;
    const o = f as Record<string, unknown>;
    if (typeof o.foto_id !== "string" || typeof o.estado !== "string" || typeof o.tipo !== "string") continue;
    salida.push({
      foto_id: o.foto_id,
      tipo: o.tipo,
      estado: o.estado,
      version: typeof o.version === "number" ? o.version : null,
      verificacion: o.contenido === "VERIFICADO" ? "VERIFICADO" : o.contenido === "PENDIENTE" ? "PENDIENTE" : "DESCONOCIDA",
    });
  }
  return salida;
}

export type FotoEnAcuseDefensa = "PENDIENTE" | "CONFIRMADA" | "RECHAZADA" | "SIN_FOTO";

export function fotoDeAcuseDefensa(acuse: unknown): FotoEnAcuseDefensa | null {
  if (typeof acuse !== "object" || acuse === null) return null;
  const v = (acuse as { foto?: unknown }).foto;
  return v === "PENDIENTE" || v === "CONFIRMADA" || v === "RECHAZADA" || v === "SIN_FOTO" ? v : null;
}
