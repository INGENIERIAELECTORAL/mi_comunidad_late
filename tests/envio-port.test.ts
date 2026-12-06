import { test } from "node:test";
import assert from "node:assert/strict";
import { crearEnvio } from "@/lib/queue/envio";
import { puertoMock } from "@/tests/apoyo/puerto-mock";
import type { RequestPayload } from "@/lib/queue/types";
import { fueraDeVentanaDefensa, VENTANA_ACUSES_DEFENSA_MS } from "@/lib/queue/envio";

const HOY = { primerEnvioEn: new Date().toISOString() };

const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const promo: RequestPayload = {
  modulo: "PROMOCION",
  solicitud: {
    contrato_version: "PROMOCION-1",
    captura_id: ID,
    modulo: "PROMOCION",
    vinculo: { id: "11111111-1111-4111-8111-111111111111", version: 1 },
    territorio: { seccion_version_id: 1 },
    posicion: { plantilla_version: 1, rol: "PROMOVIDO", grupo: 1, ordinal: 1 },
    persona: { nombre_completo: "PERSONA FICTICIA", clave_elector: "X", domicilio_estado: "NO_PRESENTE", domicilio: null, origen: "MANUAL" },
  },
};
const defensa: RequestPayload = {
  modulo: "DEFENSA",
  solicitud: { contrato: "DEFENSA_RECEPCION_V1", captura_id: ID, rol: "RG", calidad: "TITULAR", org_version_id: 1, zona_uid: 1, vinculo_id: "11111111-1111-4111-8111-111111111111", vinculo_version: 1, persona: {} },
};
const ackPromo = { ok: true, codigo: "RECIBIDA", captura_id: ID, estado_recepcion: "RECIBIDA", recibida_en: "x", hora_servidor: "x", contrato_version: "PROMOCION-1", recuperada: false, candidatura: { estado: "PROVISIONAL", slot: 1 }, fotos: [] };

test("Promoción: envío por public.promocion_recibir_captura con p_solicitud; acuse verificado", async () => {
  const p = puertoMock({ "public.promocion_recibir_captura": { data: ackPromo, error: null } });
  const r = await crearEnvio(p).enviar(promo);
  assert.equal(r.kind, "CONFIRMADO");
  assert.equal(p.llamadas[0]!.nombre, "promocion_recibir_captura");
  assert.deepEqual(Object.keys(p.llamadas[0]!.args), ["p_solicitud"]);
});

test("Promoción: HTTP 200 con acuse de OTRO id no confirma → INCIERTO", async () => {
  const p = puertoMock({ "public.promocion_recibir_captura": { data: { ...ackPromo, captura_id: "9c858901-8a57-4791-81fe-4c455b099bc9" }, error: null } });
  const r = await crearEnvio(p).enviar(promo);
  assert.equal(r.kind, "INCIERTO");
});

