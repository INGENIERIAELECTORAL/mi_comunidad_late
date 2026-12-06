export const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * `captura_id` SÍ es UUID v4 por contrato: lo genera esta aplicación.
 *
 * Este validador NO debe reutilizarse para `auth.users.id`; para eso está
 * `isDbUuid()` en `lib/domain/uuid.ts` (hallazgo F-03).
 */
export function isCaptureId(value: unknown): value is string {
  return typeof value === "string" && UUID_V4_PATTERN.test(value);
}

const HEX = "0123456789abcdef";

/**
 * Fallback criptográfico exigido por `02_CONTRATO_CAPTURA_Y_OFFLINE.md`
 * (hallazgo N-02): navegadores sin `crypto.randomUUID` —contextos antiguos o
 * no seguros de WebView— seguían teniendo `crypto.getRandomValues`.
 *
 * `Math.random` está PROHIBIDO: no es criptográfico y una colisión de
 * `captura_id` entre dos teléfonos significaría perder una captura de campo de
 * forma silenciosa, porque el servidor la trataría como reintento del mismo
 * hecho y aplicaría DO NOTHING.
 */
function randomUuidV4(): string {
  const bytes = new Uint8Array(16);
  const source = globalThis.crypto;
  if (typeof source?.getRandomValues !== "function") {
    throw new Error("CRYPTO_UNAVAILABLE");
  }
  source.getRandomValues(bytes);

  // RFC 4122: versión 4 en el nibble alto del byte 6, variante 10xx en el byte 8.
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;

  let out = "";
  for (let index = 0; index < 16; index += 1) {
    const value = bytes[index] as number;
    out += HEX[value >> 4];
    out += HEX[value & 0x0f];
    if (index === 3 || index === 5 || index === 7 || index === 9) out += "-";
  }
  return out;
}

/**
 * El `captura_id` nace al crear el borrador y no vuelve a generarse nunca:
 * ni al tocar Guardar, ni al reintentar, ni tras un timeout, ni tras recargar.
 * Un identificador nuevo significa, por definición, una captura nueva.
 */
export function newCaptureId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return randomUuidV4();
}
