import test from "node:test";
import assert from "node:assert/strict";
import { enlacesPermitidos, leerClavePosicion, familiaresDelPuesto, limitesPosicion } from "@/lib/promocion/posiciones";
import { metasConsistentes, metasPromocionSchema } from "@/lib/schemas/promocion";

const propia = { enlaces: 1, rfv: 10, familiares_minimos: 50, enlaces_permitidos: [7] };

test("el enlace conserva su ordinal real y diez RFV al ver solo su rama", () => {
  assert.deepEqual(enlacesPermitidos(propia), [7]);
  assert.equal(limitesPosicion(propia).rfvPorEnlace, 10);
  assert.equal(limitesPosicion(propia).familiaresMinimos, 5);
  assert.deepEqual(leerClavePosicion("SV5-E7-R10", 5, propia), { rol: "RFV", enlace: 7, rfv: 10, familiar: null });
});

test("rechaza enlaces ajenos, otra seccion y RFV fuera del catalogo", () => {
  assert.equal(leerClavePosicion("SV5-E1-R1", 5, propia), null);
  assert.equal(leerClavePosicion("SV3-E7-R1", 5, propia), null);
  assert.equal(leerClavePosicion("SV5-E7-R11", 5, propia), null);
});

test("los familiares adicionales se calculan solo en la rama permitida", () => {
  assert.deepEqual(familiaresDelPuesto([["SV5-E7-R1-F6", 1, 0, 0], ["SV5-E1-R1-F9", 1, 0, 0]], 5, propia, 7, 1), { existentes: [6], siguiente: 7 });
});

test("la coordinacion conserva todos los enlaces sin una restriccion individual", () => {
  const municipal = { enlaces: 7, rfv: 70, familiares_minimos: 350 };
  assert.deepEqual(enlacesPermitidos(municipal), [1, 2, 3, 4, 5, 6, 7]);
  assert.notEqual(leerClavePosicion("SV5-E7-R10-F6", 5, municipal), null);
});

test("la respuesta valida y conserva enlaces_permitidos, rechazando duplicados o conteos inconsistentes", () => {
  const schema = metasPromocionSchema.refine(metasConsistentes);
  assert.deepEqual(schema.parse(propia).enlaces_permitidos, [7]);
  assert.equal(schema.safeParse({ ...propia, enlaces_permitidos: [] }).success, false);
  assert.equal(schema.safeParse({ ...propia, enlaces_permitidos: [7, 7] }).success, false);
  assert.equal(schema.safeParse({ ...propia, enlaces_permitidos: [6, 7] }).success, false);
});
