import test from "node:test";
import assert from "node:assert/strict";
import { CLOCK_SKEW_SECONDS, verifyClaims } from "@/lib/auth/claims";

const EMISOR = "https://proyecto.supabase.co/auth/v1";
const AHORA = 1_800_000_000;
const SUB = "3f2b8a10-9c4d-4f1e-8a77-1b2c3d4e5f60";

function claims(patch: Record<string, unknown> = {}) {
  return {
    sub: SUB,
    exp: AHORA + 3600,
    iat: AHORA - 10,
    iss: EMISOR,
    aud: "authenticated",
    app_metadata: { usuario: "cap01", nombre: "Capturista de prueba" },
    ...patch,
  };
}

test("un token correcto identifica al capturista desde el JWT", () => {
  const verdict = verifyClaims(claims(), { expectedIssuer: EMISOR, nowSeconds: AHORA });
  assert.ok(verdict.ok);
  assert.deepEqual(verdict.user, {
    authId: SUB,
    usuario: "cap01",
    nombre: "Capturista de prueba",
  });
});

test("el emisor se compara normalizado: barra final y mayúsculas no cambian el resultado", () => {
  const verdict = verifyClaims(claims({ iss: `${EMISOR}/` }), {
    expectedIssuer: EMISOR.toUpperCase(),
    nowSeconds: AHORA,
  });
  assert.ok(verdict.ok);
});

test("la audiencia también se acepta como arreglo", () => {
  const verdict = verifyClaims(claims({ aud: ["authenticated", "otro"] }), {
    expectedIssuer: EMISOR,
    nowSeconds: AHORA,
  });
  assert.ok(verdict.ok);
});

test("se tolera una desviación de reloj razonable", () => {
  const casi = verifyClaims(claims({ exp: AHORA - CLOCK_SKEW_SECONDS + 5 }), {
    expectedIssuer: EMISOR,
    nowSeconds: AHORA,
  });
  assert.ok(casi.ok, "un token recién vencido dentro de la tolerancia sigue sirviendo");
});

const RECHAZOS: Array<[string, Record<string, unknown>, string, number]> = [
  ["sin sub", { sub: undefined }, "SUB_INVALID", 401],
  ["sub que no es UUID", { sub: "administrador" }, "SUB_INVALID", 401],
  ["sin exp", { exp: undefined }, "EXP_MISSING", 401],
  ["exp como texto", { exp: "9999999999" }, "EXP_MISSING", 401],
  ["token vencido", { exp: AHORA - 3600 }, "EXP_EXPIRED", 401],
  ["emitido en el futuro", { iat: AHORA + 3600 }, "IAT_IN_FUTURE", 401],
  ["sin iss", { iss: undefined }, "ISS_MISSING", 401],
  ["emisor ajeno", { iss: "https://atacante.example/auth/v1" }, "ISS_MISMATCH", 401],
  ["emisor con prefijo parecido", { iss: `${EMISOR}.atacante.example` }, "ISS_MISMATCH", 401],
  ["sin aud", { aud: undefined }, "AUD_MISSING", 401],
  ["aud vacía", { aud: [] }, "AUD_MISSING", 401],
  ["aud incorrecta", { aud: "anon" }, "AUD_MISMATCH", 401],
];

for (const [nombre, patch, motivo, status] of RECHAZOS) {
  test(`token rechazado: ${nombre}`, () => {
    const verdict = verifyClaims(claims(patch), { expectedIssuer: EMISOR, nowSeconds: AHORA });
    assert.ok(!verdict.ok);
    assert.equal(verdict.ok === false ? verdict.reason : "", motivo);
    assert.equal(verdict.ok === false ? verdict.httpStatus : 0, status);
  });
}

test("un JWT válido sin app_metadata también pasa: la autorización la da captura_inicio, no el token", () => {
  const verdict = verifyClaims(claims({ app_metadata: undefined }), { expectedIssuer: EMISOR, nowSeconds: AHORA });
  assert.ok(verdict.ok);
  assert.equal(verdict.ok ? verdict.user.usuario : "x", null);
});
