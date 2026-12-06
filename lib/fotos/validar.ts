import { detectImageKind, readJpegDimensions } from "@/lib/image/jpeg";

/**
 * Validación local de la fotografía de evidencia ANTES de pedir ruta al
 * servidor. Reproduce lo que `captura_foto_solicitar` y el bucket exigen
 * (MIME permitido, 1..foto_max_bytes) para no gastar una autorización en algo
 * que el servidor va a rechazar; el servidor sigue siendo quien decide.
 *
 * Los límites vienen de `captura_inicio.limites`; si faltan se usan los
 * valores acordados del bucket (3 145 728 bytes, image/jpeg).
 */
export const FOTO_MAX_BYTES_ACORDADO = 3_145_728;
export const FOTO_MIME_ACORDADOS: readonly string[] = ["image/jpeg"];

export type LimitesFoto = { foto_max_bytes: number | null; foto_mime_permitidos: readonly string[] };

export type RechazoFoto = "VACIA" | "DEMASIADO_GRANDE" | "NO_ES_JPEG" | "MIME_NO_PERMITIDO" | "DIMENSIONES_ILEGIBLES";

export type FotoValidada = { ok: true; mime: "image/jpeg"; bytes: number; width: number; height: number } | { ok: false; motivo: RechazoFoto; detalle?: string };

export function limitesEfectivos(l: Partial<LimitesFoto> | null | undefined): { maxBytes: number; mimes: readonly string[] } {
  const maxBytes = l?.foto_max_bytes && l.foto_max_bytes > 0 ? l.foto_max_bytes : FOTO_MAX_BYTES_ACORDADO;
  const mimes = l?.foto_mime_permitidos && l.foto_mime_permitidos.length > 0 ? l.foto_mime_permitidos : FOTO_MIME_ACORDADOS;
  return { maxBytes, mimes };
}

/** El tipo se decide por bytes mágicos, nunca por la extensión ni por lo que diga el archivo. */
export function validarFotoEvidencia(bytes: Uint8Array, limites: Partial<LimitesFoto> | null | undefined): FotoValidada {
  const { maxBytes, mimes } = limitesEfectivos(limites);
  if (bytes.byteLength === 0) return { ok: false, motivo: "VACIA" };
  if (bytes.byteLength > maxBytes) return { ok: false, motivo: "DEMASIADO_GRANDE", detalle: `${bytes.byteLength} > ${maxBytes}` };
  const kind = detectImageKind(bytes);
  if (kind !== "image/jpeg") return { ok: false, motivo: "NO_ES_JPEG", detalle: kind ?? "desconocido" };
  if (!mimes.includes("image/jpeg")) return { ok: false, motivo: "MIME_NO_PERMITIDO", detalle: mimes.join(",") };
  const dim = readJpegDimensions(bytes);
  if (!dim || dim.width < 1 || dim.height < 1) return { ok: false, motivo: "DIMENSIONES_ILEGIBLES" };
  return { ok: true, mime: "image/jpeg", bytes: bytes.byteLength, width: dim.width, height: dim.height };
}

export function mensajeRechazoFoto(motivo: RechazoFoto): string {
  switch (motivo) {
    case "VACIA":
      return "La fotografía está vacía. Toma otra.";
    case "DEMASIADO_GRANDE":
      return "La fotografía pesa más de lo que admite el servidor (3 MB). Vuelve a tomarla con la cámara de la aplicación, que la comprime.";
    case "NO_ES_JPEG":
      return "Sólo se admiten fotografías JPEG. Vuelve a tomarla con la cámara de la aplicación.";
    case "MIME_NO_PERMITIDO":
      return "El servidor no admite este tipo de imagen.";
    case "DIMENSIONES_ILEGIBLES":
      return "No se pudo leer la fotografía. Toma otra.";
  }
}

/** SHA-256 en hexadecimal minúsculo (lo que valida `p_sha256 ~ '^[0-9a-f]{64}$'`). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("SIN_WEBCRYPTO");
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  const digest = await subtle.digest("SHA-256", copia);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
