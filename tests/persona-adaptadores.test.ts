import { test } from "node:test";
import assert from "node:assert/strict";
import { origenDe, validarPersona, VALORES_PERSONA_INICIAL, type ValoresPersona } from "@/lib/captura/persona";
import { bytesJson, construirSolicitudDefensa, construirSolicitudPromocion, dispositivoDeclarado } from "@/lib/captura/adaptadores";
import type { ContextoDefensa, ContextoPromocion } from "@/lib/captura/contexto";

const CTX_PROMO: ContextoPromocion = {
  modulo: "PROMOCION",
  contrato_version: "PROMOCION-1",
  vinculo: { id: "11111111-1111-4111-8111-111111111111", version: 3, nombre: "Vínculo Prueba" },
  territorio: { version_id: 1, seccion_version_id: 1194, numero: 1194, etiqueta: "Tijuana · DL 9 · Sección 1194" },
  posicion: { plantilla_version: 1, posicion_clave: "G2-P3", rol: "PROMOVIDO", grupo: 2, ordinal: 3 },
};
const CTX_DEF_RG: ContextoDefensa = {
  modulo: "DEFENSA",
  org_version_id: 1,
  cuenta_id: null,
  rol: "RG",
  calidad: "TITULAR",
  zona_uid: 557,
  casilla_uid: 999,
  etiqueta: "Zona 557",
  vinculo: { id: "11111111-1111-4111-8111-111111111111", version: 3, nombre: "Vínculo Prueba" },
};
const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

const base: ValoresPersona = {
  ...VALORES_PERSONA_INICIAL,
  nombre_completo: "  persona   ficticia ",
  clave_elector: "abcd ef12345678h900",
  celular: "(664) 123 45 67",
  seccion_ine: "1194",
  domicilio_estado: "PRESENTE",
  domicilio: "CALLE   FICTICIA 12-A S/N",
};

test("persona: normaliza sin truncar (espacios, mayúsculas, dígitos) y respeta S/N y guiones", () => {
  const r = validarPersona(base);
  assert.ok(r.ok);
  assert.equal(r.persona.nombre_completo, "persona ficticia");
  assert.equal(r.persona.clave_elector, "ABCDEF12345678H900");
  assert.equal(r.persona.celular, "6641234567");
  assert.equal(r.persona.domicilio, "CALLE FICTICIA 12-A S/N");
  assert.equal(r.persona.origen, "MANUAL");
});

test("persona: clave_elector vacía bloquea (el servidor la exige); null del OCR no se rellena", () => {
  const r = validarPersona({ ...base, clave_elector: "" });
  assert.ok(!r.ok);
  assert.ok(r.issues.some((i) => i.path === "clave_elector"));
});

test("persona: domicilio PRESENTE exige texto; ILEGIBLE/NO_PRESENTE lo mandan null", () => {
  const sin = validarPersona({ ...base, domicilio: "" });
  assert.ok(!sin.ok && sin.issues.some((i) => i.path === "domicilio"));
  const ileg = validarPersona({ ...base, domicilio_estado: "ILEGIBLE", domicilio: "lo que sea" });
  assert.ok(ileg.ok);
  assert.equal(ileg.persona.domicilio, null);
  const nada = validarPersona({ ...base, domicilio_estado: "" });
  assert.ok(!nada.ok && nada.issues.some((i) => i.path === "domicilio_estado"));
});

test("persona: celular con 9 dígitos se rechaza; vacío se omite del JSON", () => {
  assert.ok(!validarPersona({ ...base, celular: "664123456" }).ok);
  const r = validarPersona({ ...base, celular: "" });
  assert.ok(r.ok && !("celular" in r.persona));
});

