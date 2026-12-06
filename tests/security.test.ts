import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedOrigin, normalizeOrigin } from "@/lib/security/origin-rules";
import { checkRateLimit, resetRateLimits } from "@/lib/security/rate-limit";
import { sanitizeEvent } from "@/lib/logging/safe-log";
import { humanMessage } from "@/lib/ui/form-errors";

const PERMITIDOS = ["https://captura.example.mx", "http://localhost:3000"];

test("sólo se aceptan orígenes de la lista", () => {
  assert.ok(isAllowedOrigin("https://captura.example.mx", PERMITIDOS));
  assert.ok(isAllowedOrigin("https://captura.example.mx/", PERMITIDOS), "la barra final se normaliza");
  assert.ok(!isAllowedOrigin("https://captura.example.mx.evil.com", PERMITIDOS));
  assert.ok(!isAllowedOrigin("http://captura.example.mx", PERMITIDOS), "el esquema importa");
  assert.ok(!isAllowedOrigin("null", PERMITIDOS));
});

test("una petición sin Origin sigue exigiendo Bearer, no se bloquea aquí", () => {
  assert.ok(isAllowedOrigin(null, PERMITIDOS));
});

test("normalizeOrigin quita barras finales repetidas", () => {
  assert.equal(normalizeOrigin("https://x.mx///"), "https://x.mx");
});

test("el limitador local corta al superar el cupo y dice cuánto esperar", () => {
  resetRateLimits();
  const ahora = 1_000_000;
  for (let i = 0; i < 5; i += 1) {
    assert.deepEqual(checkRateLimit("ocr:usuario", 5, ahora + i), { allowed: true });
  }
  const decision = checkRateLimit("ocr:usuario", 5, ahora + 6);
  assert.equal(decision.allowed, false);
  assert.ok(!decision.allowed && decision.retryAfterSeconds >= 1);
});

test("el cupo se renueva pasada la ventana", () => {
  resetRateLimits();
  const ahora = 2_000_000;
  checkRateLimit("ocr:otro", 1, ahora);
  assert.equal(checkRateLimit("ocr:otro", 1, ahora + 100).allowed, false);
  assert.equal(checkRateLimit("ocr:otro", 1, ahora + 61_000).allowed, true);
});

test("cada usuario tiene su propio cupo", () => {
  resetRateLimits();
  const ahora = 3_000_000;
  checkRateLimit("capture:a", 1, ahora);
  assert.equal(checkRateLimit("capture:b", 1, ahora).allowed, true);
});

test("el registro descarta cualquier campo que no esté en la lista blanca", () => {
  const evento = sanitizeEvent({
    event: "captura_ack",
    capturaId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    status: "stored_or_existing",
    durationMs: 42,
    telefono: "6641234567",
    nombre_completo: "Persona De Prueba",
    clave_elector: "ABCDE12345678901AB",
    token: "eyJhbGciOi",
    payload: { todo: "el cuerpo" },
  } as never);

  assert.deepEqual(Object.keys(evento).sort(), ["capturaId", "durationMs", "event", "status"]);
  const serializado = JSON.stringify(evento);
  for (const prohibido of ["6641234567", "Persona", "ABCDE", "eyJ"]) {
    assert.ok(!serializado.includes(prohibido), prohibido);
  }
});

test("los mensajes en pantalla no exponen códigos HTTP, JWT ni UUID", () => {
  for (const codigo of ["TIMEOUT", "429", "500", "503", "ACK_ID_MISMATCH", "AUTH_REQUIRED", "NETWORK", "422"]) {
    const mensaje = humanMessage(codigo);
    assert.ok(mensaje.length > 0, codigo);
    assert.ok(!/\b[45]\d\d\b/.test(mensaje), `${codigo}: ${mensaje}`);
    assert.ok(!/JWT|UUID|token/i.test(mensaje), `${codigo}: ${mensaje}`);
  }
});
