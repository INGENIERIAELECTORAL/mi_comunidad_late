import { test } from "node:test";
import assert from "node:assert/strict";
import { isCorrectionStatus, isTransientStatus, MAX_BACKOFF_MS, nextBackoffMs, parseRetryAfter } from "@/lib/queue/backoff";

test("el backoff crece y respeta el techo", () => {
  const sin = () => 0;
  assert.equal(nextBackoffMs(0, null, sin), 1_500);
  assert.equal(nextBackoffMs(1, null, sin), 3_000);
  assert.equal(nextBackoffMs(3, null, sin), 12_000);
  assert.ok(nextBackoffMs(50, null, sin) <= MAX_BACKOFF_MS);
});

test("el jitter nunca produce una espera menor que la base", () => {
  for (let intento = 0; intento < 8; intento += 1) {
    const valor = nextBackoffMs(intento, null, () => 0.999);
    assert.ok(valor >= Math.min(1_500 * 2 ** intento, 120_000));
  }
});

test("Retry-After del servidor gana sobre el backoff calculado", () => {
  assert.equal(nextBackoffMs(6, 3, () => 0.5), 3_000);
  assert.equal(nextBackoffMs(0, 100_000, () => 0), MAX_BACKOFF_MS);
});

test("Retry-After acepta segundos y fecha HTTP", () => {
  const ahora = Date.parse("2026-08-23T10:00:00Z");
  assert.equal(parseRetryAfter("12", ahora), 12);
  assert.equal(parseRetryAfter("Sun, 23 Aug 2026 10:00:30 GMT", ahora), 30);
  assert.equal(parseRetryAfter("ayer", ahora), null);
  assert.equal(parseRetryAfter(null, ahora), null);
  assert.equal(parseRetryAfter("Sun, 23 Aug 2026 09:59:00 GMT", ahora), 0);
});

test("clasificación de estados transitorios y de corrección", () => {
  for (const status of [408, 425, 429, 500, 502, 503, 504]) assert.ok(isTransientStatus(status), String(status));
  for (const status of [400, 409, 413, 422]) assert.ok(isCorrectionStatus(status), String(status));
  assert.ok(!isTransientStatus(400));
  assert.ok(!isCorrectionStatus(500));
});
