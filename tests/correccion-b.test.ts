import "fake-indexeddb/auto";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { normalizarNombreVinculo, normalizarTelefonoVinculo, validarVinculo } from "@/lib/vinculos/validacion";
import { mismoContexto, problemasDeVigencia, type ContextoDefensa, type ContextoPromocion } from "@/lib/captura/contexto";
import { parseInicio } from "@/lib/schemas/inicio";
import { INICIO_FORMA_SQL_INSTALADO } from "@/tests/apoyo/inicio-forma-sql";
import { espejoBorrar, espejoGuardar, espejoLeer, fusionarArranque, type AlmacenEspejo } from "@/lib/storage/espejo";
import { vinculoGuardar } from "@/lib/api/public";
import { puertoMock } from "@/tests/apoyo/puerto-mock";

/* ------------------------------------------------------------------ */
/* B-3. Alta de vínculos conforme a captura_vinculo_guardar            */
/* ------------------------------------------------------------------ */

test("B-3: teléfono válido se normaliza como comun.normalizar_telefono (quita espacios, paréntesis, guiones y puntos)", () => {
  assert.equal(normalizarTelefonoVinculo(" (664) 123-45.67 "), "6641234567");
  assert.equal(normalizarTelefonoVinculo("+52 664 123 4567"), "+526641234567");
  const v = validarVinculo("maría de la o'hara-pérez", "664 123 45 67");
  assert.ok(v.ok);
  assert.equal(v.telefono, "6641234567");
  assert.equal(v.nombre, "MARÍA DE LA O'HARA-PÉREZ");
});

test("B-3: teléfono vacío NO es opcional: se rechaza antes de llamar a la RPC", async () => {
  const v = validarVinculo("PERSONA VINCULO", "");
  assert.ok(!v.ok);
  assert.match(v.errores.telefono ?? "", /obligatorio/);
  // Y nunca se envía null: la firma TypeScript lo permite, la pantalla no lo produce.
  const p = puertoMock({ "public.captura_vinculo_guardar": { data: { ok: true, vinculo_id: "11111111-1111-4111-8111-111111111111", version: 1, activo: true, catalogo_version: 1, cambio: "ALTA" }, error: null } });
  await vinculoGuardar(p, { p_vinculo_id: "11111111-1111-4111-8111-111111111111", p_nombre_completo: "PERSONA VINCULO", p_telefono: "6641234567", p_version_esperada: null });
  assert.equal(p.llamadas[0]!.args.p_telefono, "6641234567");
});

test("B-3: teléfono inválido (9 dígitos, letras, 16 dígitos) se rechaza; el servidor lo rechazaría igual", () => {
  for (const t of ["664123456", "66412345ab", "6641234567890123", "++526641234567"]) {
    assert.equal(normalizarTelefonoVinculo(t), null, t);
    const v = validarVinculo("PERSONA VINCULO", t);
    assert.ok(!v.ok && v.errores.telefono, t);
  }
});

test("B-3: nombre con dígitos o de 2 letras se rechaza como comun.normalizar_nombre", () => {
  assert.equal(normalizarNombreVinculo("Juan 2"), null);
  assert.equal(normalizarNombreVinculo("Al"), null);
  assert.equal(normalizarNombreVinculo("  ana   lópez "), "ANA LÓPEZ");
  const v = validarVinculo("", "6641234567");
  assert.ok(!v.ok && v.errores.nombre);
});

/* ------------------------------------------------------------------ */
/* B-1. Contexto del borrador: vigencia y conflicto                     */
/* ------------------------------------------------------------------ */

const inicio = parseInicio(INICIO_FORMA_SQL_INSTALADO)!;
const ctx: ContextoPromocion = {
  modulo: "PROMOCION",
  contrato_version: "PROMOCION-1",
  vinculo: { id: "11111111-1111-4111-8111-111111111111", version: 2, nombre: "V" },
  territorio: { version_id: 1, seccion_version_id: 50, numero: 1194, etiqueta: "S 1194" },
  posicion: { plantilla_version: 1, posicion_clave: "G1-P1", rol: "PROMOVIDO", grupo: 1, ordinal: 1 },
};

