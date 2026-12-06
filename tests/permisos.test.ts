import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInicio } from "@/lib/schemas/inicio";
import { agruparPlantilla, ambitosDe, describirAmbito, moduloVisible, opcionesMenu, tienePermiso } from "@/lib/permisos/permisos";
import { INICIO_FORMA_SQL_INSTALADO } from "@/tests/apoyo/inicio-forma-sql";
import {
  MOCK_INICIO_AMBOS_MODULOS,
  MOCK_INICIO_SIN_PERMISOS,
  MOCK_INICIO_SOLO_CONSULTA_PROMOCION,
} from "@/lib/api/mocks/inicio.mock";

const ambos = parseInicio(MOCK_INICIO_AMBOS_MODULOS)!;
const consulta = parseInicio(MOCK_INICIO_SOLO_CONSULTA_PROMOCION)!;
const sin = parseInicio(MOCK_INICIO_SIN_PERMISOS)!;

test("el menú muestra Promoción, Defensa, vínculos y pendientes cuando hay CAPTURAR en ambos", () => {
  const ids = opcionesMenu(ambos).map((o) => o.id);
  assert.deepEqual(ids, ["promocion", "defensa", "vinculos", "pendientes"]);
  assert.ok(opcionesMenu(ambos).every((o) => o.puedeCapturar));
});

test("sólo consulta: aparece el módulo marcado como consulta, sin vínculos ni pendientes", () => {
  const opciones = opcionesMenu(consulta);
  assert.deepEqual(
    opciones.map((o) => o.id),
    ["promocion"],
  );
  assert.equal(opciones[0]?.puedeCapturar, false);
});

test("sin permisos: menú vacío (la pantalla explica, no muestra botones muertos)", () => {
  assert.deepEqual(opcionesMenu(sin), []);
  assert.equal(moduloVisible(sin.permisos, "PROMOCION"), false);
  assert.equal(tienePermiso(sin.permisos, "DEFENSA", "CAPTURAR"), false);
});

test("los ámbitos no se repiten y se describen sin IDs internos", () => {
  const a = ambitosDe(ambos.permisos, "PROMOCION");
  assert.equal(a.length, 1, "CAPTURAR y CONSULTAR sobre el mismo municipio cuentan una vez");
  assert.equal(describirAmbito(a[0]!), "Almoloya del Río");
  assert.equal(describirAmbito({ tipo: "ENTIDAD", ref: null, entidad: 2 }), "Toda la entidad");
  assert.equal(describirAmbito({ tipo: "MUNICIPIO", ref: 4, entidad: 2 }), "Municipio 4");
});

test("la plantilla se agrupa a partir de lo que llega, sin conocer el 37", () => {
  const grupos = agruparPlantilla(parseInicio(INICIO_FORMA_SQL_INSTALADO)!);
  assert.equal(grupos[0]?.grupo, null, "coordinador general sin grupo va primero");
  assert.equal(grupos.length, 7, "sin grupo + 6 grupos");
  const total = grupos.reduce((n, g) => n + g.posiciones.length, 0);
  assert.equal(total, 37);
  assert.deepEqual(agruparPlantilla({ ...ambos, promocion: { ...ambos.promocion, posiciones: null } }), []);
});