test("origen: OCR si no se tocó nada leído; OCR_REVISADO si se corrigió; MANUAL sin OCR", () => {
  const leido = { nombre_completo: "persona ficticia", clave_elector: "ABCDEF12345678H900", seccion: "1194", domicilio_ine_texto: "CALLE FICTICIA 12-A S/N" };
  const v: ValoresPersona = { ...base, nombre_completo: "persona ficticia", clave_elector: "ABCDEF12345678H900", domicilio: "CALLE FICTICIA 12-A S/N", ocr_original: leido };
  assert.equal(origenDe(v), "OCR");
  assert.equal(origenDe({ ...v, nombre_completo: "PERSONA FICTICIA CORREGIDA" }), "OCR_REVISADO");
  assert.equal(origenDe({ ...v, ocr_original: null }), "MANUAL");
});

test("adaptador Promoción: sólo las claves del contrato, en la forma exacta", () => {
  const r = validarPersona(base);
  assert.ok(r.ok);
  const s = construirSolicitudPromocion(CTX_PROMO, r.persona, ID, "2026-10-11T00:00:00.000Z", "Android Chrome/130.0");
  assert.deepEqual(Object.keys(s).sort(), ["captura_id", "cliente_creado_en", "contrato_version", "modulo", "persona", "posicion", "territorio", "transporte", "vinculo"]);
  assert.equal(s.modulo, "PROMOCION");
  assert.deepEqual(s.vinculo, { id: CTX_PROMO.vinculo.id, version: 3 });
  assert.deepEqual(s.territorio, { seccion_version_id: 1194 });
  assert.deepEqual(s.posicion, { plantilla_version: 1, rol: "PROMOVIDO", grupo: 2, ordinal: 3 });
  assert.equal(typeof s.posicion.plantilla_version, "number");
  assert.deepEqual(Object.keys(s.persona).sort(), ["celular", "clave_elector", "domicilio", "domicilio_estado", "nombre_completo", "origen", "seccion_ine"]);
  assert.ok(!("ocr_calidad" in s.persona), "el JSON del OCR no viaja al servidor");
  assert.ok(s.transporte!.dispositivo.length <= 64);
});

test("adaptador Promoción es determinista: mismo borrador → mismo JSON (idempotencia útil)", () => {
  const r = validarPersona(base);
  assert.ok(r.ok);
  const a = construirSolicitudPromocion(CTX_PROMO, r.persona, ID, "2026-10-11T00:00:00.000Z", "x");
  const b = construirSolicitudPromocion(CTX_PROMO, r.persona, ID, "2026-10-11T00:00:00.000Z", "x");
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(bytesJson(a) < 16384);
});

test("adaptador Defensa: RG lleva zona y NUNCA casilla; RC lleva casilla; claves permitidas", () => {
  const r = validarPersona(base);
  assert.ok(r.ok);
  const rg = construirSolicitudDefensa(CTX_DEF_RG, r.persona, ID);
  assert.equal(rg.contrato, "DEFENSA_RECEPCION_V1");
  assert.equal(rg.zona_uid, 557);
  assert.ok(!("casilla_uid" in rg));
  assert.ok(!("cuenta_id" in rg), "cuenta_id sólo si la pantalla la fijó");
  const permitidas = ["contrato", "modulo", "captura_id", "cuenta_id", "rol", "calidad", "org_version_id", "zona_uid", "casilla_uid", "vinculo_id", "vinculo_version", "persona", "contexto"];
  assert.ok(Object.keys(rg).every((k) => permitidas.includes(k)));
  const rc = construirSolicitudDefensa({ ...CTX_DEF_RG, rol: "RC", casilla_uid: 4242, cuenta_id: "22222222-2222-4222-8222-222222222222" }, r.persona, ID);
  assert.equal(rc.casilla_uid, 4242);
  assert.ok(!("zona_uid" in rc));
  assert.equal(rc.cuenta_id, "22222222-2222-4222-8222-222222222222");
});

test("dispositivo declarado: sin datos personales, ≤ 64 caracteres, sin caracteres de control", () => {
  const d = dispositivoDeclarado("Mozilla/5.0 (Linux; Android 14; SM-A146U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36\u0007");
  assert.ok(d.length <= 64);
  assert.doesNotMatch(d, /[\p{Cc}]/u);
  assert.match(d, /Android/);
  assert.equal(dispositivoDeclarado(undefined), "web");
});