test("B-1: un contexto alineado con captura_inicio está vigente", () => {
  assert.deepEqual(problemasDeVigencia(ctx, inicio), []);
});

test("B-1: contrato, plantilla, versión territorial o permiso cambiados → caducado (bloquea el envío)", () => {
  assert.equal(problemasDeVigencia({ ...ctx, contrato_version: "PROMOCION-0" }, inicio).length, 1);
  assert.equal(problemasDeVigencia({ ...ctx, posicion: { ...ctx.posicion, plantilla_version: 2 } }, inicio).length, 1);
  assert.equal(problemasDeVigencia({ ...ctx, territorio: { ...ctx.territorio, version_id: 9 } }, inicio).length, 1);
  const sinPermiso = { ...inicio, permisos: inicio.permisos.filter((p) => p.modulo !== "PROMOCION") };
  assert.equal(problemasDeVigencia(ctx, sinPermiso).length, 1);
  const def: ContextoDefensa = { modulo: "DEFENSA", org_version_id: 1, cuenta_id: null, rol: "RG", calidad: "TITULAR", zona_uid: 1, casilla_uid: null, etiqueta: "Z", vinculo: ctx.vinculo };
  assert.deepEqual(problemasDeVigencia(def, inicio), []);
  assert.equal(problemasDeVigencia(def, { ...inicio, permisos: [] }).length, 1);
});

test("B-1: mismoContexto compara por valor y detecta cambio de sección, posición o vínculo", () => {
  assert.ok(mismoContexto(ctx, { ...ctx, territorio: { ...ctx.territorio, etiqueta: "otra etiqueta" } }), "la etiqueta no cuenta");
  assert.ok(!mismoContexto(ctx, { ...ctx, territorio: { ...ctx.territorio, seccion_version_id: 51 } }));
  assert.ok(!mismoContexto(ctx, { ...ctx, posicion: { ...ctx.posicion, posicion_clave: "G1-P2" } }));
  assert.ok(!mismoContexto(ctx, { ...ctx, vinculo: { ...ctx.vinculo, version: 3 } }));
});

/* ------------------------------------------------------------------ */
/* B-4. Espejo síncrono del autoguardado                                */
/* ------------------------------------------------------------------ */

