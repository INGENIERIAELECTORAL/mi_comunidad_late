import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInicio } from "@/lib/schemas/inicio";
import {
  MOCK_INICIO_AMBOS_MODULOS,
  MOCK_INICIO_SIN_PERMISOS,
  MOCK_INICIO_SOLO_CONSULTA_PROMOCION,
} from "@/lib/api/mocks/inicio.mock";

test("el validador acepta la forma exacta de captura_inicio (MOCK con la misma forma)", () => {
  const r = parseInicio(MOCK_INICIO_AMBOS_MODULOS);
  assert.ok(r);
  assert.equal(r.cuenta.cuenta_id, MOCK_INICIO_AMBOS_MODULOS.cuenta.cuenta_id);
  assert.equal(r.permisos.length, 4);
  assert.deepEqual(r.promocion.posiciones, []);
  assert.equal(r.promocion.modelo, "ALMOLOYA_V1");
  assert.deepEqual(r.promocion.roles, ["ENLACE", "RFV", "FAMILIAR"]);
  assert.equal(r.promocion.candidaturas_por_puesto, 2);
  assert.deepEqual(r.promocion.metas?.map((m) => [m.seccion, m.enlaces, m.rfv, m.familiares_minimos]), [
    [151, 10, 100, 500], [152, 5, 50, 250], [153, 13, 130, 650],
    [154, 10, 100, 500], [155, 7, 70, 350],
  ]);
  assert.ok(!("ok" in r), "el campo ok no se filtra al resto de la app");
});

test("acepta una cuenta sin permisos (lista vacía, no null)", () => {
  const r = parseInicio(MOCK_INICIO_SIN_PERMISOS);
  assert.ok(r);
  assert.deepEqual(r.permisos, []);
});

test("acepta sólo consulta en un municipio", () => {
  const r = parseInicio(MOCK_INICIO_SOLO_CONSULTA_PROMOCION);
  assert.ok(r);
  assert.equal(r.permisos[0]?.alcance_tipo, "MUNICIPIO");
  assert.equal(r.permisos[0]?.alcance_ref, 6);
});

test("rechaza ok:false, módulos desconocidos y cuenta_id que no es uuid", () => {
  assert.equal(parseInicio({ ...MOCK_INICIO_AMBOS_MODULOS, ok: false }), null);
  assert.equal(
    parseInicio({
      ...MOCK_INICIO_AMBOS_MODULOS,
      permisos: [{ modulo: "OTRO", accion: "CAPTURAR", alcance_tipo: "ENTIDAD", entidad: 2, alcance_ref: null }],
    }),
    null,
    "un módulo que el backend no tiene no se acepta",
  );
  assert.equal(parseInicio({ ...MOCK_INICIO_AMBOS_MODULOS, cuenta: { cuenta_id: "x", nombre_visible: "y" } }), null);
  assert.equal(parseInicio(null), null);
  assert.equal(parseInicio([]), null);
  assert.equal(parseInicio("ok"), null);
});

test("ENTIDAD lleva alcance_ref null; MUNICIPIO/DISTRITO_LOCAL llevan número", () => {
  const r = parseInicio({
    ...MOCK_INICIO_SIN_PERMISOS,
    permisos: [{ modulo: "DEFENSA", accion: "CONSULTAR", alcance_tipo: "ENTIDAD", entidad: 2, alcance_ref: null, ambito_legado_id: null }],
  });
  assert.ok(r);
  assert.equal(r.permisos[0]?.alcance_ref, null);
});
