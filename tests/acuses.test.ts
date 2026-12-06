import { test } from "node:test";
import assert from "node:assert/strict";
import { buscarAcusePromocion, parseAcusePromocion } from "@/lib/queue/ack-promocion";
import { buscarAcuseDefensa, parseRecepcionDefensa } from "@/lib/queue/ack-defensa";

const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const OTRO = "9c858901-8a57-4791-81fe-4c455b099bc9";

/** Forma literal de promocion.ack() según el SQL instalado. */
const ACK_PROMO = {
  ok: true,
  codigo: "RECIBIDA",
  captura_id: ID,
  estado_recepcion: "RECIBIDA",
  recibida_en: "2026-10-11T03:00:00+00:00",
  hora_servidor: "2026-10-11T03:00:01+00:00",
  contrato_version: "PROMOCION-1",
  recuperada: false,
  candidatura: { estado: "PROVISIONAL", slot: 1, posicion_clave: "G2-P3", plantilla_version: 1 },
  fotos: [],
};

test("Promoción: acuse con la forma del SQL se confirma y resume sin PII", () => {
  const v = parseAcusePromocion(ACK_PROMO, ID);
  assert.equal(v.outcome, "CONFIRMADO");
  if (v.outcome === "CONFIRMADO") {
    assert.deepEqual(v.acuse, { modulo: "PROMOCION", recepcion: "RECIBIDA", asignacion: "PROVISIONAL", recibidaEn: "2026-10-11T03:00:00+00:00" });
  }
});

test("Promoción: id distinto, sin estado_recepcion, ok:false, arreglo o texto → ambiguo (no se borra nada)", () => {
  assert.equal(parseAcusePromocion({ ...ACK_PROMO, captura_id: OTRO }, ID).outcome, "AMBIGUO");
  assert.equal(parseAcusePromocion({ ...ACK_PROMO, estado_recepcion: undefined }, ID).outcome, "AMBIGUO");
  assert.equal(parseAcusePromocion({ ...ACK_PROMO, ok: false }, ID).outcome, "AMBIGUO");
  assert.equal(parseAcusePromocion([ACK_PROMO], ID).outcome, "AMBIGUO");
  assert.equal(parseAcusePromocion("ok", ID).outcome, "AMBIGUO");
});

test("Promoción: captura_estado.capturas → encontrada / no encontrada / forma inválida", () => {
  const encontrada = buscarAcusePromocion([{ ...ACK_PROMO, captura_id: OTRO }, ACK_PROMO], ID);
  assert.equal(encontrada?.outcome, "CONFIRMADO");
  assert.equal(buscarAcusePromocion([{ ...ACK_PROMO, captura_id: OTRO }], ID), null);
  assert.equal(buscarAcusePromocion({ capturas: [] }, ID)?.outcome, "AMBIGUO");
});

test("Defensa: recepción NUEVA/REPETIDA se confirma; otra cosa es ambigua", () => {
  const nueva = parseRecepcionDefensa({ captura_id: ID, recepcion: "NUEVA", estado_asignacion: "PROVISIONAL", servidor_en: "2026-10-11T03:00:00+00:00" }, ID);
  assert.equal(nueva.outcome, "CONFIRMADO");
  if (nueva.outcome === "CONFIRMADO") assert.equal(nueva.acuse.recepcion, "NUEVA");
  assert.equal(parseRecepcionDefensa({ captura_id: ID, recepcion: "REPETIDA" }, ID).outcome, "CONFIRMADO");
  assert.equal(parseRecepcionDefensa({ captura_id: ID, recepcion: "RARA" }, ID).outcome, "AMBIGUO");
  assert.equal(parseRecepcionDefensa({ captura_id: OTRO, recepcion: "NUEVA" }, ID).outcome, "AMBIGUO");
});

test("Defensa: estado_capturas es un ARREGLO directo; un objeto es forma inválida; ausencia = no está", () => {
  const fila = { captura_id: ID, estado_asignacion: "ASIGNADA", foto: null, version_obsoleta: false, recibida_en: "2026-10-11T03:00:00+00:00" };
  const v = buscarAcuseDefensa([fila], ID);
  assert.equal(v?.outcome, "CONFIRMADO");
  assert.equal(buscarAcuseDefensa([], ID), null);
  assert.equal(buscarAcuseDefensa({ ok: true, capturas: [fila] }, ID)?.outcome, "AMBIGUO", "el parser de Promoción no sirve aquí ni al revés");
});

test("los parsers no se mezclan: un acuse de Promoción no confirma una captura de Defensa", () => {
  assert.equal(parseRecepcionDefensa(ACK_PROMO, ID).outcome, "AMBIGUO");
});
