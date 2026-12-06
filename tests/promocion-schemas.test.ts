import { test } from "node:test";
import assert from "node:assert/strict";
import { clavePosicion, familiaresDelPuesto, leerClavePosicion } from "@/lib/promocion/posiciones";
import { estadoPosicion, parseAvanceResumen, parseSeccionEstado } from "@/lib/schemas/promocion";

const SECCION = {
  ok: true,
  modelo: "ALMOLOYA_V1",
  generado_en: "2026-10-11T12:00:00+00:00",
  fuente: "EN_VIVO",
  seccion: { seccion_version_id: 50, version_id: 7, numero: 151, municipio_clave: 6, distrito_local: 29 },
  plantilla_version: 3,
  resumen: {
    metas: { enlaces: 10, rfv: 100, familiares_minimos: 500 },
    enlaces_cubiertos: 1,
    rfv_cubiertos: 1,
    familiares_cubiertos: 1,
    familiares_cobertura_minima: 1,
    rfv_con_minimo_familiares: 0,
    posiciones_previstas: 610,
    posiciones_cubiertas: 3,
    candidaturas_provisionales: 5,
    excedentes: 1,
    retenidas: 1,
    bajas: 0,
    capturas_recibidas: 7,
  },
  ocupacion: [
    ["SV50-E1", 2, 1, 0],
    ["SV50-E1-R1", 2, 0, 0],
    ["SV50-E1-R1-F1", 1, 0, 1],
  ],
  columnas_ocupacion: ["posicion_clave", "provisionales", "excedentes", "retenidas"],
};

test("promocion_seccion_estado: valida la forma de Almoloya y preserva las metas", () => {
  const r = parseSeccionEstado(SECCION);
  assert.ok(r);
  assert.equal(r.fuente, "EN_VIVO");
  assert.deepEqual(r.resumen.metas, { enlaces: 10, rfv: 100, familiares_minimos: 500 });
  assert.equal(r.ocupacion.length, 3);
  assert.ok(!("ok" in r));
});

test("promocion_seccion_estado: cinco candidaturas en tres posiciones cuentan como tres puestos cubiertos", () => {
  const r = parseSeccionEstado(SECCION)!;
  const cubiertas = r.ocupacion.filter((f) => estadoPosicion(f).cubierta).length;
  assert.equal(cubiertas, r.resumen.posiciones_cubiertas);
  assert.equal(r.resumen.candidaturas_provisionales, 5);
  assert.notEqual(cubiertas, r.resumen.candidaturas_provisionales);
});

test("estadoPosicion distingue libre, cubierta, llena, excedentes y retenidas", () => {
  assert.deepEqual(estadoPosicion(undefined), { provisionales: 0, excedentes: 0, retenidas: 0, cubierta: false, llena: false });
  assert.deepEqual(estadoPosicion(["SV50-E1", 1, 0, 0]), { provisionales: 1, excedentes: 0, retenidas: 0, cubierta: true, llena: false });
  assert.deepEqual(estadoPosicion(["SV50-E1", 2, 3, 0]), { provisionales: 2, excedentes: 3, retenidas: 0, cubierta: true, llena: true });
  assert.deepEqual(estadoPosicion(["SV50-E1", 0, 0, 1]), { provisionales: 0, excedentes: 0, retenidas: 1, cubierta: false, llena: false });
});

test("promocion_seccion_estado rechaza fuente antigua, ocupación inválida, ok:false y metas incompatibles", () => {
  assert.equal(parseSeccionEstado({ ...SECCION, fuente: "AVANCE_DIFERIDO" }), null);
  assert.equal(parseSeccionEstado({ ...SECCION, ocupacion: [["SV50-E1", "dos"]] }), null);
  assert.equal(parseSeccionEstado({ ...SECCION, ok: false }), null);
  assert.equal(parseSeccionEstado({ ...SECCION, resumen: { ...SECCION.resumen, metas: { enlaces: 10, rfv: 99, familiares_minimos: 500 } } }), null);
});

