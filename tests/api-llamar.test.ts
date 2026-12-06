import { test } from "node:test";
import assert from "node:assert/strict";
import { inicio, estadoCapturasPromocion, catalogoTerritorial } from "@/lib/api/public";
import { catalogoVersion, estadoCapturasDefensa, zonas } from "@/lib/api/defensa";
import { ErrorApi } from "@/lib/api/errores";
import { RPC_DEFENSA_API, RPC_PUBLIC } from "@/lib/api/tipos";
import { MOCK_INICIO_AMBOS_MODULOS, MOCK_INICIO_NO_AUTORIZADO } from "@/lib/api/mocks/inicio.mock";
import { puertoMock } from "@/tests/apoyo/puerto-mock";

test("inventario: 11 public + 6 defensa_api = 17", () => {
  assert.equal(RPC_PUBLIC.length, 11);
  assert.equal(RPC_DEFENSA_API.length, 6);
});

test("captura_inicio se pide sin argumentos, en public, y devuelve el cuerpo validado", async () => {
  const p = puertoMock({ "public.captura_inicio": { data: MOCK_INICIO_AMBOS_MODULOS, error: null } });
  const r = await inicio(p);
  assert.equal(r.cuenta.nombre_visible, MOCK_INICIO_AMBOS_MODULOS.cuenta.nombre_visible);
  assert.deepEqual(p.llamadas[0], { esquema: "public", nombre: "captura_inicio", args: {}, timeoutMs: 15_000 });
});

test("sin sesión no se hace ninguna petición", async () => {
  const p = puertoMock({ "public.captura_inicio": { data: MOCK_INICIO_AMBOS_MODULOS, error: null } }, { sesion: false });
  await assert.rejects(inicio(p), (e: unknown) => e instanceof ErrorApi && e.codigo === "SIN_SESION");
  assert.equal(p.llamadas.length, 0);
});

test("ok:false de comun.error se convierte en ErrorApi, nunca en éxito", async () => {
  const p = puertoMock({ "public.captura_inicio": { data: MOCK_INICIO_NO_AUTORIZADO, error: null } });
  await assert.rejects(inicio(p), (e: unknown) => e instanceof ErrorApi && e.codigo === "NO_AUTORIZADO");
});

test("un HTTP 200 con cuerpo inesperado NO es éxito", async () => {
  const p = puertoMock({ "public.captura_inicio": { data: { ok: true, cualquier: "cosa" }, error: null } });
  await assert.rejects(inicio(p), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA");
  const q = puertoMock({ "public.captura_inicio": { data: "texto", error: null } });
  await assert.rejects(inicio(q), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA");
});

test("timeout del transporte → TIEMPO_AGOTADO", async () => {
  const p = puertoMock({
    "public.captura_inicio": async () => {
      const e = new Error("REQUEST_TIMEOUT");
      e.name = "RequestTimeoutError";
      throw e;
    },
  });
  await assert.rejects(inicio(p), (e: unknown) => e instanceof ErrorApi && e.codigo === "TIEMPO_AGOTADO");
});

test("los argumentos viajan con el nombre exacto de la firma instalada", async () => {
  const p = puertoMock({
    "public.captura_catalogo_territorial": { data: { ok: true, version_id: 1, municipio_clave: 4, distrito_local: 9, secciones: [], columnas: ["seccion_version_id", "numero", "distrito_federal"] }, error: null },
    "public.captura_estado": { data: { ok: true, hora_servidor: "x", capturas: [] }, error: null },
  });
  await catalogoTerritorial(p, { p_modulo: "PROMOCION", p_version_id: 1, p_municipio_clave: 4, p_distrito_local: 9 });
  await estadoCapturasPromocion(p, ["00000000-0000-4000-8000-000000000001"]);
  assert.deepEqual(Object.keys(p.llamadas[0]!.args), ["p_modulo", "p_version_id", "p_municipio_clave", "p_distrito_local"]);
  assert.deepEqual(Object.keys(p.llamadas[1]!.args), ["p_captura_ids"]);
});

test("defensa_api: excepción SQL en error.code → ErrorApi; arreglo directo en estado_capturas", async () => {
  const p = puertoMock({
    "defensa_api.get_catalogo_version": { data: null, error: { code: "42501", message: "NO_AUTORIZADO" } },
    "defensa_api.estado_capturas": { data: [{ captura_id: "00000000-0000-4000-8000-000000000001", estado: "MOCK" }], error: null },
  });
  await assert.rejects(catalogoVersion(p), (e: unknown) => e instanceof ErrorApi && e.codigo === "NO_AUTORIZADO" && e.sqlstate === "42501");
  const acuses = await estadoCapturasDefensa(p, ["00000000-0000-4000-8000-000000000001"]);
  assert.equal(acuses.length, 1);
  assert.equal(p.llamadas[1]!.esquema, "defensa_api");
});

test("estado_capturas de Defensa recorta a 100 ids y no llama con lista vacía", async () => {
  const p = puertoMock({ "defensa_api.estado_capturas": { data: [], error: null } });
  assert.deepEqual(await estadoCapturasDefensa(p, []), []);
  assert.equal(p.llamadas.length, 0);
  await estadoCapturasDefensa(p, Array.from({ length: 150 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`));
  assert.equal((p.llamadas[0]!.args.p_captura_ids as string[]).length, 100);
});

test("get_zonas acota p_limite a 1..200 antes de pedir", async () => {
  const p = puertoMock({ "defensa_api.get_zonas": { data: { org_version_id: 1, zonas: [], siguiente: null, pendientes_rc_ambito: null }, error: null } });
  await zonas(p, { p_cuenta_id: null, p_distrito_local: 9, p_municipio_ine: null, p_despues_de: null, p_limite: 999 });
  assert.equal(p.llamadas[0]!.args.p_limite, 200);
});

test("esquema no expuesto se reporta como configuración, no como fallo de la persona", async () => {
  const p = puertoMock({ "defensa_api.get_catalogo_version": { data: null, error: { code: "PGRST106", message: "The schema must be one of the following: public" } } });
  await assert.rejects(catalogoVersion(p), (e: unknown) => e instanceof ErrorApi && e.codigo === "ESQUEMA_NO_EXPUESTO" && e.accion === "ninguna");
});