test("Promoción: red → INCIERTO; CONTRATO_INVALIDO → RECHAZADO; NO_AUTORIZADO → AUTH", async () => {
  const red = puertoMock({
    "public.promocion_recibir_captura": async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.equal((await crearEnvio(red).enviar(promo)).kind, "INCIERTO");
  const contrato = puertoMock({ "public.promocion_recibir_captura": { data: { ok: false, codigo: "CONTRATO_INVALIDO", detalle: "persona", hora_servidor: "x" }, error: null } });
  assert.equal((await crearEnvio(contrato).enviar(promo)).kind, "RECHAZADO");
  const auth = puertoMock({ "public.promocion_recibir_captura": { data: { ok: false, codigo: "NO_AUTORIZADO", hora_servidor: "x" }, error: null } });
  assert.equal((await crearEnvio(auth).enviar(promo)).kind, "AUTH");
});

test("Defensa: envío por defensa_api.recibir_captura con p_captura; DF003 → RECHAZADO; DF009 → INCIERTO", async () => {
  const ok = puertoMock({ "defensa_api.recibir_captura": { data: { captura_id: ID, recepcion: "NUEVA", estado_asignacion: "PROVISIONAL" }, error: null } });
  const r = await crearEnvio(ok).enviar(defensa);
  assert.equal(r.kind, "CONFIRMADO");
  assert.equal(ok.llamadas[0]!.esquema, "defensa_api");
  assert.deepEqual(Object.keys(ok.llamadas[0]!.args), ["p_captura"]);
  const df3 = puertoMock({ "defensa_api.recibir_captura": { data: null, error: { code: "DF003", message: "CONFLICTO_IDEMPOTENCIA" } } });
  assert.equal((await crearEnvio(df3).enviar(defensa)).kind, "RECHAZADO");
  const df9 = puertoMock({ "defensa_api.recibir_captura": { data: null, error: { code: "DF009", message: "ERROR_TRANSITORIO: respuesta del núcleo común" } } });
  assert.equal((await crearEnvio(df9).enviar(defensa)).kind, "INCIERTO");
});

test("consulta: Promoción usa captura_estado (objeto) y Defensa estado_capturas (arreglo); ausencia = NO_EXISTE", async () => {
  const p = puertoMock({
    "public.captura_estado": { data: { ok: true, hora_servidor: "x", capturas: [] }, error: null },
    "defensa_api.estado_capturas": { data: [{ captura_id: ID, estado_asignacion: "ASIGNADA", recibida_en: "x" }], error: null },
  });
  const envio = crearEnvio(p);
  assert.equal((await envio.consultar(promo, HOY)).kind, "NO_EXISTE");
  const d = await envio.consultar(defensa, HOY);
  assert.equal(d.kind, "ENCONTRADA");
  assert.equal(p.llamadas[0]!.nombre, "captura_estado");
  assert.equal(p.llamadas[1]!.nombre, "estado_capturas");
  assert.equal(p.llamadas[1]!.esquema, "defensa_api");
});

test("consulta sin red → FALLO (el motor mantiene INCIERTA, no reenvía)", async () => {
  const p = puertoMock({
    "public.captura_estado": async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.equal((await crearEnvio(p).consultar(promo, HOY)).kind, "FALLO");
});

test("B-2: Defensa fuera de la ventana de 30 días → lista vacía es INDETERMINADA, no NO_EXISTE", async () => {
  const p = puertoMock({ "defensa_api.estado_capturas": { data: [], error: null } });
  const envio = crearEnvio(p);
  const hace40 = new Date(Date.now() - 40 * 24 * 60 * 60_000).toISOString();
  const r = await envio.consultar(defensa, { primerEnvioEn: hace40 });
  assert.equal(r.kind, "INDETERMINADA");
  const hace5 = new Date(Date.now() - 5 * 24 * 60 * 60_000).toISOString();
  assert.equal((await envio.consultar(defensa, { primerEnvioEn: hace5 })).kind, "NO_EXISTE");
  // Si aparece en la lista, se confirma aunque sea vieja.
  const q = puertoMock({ "defensa_api.estado_capturas": { data: [{ captura_id: ID, estado_asignacion: "ASIGNADA" }], error: null } });
  assert.equal((await crearEnvio(q).consultar(defensa, { primerEnvioEn: hace40 })).kind, "ENCONTRADA");
  // Promoción no tiene esa ventana: una lista vacía vieja sigue siendo NO_EXISTE.
  const s = puertoMock({ "public.captura_estado": { data: { ok: true, hora_servidor: "x", capturas: [] }, error: null } });
  assert.equal((await crearEnvio(s).consultar(promo, { primerEnvioEn: hace40 })).kind, "NO_EXISTE");
  assert.equal(fueraDeVentanaDefensa({ primerEnvioEn: "no-es-fecha" }), true, "sin fecha fiable no se afirma ausencia");
  assert.equal(fueraDeVentanaDefensa({ primerEnvioEn: new Date(Date.now() - VENTANA_ACUSES_DEFENSA_MS + 2 * 24 * 60 * 60_000).toISOString() }), false);
});