const AVANCE = {
  ok: true,
  modelo: "ALMOLOYA_V1",
  generado_en: "2026-10-11T12:00:00+00:00",
  fuente: "EN_VIVO",
  plantilla_version: 3,
  desglose: "TOTAL",
  secciones: [10, 5, 13, 10, 7].map((enlaces, i) => ({
    numero: 151 + i,
    seccion_version_id: 50 + i,
    municipio_clave: 6,
    distrito_local: 29,
    resumen: {
      ...SECCION.resumen,
      metas: { enlaces, rfv: enlaces * 10, familiares_minimos: enlaces * 50 },
      posiciones_previstas: enlaces * 61,
      posiciones_cubiertas: 0,
      enlaces_cubiertos: 0,
      rfv_cubiertos: 0,
      familiares_cubiertos: 0,
      familiares_cobertura_minima: 0,
      candidaturas_provisionales: 0,
      excedentes: 0,
      retenidas: 0,
      capturas_recibidas: 0,
    },
  })),
  total: {
    enlaces_meta: 45, rfv_meta: 450, familiares_meta: 2250, enlaces: 0, rfv: 0, familiares: 0,
    familiares_cobertura: 0, rfv_con_minimo: 0, previstas: 2745, cubiertas: 0, candidaturas: 0, excedentes: 0, retenidas: 0,
  },
  porcentaje: 0,
  zona_horaria: "America/Mexico_City",
};

test("promocion_avance_resumen: incluye las cinco secciones y sus metas desde cero", () => {
  const r = parseAvanceResumen(AVANCE);
  assert.ok(r);
  assert.equal(r.fuente, "EN_VIVO");
  assert.deepEqual(r.secciones.map((s) => s.numero), [151, 152, 153, 154, 155]);
  assert.deepEqual(r.secciones.map((s) => s.resumen.posiciones_previstas), [610, 305, 793, 610, 427]);
  assert.equal(r.total.previstas, 2745);
  assert.equal(r.total.cubiertas, 0);
  assert.equal(r.zona_horaria, "America/Mexico_City");
});

test("promocion_avance_resumen rechaza desglose desconocido, filas incompletas y fuente diferida", () => {
  assert.equal(parseAvanceResumen({ ...AVANCE, desglose: "SECCION" }), null);
  assert.equal(parseAvanceResumen({ ...AVANCE, secciones: [{ numero: 151 }] }), null);
  assert.equal(parseAvanceResumen({ ...AVANCE, fuente: "AVANCE_DIFERIDO" }), null);
});

test("las claves de puesto respetan el ID de la versión y los límites de cada rama", () => {
  const metas = SECCION.resumen.metas;
  const posicion = { rol: "FAMILIAR", enlace: 10, rfv: 10, familiar: 6 } as const;
  assert.equal(clavePosicion(50, posicion), "SV50-E10-R10-F6");
  assert.deepEqual(leerClavePosicion("SV50-E10-R10-F6", 50, metas), posicion);
  assert.equal(leerClavePosicion("SV151-E10-R10-F6", 50, metas), null);
  assert.equal(leerClavePosicion("SV50-E11-R10-F6", 50, metas), null);
  assert.equal(leerClavePosicion("SV50-E10-R11-F6", 50, metas), null);
  assert.equal(leerClavePosicion("SV50-E10-R10-F10000000", 50, metas), null);
});

test("familiares adicionales leen sólo los puestos del RFV elegido y proponen el siguiente índice", () => {
  const metas = SECCION.resumen.metas;
  assert.deepEqual(familiaresDelPuesto([], 50, metas, 1, 1), { existentes: [], siguiente: 6 });
  assert.deepEqual(familiaresDelPuesto([
    ["SV50-E1-R1-F6", 2, 1, 0],
    ["SV50-E1-R1-F7", 0, 0, 1],
    ["SV50-E1-R2-F12", 1, 0, 0],
    ["SV50-E2-R1-F10", 1, 0, 0],
    ["SV51-E1-R1-F40", 1, 0, 0],
  ], 50, metas, 1, 1), { existentes: [6, 7], siguiente: 8 });
});
