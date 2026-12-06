import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { draftStore, DraftOwnerMismatchError, discardDraft, latestEditableDraft, listOwnerDrafts, markDraftPending, purgeOwnerData, purgeStoredReceipts, saveFormDraft } from "@/lib/storage/idb";
import type { RequestPayload, StoredDraft } from "@/lib/queue/types";

/**
 * Pruebas sobre una implementación REAL de IndexedDB (`fake-indexeddb`).
 * Atomicidad, congelación del payload (ahora también INCIERTA) y aislamiento
 * por usuario dependen del modelo de transacciones, no de un Map.
 */
const USUARIO_A = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const USUARIO_B = "01890a5d-ac96-774b-bcce-b302099a8057";
const ID = "11111111-1111-4111-8111-111111111111";
const CTX = { modulo: "PROMOCION" as const, contrato_version: "PROMOCION-1", vinculo: { id: USUARIO_B, version: 1, nombre: "V" }, territorio: { version_id: 1, seccion_version_id: 1, numero: 1, etiqueta: "S" }, posicion: { plantilla_version: 1, posicion_clave: "G1-P1", rol: "PROMOVIDO", grupo: 1, ordinal: 1 } };

function payload(nombre: string): RequestPayload {
  return {
    modulo: "PROMOCION",
    solicitud: {
      contrato_version: "PROMOCION-1",
      captura_id: ID,
      modulo: "PROMOCION",
      vinculo: { id: USUARIO_B, version: 1 },
      territorio: { seccion_version_id: 1 },
      posicion: { plantilla_version: 1, rol: "PROMOVIDO", grupo: 1, ordinal: 1 },
      persona: { nombre_completo: nombre, clave_elector: "X", domicilio_estado: "NO_PRESENTE", domicilio: null, origen: "MANUAL" },
    },
  };
}

afterEach(async () => {
  for (const d of await draftStore.list()) await draftStore.remove(d.captura_id);
});

test("el borrador se guarda y se recupera por modalidad y usuario", async () => {
  assert.equal(await saveFormDraft({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { nombre_completo: "A" }, contexto: CTX }), "saved");
  const d = await latestEditableDraft("OCR", USUARIO_A);
  assert.equal(d?.captura_id, ID);
  assert.equal(await latestEditableDraft("OCR", USUARIO_B), undefined, "otro usuario no lo ve");
  assert.equal(await latestEditableDraft("MANUAL_COMPLETA", USUARIO_A), undefined);
});

test("markDraftPending persiste el payload y un autosave tardío NO degrada a BORRADOR", async () => {
  await saveFormDraft({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 1 }, contexto: CTX });
  assert.equal(await markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 1 }, contexto: CTX, requestPayload: payload("UNO") }), "pending");
  assert.equal(await saveFormDraft({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 2 }, contexto: CTX }), "ignored");
  const d = await draftStore.get(ID);
  assert.equal(d?.status, "PENDIENTE");
  assert.deepEqual(d?.formData, { v: 1 });
});

test("payload congelado en PENDIENTE, SINCRONIZANDO e INCIERTA: una corrección no sobrescribe lo que pudo llegar", async () => {
  for (const status of ["PENDIENTE", "SINCRONIZANDO", "INCIERTA"] as const) {
    await draftStore.put({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status, formData: { v: 1 }, contexto: CTX, requestPayload: payload("ORIGINAL"), createdAt: "2026-10-11T00:00:00Z", updatedAt: "2026-10-11T00:00:00Z", attempts: 2, nextAttemptAt: 123 } satisfies StoredDraft);
    const r = await markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 2 }, contexto: CTX, requestPayload: payload("CORREGIDO") });
    assert.equal(r, "frozen", status);
    const d = (await draftStore.get(ID))!;
    assert.equal(d.status, status, "el estado se conserva");
    assert.equal((d.requestPayload as RequestPayload).solicitud.persona.nombre_completo, "ORIGINAL");
    assert.equal(d.nextAttemptAt, 123, "se respeta el backoff en curso");
  }
});

