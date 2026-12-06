import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://mock-local.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_MOCK_SOLO_PRUEBAS_LOCALES_000000";
process.env.GEMINI_API_KEY = "clave-de-prueba-no-real-0123456789";
process.env.APP_ORIGINS = "http://localhost:3000";

const { cuentaPuedeCapturar, resetCuentaCache } = await import("@/lib/auth/cuenta");
const { INICIO_FORMA_SQL_INSTALADO } = await import("@/tests/apoyo/inicio-forma-sql");
const { MOCK_INICIO_AMBOS_MODULOS } = await import("@/lib/api/mocks/inicio.mock");

function fetchCon(status: number, body: unknown, registro: { urls: string[]; headers: Record<string, string>[] }): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    registro.urls.push(String(url));
    registro.headers.push(Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})));
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

test("el OCR sólo se concede a cuentas activas con CAPTURAR, preguntando a captura_inicio con el token del usuario", async () => {
  resetCuentaCache();
  const reg = { urls: [] as string[], headers: [] as Record<string, string>[] };
  const r = await cuentaPuedeCapturar("user-1", "jwt-usuario", fetchCon(200, INICIO_FORMA_SQL_INSTALADO, reg));
  assert.deepEqual(r, { permitido: true });
  assert.equal(reg.urls[0], "https://mock-local.supabase.co/rest/v1/rpc/captura_inicio");
  assert.equal(reg.headers[0]!.Authorization, "Bearer jwt-usuario");
  assert.equal(reg.headers[0]!.apikey, "sb_publishable_MOCK_SOLO_PRUEBAS_LOCALES_000000");
  assert.ok(!JSON.stringify(reg.headers).includes("sb_secret"), "nunca una clave secreta");
});

test("la cuenta municipal con el contrato ALMOLOYA_V1 conserva su autorización de OCR", async () => {
  resetCuentaCache();
  const reg = { urls: [] as string[], headers: [] as Record<string, string>[] };
  const respuesta = await cuentaPuedeCapturar("coordinacion-mock", "jwt-municipal", fetchCon(200, MOCK_INICIO_AMBOS_MODULOS, reg));
  assert.deepEqual(respuesta, { permitido: true });
  assert.equal(reg.headers[0]?.Authorization, "Bearer jwt-municipal");
});

test("usuario Auth sin cuenta ligada (NO_AUTORIZADO) → prohibido; sólo CONSULTAR → prohibido; fallo de red → no verificable", async () => {
  resetCuentaCache();
  const reg = { urls: [] as string[], headers: [] as Record<string, string>[] };
  assert.deepEqual(await cuentaPuedeCapturar("u2", "t", fetchCon(200, { ok: false, codigo: "NO_AUTORIZADO" }, reg)), { permitido: false, motivo: "SIN_CUENTA" });
  resetCuentaCache();
  const soloConsulta = { ...INICIO_FORMA_SQL_INSTALADO, permisos: INICIO_FORMA_SQL_INSTALADO.permisos.filter((p) => p.accion === "CONSULTAR") };
  assert.deepEqual(await cuentaPuedeCapturar("u3", "t", fetchCon(200, soloConsulta, reg)), { permitido: false, motivo: "SIN_CAPTURAR" });
  resetCuentaCache();
  const caido = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  assert.deepEqual(await cuentaPuedeCapturar("u4", "t", caido), { permitido: false, motivo: "NO_VERIFICABLE" });
});

test("la verificación se recuerda unos minutos: una segunda foto no vuelve a consultar", async () => {
  resetCuentaCache();
  const reg = { urls: [] as string[], headers: [] as Record<string, string>[] };
  const f = fetchCon(200, INICIO_FORMA_SQL_INSTALADO, reg);
  await cuentaPuedeCapturar("u5", "t", f);
  await cuentaPuedeCapturar("u5", "t", f);
  assert.equal(reg.urls.length, 1);
});
