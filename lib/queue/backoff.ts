export const MAX_BACKOFF_MS = 5 * 60_000;

/**
 * Espera exponencial con jitter. `Retry-After` del servidor siempre gana.
 * `random` es inyectable para que las pruebas sean deterministas.
 */
export function nextBackoffMs(
  attempt: number,
  retryAfterSeconds?: number | null,
  random: () => number = Math.random,
): number {
  if (typeof retryAfterSeconds === "number" && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(Math.ceil(retryAfterSeconds * 1000), MAX_BACKOFF_MS);
  }
  const capped = Math.min(Math.max(Math.trunc(attempt) || 0, 0), 7);
  const base = Math.min(1_500 * 2 ** capped, 120_000);
  const jitter = Math.floor(random() * Math.max(500, base * 0.25));
  return Math.min(base + jitter, MAX_BACKOFF_MS);
}

/** Cabecera `Retry-After`: segundos o fecha HTTP. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  }
  const asDate = Date.parse(trimmed);
  if (Number.isNaN(asDate)) return null;
  return Math.max(0, Math.ceil((asDate - now) / 1000));
}

/** Fallo temporal: conservar el borrador y reintentar. */
export function isTransientStatus(status: number) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

/** Fallo de contrato: conservar el borrador y pedir corrección humana. */
export function isCorrectionStatus(status: number) {
  return status === 400 || status === 409 || status === 413 || status === 422;
}