test("REQUIERE_CORRECCION sí acepta el payload corregido (el servidor no escribió nada)", async () => {
  await draftStore.put({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "REQUIERE_CORRECCION", formData: { v: 1 }, contexto: CTX, requestPayload: payload("MALO"), createdAt: "2026-10-11T00:00:00Z", updatedAt: "2026-10-11T00:00:00Z", attempts: 1, nextAttemptAt: 0, lastErrorCode: "CONTRATO_INVALIDO:clave_elector" });
  assert.equal(await markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 2 }, contexto: CTX, requestPayload: payload("BUENO") }), "pending");
  const d = (await draftStore.get(ID))!;
  assert.equal(d.status, "PENDIENTE");
  assert.equal((d.requestPayload as RequestPayload).solicitud.persona.nombre_completo, "BUENO");
  assert.equal(d.lastErrorCode, undefined);
});

test("GUARDADA no se vuelve a encolar; otro usuario no puede tocar el borrador", async () => {
  await draftStore.put({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "GUARDADA", formData: null, createdAt: "x", updatedAt: "x", attempts: 1, nextAttemptAt: 0, storedAt: "x" });
  assert.equal(await markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: {}, contexto: CTX, requestPayload: payload("X") }), "already-stored");
  await assert.rejects(markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_B, modulo: "PROMOCION", mode: "OCR", formData: {}, contexto: CTX, requestPayload: payload("X") }), DraftOwnerMismatchError);
});

test("descartar sólo retira borradores/correcciones; nunca algo que pudo llegar al servidor", async () => {
  await draftStore.put({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "INCIERTA", formData: {}, requestPayload: payload("X"), createdAt: "x", updatedAt: "x", attempts: 1, nextAttemptAt: 0 });
  await discardDraft(ID, USUARIO_A);
  assert.ok(await draftStore.get(ID), "INCIERTA no se descarta");
  await draftStore.put({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "REQUIERE_CORRECCION", formData: {}, requestPayload: payload("X"), createdAt: "x", updatedAt: "x", attempts: 1, nextAttemptAt: 0 });
  await discardDraft(ID, USUARIO_B);
  assert.ok(await draftStore.get(ID), "otro usuario no descarta");
  await discardDraft(ID, USUARIO_A);
  assert.equal(await draftStore.get(ID), undefined);
});

test("logout retira sólo acuses; purgar retira todo lo del usuario y nada de otros", async () => {
  await draftStore.put({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "GUARDADA", formData: null, createdAt: "x", updatedAt: "x", attempts: 0, nextAttemptAt: 0 });
  await draftStore.put({ captura_id: USUARIO_B, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "PENDIENTE", formData: {}, requestPayload: payload("P"), createdAt: "y", updatedAt: "y", attempts: 0, nextAttemptAt: 0 });
  await draftStore.put({ captura_id: USUARIO_A, ownerAuthId: USUARIO_B, modulo: "DEFENSA", mode: "OCR", status: "PENDIENTE", formData: {}, requestPayload: payload("Q"), createdAt: "z", updatedAt: "z", attempts: 0, nextAttemptAt: 0 });
  assert.equal(await purgeStoredReceipts(USUARIO_A), 1);
  assert.equal((await listOwnerDrafts(USUARIO_A)).length, 1);
  assert.equal(await purgeOwnerData(USUARIO_A), 1);
  assert.equal((await listOwnerDrafts(USUARIO_B)).length, 1);
});

test("B-1: el contexto se guarda con el borrador y queda congelado junto con el payload", async () => {
  await saveFormDraft({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 1 }, contexto: CTX });
  const d1 = (await draftStore.get(ID))!;
  assert.deepEqual(d1.contexto, CTX);
  await markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 1 }, contexto: CTX, requestPayload: payload("UNO") });
  const otro = { ...CTX, posicion: { ...CTX.posicion, posicion_clave: "G2-P2" } };
  assert.equal(await markDraftPending({ captura_id: ID, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", formData: { v: 2 }, contexto: otro, requestPayload: payload("DOS") }), "frozen");
  const d2 = (await draftStore.get(ID))!;
  assert.equal(d2.contexto?.modulo === "PROMOCION" ? d2.contexto.posicion.posicion_clave : "", "G1-P1", "el contexto encolado no cambia");
  assert.equal((d2.requestPayload as RequestPayload).solicitud.persona.nombre_completo, "UNO");
});
