import { test } from "node:test";
import assert from "node:assert/strict";
import { desdeErrorPostgrest, desdeErrorPublic, desdeExcepcion, ErrorApi } from "@/lib/api/errores";

test("comun.error → ErrorApi con código y campo", () => {
  const e = desdeErrorPublic("public.promocion_recibir_captura", { codigo: "CONTRATO_INVALIDO", detalle: "clave_elector" });
  assert.equal(e.codigo, "CONTRATO_INVALIDO");
  assert.equal(e.accion, "corregir");
  assert.match(e.mensaje, /Clave de Elector/);
  assert.doesNotMatch(e.mensaje, /CONTRATO_INVALIDO|promocion_recibir/);
});

test("NO_AUTORIZADO de public pide volver a entrar", () => {
  const e = desdeErrorPublic("public.captura_inicio", { codigo: "NO_AUTORIZADO" });
  assert.equal(e.accion, "sesion");
});

test("un código que el backend no emite se marca DESCONOCIDO, no se inventa", () => {
  const e = desdeErrorPublic("public.x", { codigo: "ALGO_NUEVO" });
  assert.equal(e.codigo, "DESCONOCIDO");
  assert.equal(e.detalle, "ALGO_NUEVO");
});

test("SQLSTATE de defensa_api → códigos del contrato", () => {
  assert.equal(desdeErrorPostgrest("defensa_api.recibir_captura", { code: "DF001", message: "CONTRATO_INVALIDO: hasta 100 ids" }).codigo, "CONTRATO_INVALIDO");
  assert.equal(desdeErrorPostgrest("defensa_api.recibir_captura", { code: "DF001", message: "CONTRATO_INVALIDO: hasta 100 ids" }).detalle, "hasta 100 ids");
  assert.equal(desdeErrorPostgrest("defensa_api.recibir_captura", { code: "DF002", message: "CONTEXTO_INVALIDO: zona" }).codigo, "CONTEXTO_INVALIDO");
  assert.equal(desdeErrorPostgrest("defensa_api.recibir_captura", { code: "DF003", message: "CONFLICTO_IDEMPOTENCIA" }).accion, "consultar");
  assert.equal(desdeErrorPostgrest("defensa_api.get_zonas", { code: "42501", message: "NO_AUTORIZADO" }).codigo, "NO_AUTORIZADO");
  assert.equal(desdeErrorPostgrest("defensa_api.recibir_captura", { code: "DF009", message: "ERROR_TRANSITORIO: respuesta del núcleo común" }).accion, "reintentar");
});

test("errores de la pasarela PostgREST se distinguen de los de negocio", () => {
  assert.equal(desdeErrorPostgrest("defensa_api.get_catalogo_version", { code: "PGRST106", message: "schema not exposed" }).codigo, "ESQUEMA_NO_EXPUESTO");
  assert.equal(desdeErrorPostgrest("public.captura_inicio", { code: "PGRST202", message: "function not found" }).codigo, "RPC_INEXISTENTE");
  assert.equal(desdeErrorPostgrest("public.captura_inicio", { code: "PGRST301", message: "JWT expired" }).codigo, "SIN_SESION");
});

test("red y timeout: reintentar, mismo UUID", () => {
  const timeout = new Error("REQUEST_TIMEOUT");
  timeout.name = "RequestTimeoutError";
  assert.equal(desdeExcepcion("public.x", timeout).codigo, "TIEMPO_AGOTADO");
  assert.equal(desdeExcepcion("public.x", new TypeError("fetch failed")).codigo, "RED");
  assert.equal(desdeExcepcion("public.x", new TypeError("fetch failed")).accion, "reintentar");
  const ya = new ErrorApi("public.x", "LIMITE");
  assert.equal(desdeExcepcion("public.x", ya), ya);
});

test("ningún mensaje humano contiene SQLSTATE ni nombres de RPC", () => {
  const codigos = ["NO_AUTORIZADO", "CONTRATO_INVALIDO", "CONTEXTO_INVALIDO", "CONFLICTO_IDEMPOTENCIA", "CONFLICTO_VERSION", "VINCULO_INACTIVO", "LIMITE", "FOTO_RECHAZADA", "ERROR_TRANSITORIO", "SIN_SESION", "RED", "TIEMPO_AGOTADO", "ESQUEMA_NO_EXPUESTO", "RPC_INEXISTENTE", "RESPUESTA_INVALIDA", "DESCONOCIDO"] as const;
  for (const c of codigos) {
    const m = new ErrorApi("defensa_api.recibir_captura", c).mensaje;
    assert.doesNotMatch(m, /DF00\d|42501|PGRST|recibir_captura|_api|rpc/i, `mensaje de ${c}`);
    assert.ok(m.length > 10);
  }
});

test("fallo de fetch devuelto por supabase-js como error sin código se clasifica como RED, no DESCONOCIDO", () => {
  assert.equal(desdeErrorPostgrest("public.promocion_recibir_captura", { code: "", message: "TypeError: Failed to fetch" }).codigo, "RED");
  assert.equal(desdeErrorPostgrest("public.x", { message: "AbortError: The operation was aborted" }).codigo, "TIEMPO_AGOTADO");
});
