import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { catalogoActual, guardar, limpiarCatalogo, refrescar } from "@/lib/vinculos/catalogo";
import { puertoMock } from "@/tests/apoyo/puerto-mock";

const U = "11111111-1111-4111-8111-111111111111";
const V1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const V2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const snapshot = (version: number, filas: unknown[]) => ({ ok: true, version, sin_cambios: false, vinculos: filas, columnas: ["vinculo_id", "nombre_completo", "telefono", "activo", "version"] });

beforeEach(() => limpiarCatalogo());

test("refrescar: la primera vez pide sin versión local; después manda la versión y respeta sin_cambios", async () => {
  let llamadas = 0;
  const p = puertoMock({
    "public.captura_vinculos_snapshot": async () => {
      llamadas += 1;
      return llamadas === 1 ? { data: snapshot(7, [[V1, "UNO", "6640000001", true, 1]]), error: null } : { data: { ok: true, version: 7, sin_cambios: true }, error: null };
    },
  });
  await refrescar(p, U);
  assert.equal(p.llamadas[0]!.args.p_version_local, null);
  assert.equal(catalogoActual().version, 7);
  assert.equal(catalogoActual().vinculos.length, 1);
  await refrescar(p, U);
  assert.equal(p.llamadas[1]!.args.p_version_local, 7);
  assert.equal(catalogoActual().vinculos.length, 1, "sin_cambios conserva la lista");
});

test("refrescar: cambio de usuario vacía el catálogo antes de pedir", async () => {
  const p = puertoMock({ "public.captura_vinculos_snapshot": { data: snapshot(1, [[V1, "UNO", "6640000001", true, 1]]), error: null } });
  await refrescar(p, U);
  const q = puertoMock({ "public.captura_vinculos_snapshot": { data: snapshot(3, []), error: null } });
  await refrescar(q, "22222222-2222-4222-8222-222222222222");
  assert.equal(q.llamadas[0]!.args.p_version_local, null);
  assert.equal(catalogoActual().vinculos.length, 0);
});

test("guardar: alta sin versión esperada, con nombre y teléfono normalizados; la lista y la versión avanzan", async () => {
  const p = puertoMock({
    "public.captura_vinculos_snapshot": { data: snapshot(7, []), error: null },
    "public.captura_vinculo_guardar": { data: { ok: true, vinculo_id: V1, version: 1, activo: true, catalogo_version: 8, cambio: "ALTA" }, error: null },
  });
  await refrescar(p, U);
  const r = await guardar(p, U, { id: V1, nombre: "nuevo vínculo", telefono: "(664) 000-00-01" });
  assert.ok(r.ok && r.cambio === "ALTA");
  assert.deepEqual(p.llamadas[1]!.args, { p_vinculo_id: V1, p_nombre_completo: "NUEVO VÍNCULO", p_telefono: "6640000001", p_version_esperada: null });
  assert.equal(catalogoActual().version, 8);
  assert.equal(catalogoActual().vinculos[0]!.nombre, "NUEVO VÍNCULO");
  assert.equal("telefono" in catalogoActual().vinculos[0]!, false);
  assert.equal(p.llamadas.length, 2, "versión +1: no hace falta resincronizar");
});

test("guardar: teléfono vacío o inválido no llega a la RPC", async () => {
  const p = puertoMock({ "public.captura_vinculo_guardar": { data: { ok: true }, error: null } });
  const vacio = await guardar(p, U, { id: V1, nombre: "PERSONA", telefono: "" });
  assert.ok(!vacio.ok && "errores" in vacio && vacio.errores.telefono);
  const malo = await guardar(p, U, { id: V1, nombre: "PERSONA", telefono: "123" });
  assert.ok(!malo.ok && "errores" in malo);
  assert.equal(p.llamadas.length, 0);
});

test("guardar: UUID de un alta con otros datos devuelve conflicto y recarga la lista", async () => {
  let intentos = 0;
  const p = puertoMock({
    "public.captura_vinculos_snapshot": async () => ({ data: snapshot(intentos === 0 ? 7 : 9, [[V1, "UNO", "6640000001", true, intentos === 0 ? 1 : 3]]), error: null }),
    "public.captura_vinculo_guardar": async () => {
      intentos += 1;
      return { data: { ok: false, codigo: "CONFLICTO_VERSION", detalle: "version_actual=3", hora_servidor: "x" }, error: null };
    },
  });
  await refrescar(p, U);
  const r = await guardar(p, U, { id: V1, nombre: "OTROS DATOS", telefono: "6640000001" });
  assert.ok(!r.ok && "conflicto" in r && r.conflicto);
  assert.equal("conflicto" in r ? r.versionActual : null, 3);
  assert.equal(catalogoActual().vinculos[0]!.version, 3, "la lista se recargó con la versión real");
  assert.equal(catalogoActual().version, 9);
});

test("guardar: catálogo que avanzó más de un paso dispara resincronización", async () => {
  let lectura = 0;
  const p = puertoMock({
    "public.captura_vinculos_snapshot": async () => {
      lectura += 1;
      const filas = [[V2, "DOS", "6640000002", true, 1]];
      if (lectura > 1) filas.push([V1, "UNO", "6640000001", true, 1]);
      return { data: snapshot(lectura === 1 ? 7 : 12, filas), error: null };
    },
    "public.captura_vinculo_guardar": { data: { ok: true, vinculo_id: V1, version: 1, activo: true, catalogo_version: 12, cambio: "ALTA" }, error: null },
  });
  await refrescar(p, U);
  const r = await guardar(p, U, { id: V1, nombre: "UNO", telefono: "6640000001" });
  assert.ok(r.ok && r.cambio === "ALTA");
  // 7 → 12: alguien más cambió el catálogo; se vuelve a pedir el snapshot completo.
  assert.equal(p.llamadas[2]!.nombre, "captura_vinculos_snapshot");
  assert.equal(p.llamadas[2]!.args.p_version_local, null);
  assert.equal(catalogoActual().version, 12);
  assert.equal(catalogoActual().vinculos.length, 2);
});

test("guardar: reintento idéntico devuelve SIN_CAMBIOS y conserva una sola fila", async () => {
  let escrituras = 0;
  const p = puertoMock({
    "public.captura_vinculos_snapshot": { data: snapshot(6, []), error: null },
    "public.captura_vinculo_guardar": async () => {
      escrituras += 1;
      return { data: { ok: true, vinculo_id: V1, version: 1, activo: true, catalogo_version: 7, cambio: escrituras === 1 ? "ALTA" : "SIN_CAMBIOS" }, error: null };
    },
  });
  await refrescar(p, U);
  const args = { id: V1, nombre: "UNO", telefono: "6640000001" };
  const alta = await guardar(p, U, args);
  assert.ok(alta.ok && alta.cambio === "ALTA");
  const r = await guardar(p, U, args);
  assert.ok(r.ok && r.cambio === "SIN_CAMBIOS");
  assert.deepEqual(p.llamadas[1]?.args, p.llamadas[2]?.args);
  assert.equal(catalogoActual().vinculos.length, 1);
});
