
/**
 * Defensa SECUNDARIA por instancia (hallazgo ALTO A-08).
 *
 * Una función serverless corre en muchas instancias, así que este contador NO es
 * un límite global y no debe presentarse como tal. El límite global se configura
 * en Vercel Firewall / WAF (ver docs/VERCEL_RATE_LIMIT_Y_WAF.md). Se conserva
 * aquí porque encarece el abuso desde una sesión concreta sin añadir Redis ni
 * dependencias de estado externas, que requerirían aprobación.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;
let nextCleanupAt = 0;

function cleanup(now: number) {
  if (now < nextCleanupAt && buckets.size < MAX_TRACKED_KEYS) return;
  nextCleanupAt = now + 60_000;
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
  // Cota dura de memoria: si aún así crece, se descarta lo más antiguo.
  if (buckets.size >= MAX_TRACKED_KEYS) {
    const excess = buckets.size - MAX_TRACKED_KEYS + 1;
    let removed = 0;
    for (const key of buckets.keys()) {
      buckets.delete(key);
      if (++removed >= excess) break;
    }
  }
}

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function checkRateLimit(key: string, limit: number, now: number = Date.now()): RateLimitDecision {
  cleanup(now);
  const existing = buckets.get(key);
  if (!existing || now >= existing.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + 60_000 });
    return { allowed: true };
  }
  if (existing.count >= limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true };
}

export function enforceRateLimit(key: string, limit: number) {
  const decision = checkRateLimit(key, limit);
  if (decision.allowed) return;
  throw Response.json(
    { error: "RATE_LIMITED" },
    {
      status: 429,
      headers: { "Retry-After": String(decision.retryAfterSeconds), "Cache-Control": "no-store" },
    },
  );
}

/** Sólo para pruebas. */
export function resetRateLimits() {
  buckets.clear();
  nextCleanupAt = 0;
}