function memoria(): AlmacenEspejo {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

test("B-4: el espejo se escribe y lee de forma síncrona, aislado por usuario y modalidad", () => {
  const s = memoria();
  assert.ok(espejoGuardar("u1", "OCR", { captura_id: "id-1", formData: { nombre_completo: "A" }, contexto: ctx, en: 10 }, s));
  assert.equal(espejoLeer("u1", "OCR", s)?.captura_id, "id-1");
  assert.equal(espejoLeer("u2", "OCR", s), null);
  assert.equal(espejoLeer("u1", "MANUAL_COMPLETA", s), null);
  espejoBorrar("u1", "OCR", s);
  assert.equal(espejoLeer("u1", "OCR", s), null);
  assert.equal(espejoLeer("u1", "OCR", null), null, "sin sessionStorage no rompe");
});

test("B-4: al arrancar gana el espejo sólo si es del mismo borrador y más reciente que IndexedDB", () => {
  const durable = { captura_id: "id-1", formData: { nombre_completo: "VIEJO" }, contexto: ctx, updatedAt: "2026-10-11T10:00:00.000Z" };
  const reciente = { captura_id: "id-1", formData: { nombre_completo: "NUEVO" }, contexto: ctx, en: Date.parse("2026-10-11T10:00:00.500Z") };
  const viejo = { ...reciente, en: Date.parse("2026-10-11T09:00:00.000Z") };
  const otro = { ...reciente, captura_id: "id-2" };
  assert.equal(fusionarArranque(durable, reciente).origen, "espejo");
  assert.equal(fusionarArranque(durable, reciente).reescribir, true, "se vuelve a persistir en IndexedDB");
  assert.equal(fusionarArranque(durable, viejo).origen, "durable");
  assert.equal(fusionarArranque(durable, otro).origen, "durable", "un espejo de otro borrador no pisa el durable");
  assert.equal(fusionarArranque(undefined, reciente).origen, "espejo", "sin durable (autoguardado no llegó) se recupera del espejo");
  assert.equal(fusionarArranque(undefined, null).origen, "nuevo");
});

test("B-2: los textos de Pendientes no rompen con códigos propios de la cola (NO_RECIBIDA, AUTH_REQUIRED, INTERNO)", async () => {
  const { describirEstado } = await import("@/lib/queue/texto");
  const base = { captura_id: "x", ownerAuthId: "u", modulo: "PROMOCION" as const, mode: "OCR" as const, formData: {}, createdAt: "x", updatedAt: "x", attempts: 1, nextAttemptAt: 0 };
  for (const code of ["NO_RECIBIDA", "AUTH_REQUIRED", "INTERNO", "CONSULTA_RED", "ACUSE_INDETERMINADO:FUERA_DE_VENTANA_30_DIAS", "LO_QUE_SEA"]) {
    for (const status of ["PENDIENTE", "INCIERTA", "REQUIERE_CORRECCION"] as const) {
      const t = describirEstado({ ...base, status, lastErrorCode: code });
      assert.ok(t.titulo.length > 0 && t.detalle.length > 0, `${status}/${code}`);
    }
  }
  const ind = describirEstado({ ...base, status: "INCIERTA", lastErrorCode: "ACUSE_INDETERMINADO:FUERA_DE_VENTANA_30_DIAS" });
  assert.match(ind.detalle, /30 días/);
  assert.match(ind.detalle, /No se reenvía/);
});

/* ------------------------------------------------------------------ */
/* B-2. Comprobar con el servidor ≠ reenviar                            */
/* ------------------------------------------------------------------ */

afterEach(async () => {
  const { draftStore } = await import("@/lib/storage/idb");
  for (const d of await draftStore.list()) await draftStore.remove(d.captura_id);
});

test("B-2: comprobarAcuse sólo consulta: con NO_EXISTE deja PENDIENTE sin llamar a recibir ni arrancar la cola", async () => {
  // Se inyecta el puerto de transporte global que usa lib/queue/browser.
  const transporte = await import("@/lib/api/transporte");
  const { draftStore } = await import("@/lib/storage/idb");
  const browser = await import("@/lib/queue/browser");
  const mock = puertoMock({
    "public.captura_estado": { data: { ok: true, hora_servidor: "x", capturas: [] }, error: null },
    "public.promocion_recibir_captura": { data: { ok: true, codigo: "RECIBIDA", captura_id: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", estado_recepcion: "RECIBIDA" }, error: null },
  });
  Object.assign(transporte.puertoSupabase, mock);
  const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  await draftStore.put({
    captura_id: id,
    ownerAuthId: "u1",
    modulo: "PROMOCION",
    mode: "OCR",
    status: "INCIERTA",
    formData: {},
    contexto: ctx,
    requestPayload: { modulo: "PROMOCION", solicitud: { contrato_version: "PROMOCION-1", captura_id: id, modulo: "PROMOCION", vinculo: { id: ctx.vinculo.id, version: 2 }, territorio: { seccion_version_id: 50 }, posicion: { plantilla_version: 1, rol: "PROMOVIDO", grupo: 1, ordinal: 1 }, persona: { nombre_completo: "X Y", clave_elector: "X", domicilio_estado: "NO_PRESENTE", domicilio: null, origen: "MANUAL" } } },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    attempts: 1,
    nextAttemptAt: 0,
  });
  const r = await browser.comprobarAcuse(id, "u1");
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(r, "no-recibida");
  assert.equal((await draftStore.get(id))!.status, "PENDIENTE");
  assert.deepEqual(mock.llamadas.map((l) => l.nombre), ["captura_estado"], "ningún envío: comprobar no reenvía");
});
