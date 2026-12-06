/**
 * Registro mínimo y sanitizado.
 *
 * Está PROHIBIDO añadir aquí: payloads, teléfono, nombre, domicilio, CURP,
 * Clave de Elector, sección, tokens, cookies, imágenes o Base64.
 * Sólo se permiten identificadores técnicos y códigos.
 */
export type SafeEvent = {
  event: string;
  capturaId?: string;
  status?: string;
  durationMs?: number;
  errorCode?: string;
  bytes?: number;
};

const ALLOWED_KEYS = new Set<keyof SafeEvent>([
  "event",
  "capturaId",
  "status",
  "durationMs",
  "errorCode",
  "bytes",
]);

export function sanitizeEvent(event: SafeEvent): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    if (!ALLOWED_KEYS.has(key as keyof SafeEvent)) continue;
    if (value === undefined || value === null) continue;
    output[key] = typeof value === "string" ? value.slice(0, 120) : value;
  }
  return output;
}

export function safeLog(event: SafeEvent) {
  console.info(JSON.stringify(sanitizeEvent(event)));
}
