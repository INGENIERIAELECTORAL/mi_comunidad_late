"use client";

import type { DraftStore, StoredDraft } from "@/lib/queue/types";
import type { ContextoCaptura } from "@/lib/captura/contexto";

/**
 * Capa IndexedDB heredada del donador (una conexión, transacciones atómicas,
 * inmutabilidad del payload congelado, nunca degradar a RAM). Cambios:
 *   · base propia `defensa-perrona` (no se mezcla con la del donador);
 *   · `INCIERTA` también congela el payload (pudo llegar al servidor);
 *   · sin almacén de bootstrap (los permisos no se guardan en el teléfono).
 */
const DB_NAME = "defensa-perrona";
/** v2 (Entrega E): almacén `fotos` para la fotografía privada de evidencia. */
const DB_VERSION = 2;
const DRAFTS = "drafts";
export const FOTOS = "fotos";

export type StorageMode = "indexeddb" | "unavailable";

let dbPromise: Promise<IDBDatabase> | null = null;
let draftStorageUnavailable = false;

export class DurableStorageUnavailableError extends Error {
  override readonly name = "DurableStorageUnavailableError";
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new DurableStorageUnavailableError("IDB_UNAVAILABLE"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error ?? new DurableStorageUnavailableError("IDB_UNAVAILABLE"));
    request.onblocked = () => reject(new DurableStorageUnavailableError("IDB_BLOCKED"));
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DRAFTS)) {
        const store = db.createObjectStore(DRAFTS, { keyPath: "captura_id" });
        store.createIndex("owner", "ownerAuthId", { unique: false });
        store.createIndex("status", "status", { unique: false });
      }
      if (!db.objectStoreNames.contains(FOTOS)) {
        const fotos = db.createObjectStore(FOTOS, { keyPath: "foto_id" });
        fotos.createIndex("owner", "ownerAuthId", { unique: false });
        fotos.createIndex("captura", "captura_id", { unique: false });
        fotos.createIndex("estado", "estado", { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

function toPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new DurableStorageUnavailableError("IDB_REQUEST_FAILED"));
  });
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new DurableStorageUnavailableError("IDB_TX_FAILED"));
    tx.onabort = () => reject(tx.error ?? new DurableStorageUnavailableError("IDB_TX_ABORTED"));
  });
}

function asDurableStorageError(error: unknown): DurableStorageUnavailableError {
  if (error instanceof DurableStorageUnavailableError) return error;
  if (error instanceof Error) return new DurableStorageUnavailableError(error.message || "IDB_FAILED");
  return new DurableStorageUnavailableError("IDB_FAILED");
}

/** Transacción atómica sobre un almacén. Compartida por borradores y fotos. */
export async function withStoreDurable<T>(
  nombre: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  try {
    const db = await openDb();
    const tx = db.transaction(nombre, mode);
    const store = tx.objectStore(nombre);
    const value = await run(store, tx);
    await waitTx(tx);
    draftStorageUnavailable = false;
    return value;
  } catch (error) {
    draftStorageUnavailable = true;
    throw asDurableStorageError(error);
  }
}

const withDraftsDurable = <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, tx: IDBTransaction) => Promise<T> | T) => withStoreDurable(DRAFTS, mode, run);

export { toPromise };

export function storageMode(): StorageMode {
  return draftStorageUnavailable ? "unavailable" : "indexeddb";
}

export const draftStore: DraftStore = {
  async list() {
    return withDraftsDurable("readonly", async (store) => (await toPromise(store.getAll())) as StoredDraft[]);
  },
  async get(id) {
    return withDraftsDurable("readonly", async (store) => (await toPromise(store.get(id))) as StoredDraft | undefined);
  },
  async put(draft) {
    await withDraftsDurable("readwrite", (store) => {
      store.put(draft);
    });
  },
  async remove(id) {
    await withDraftsDurable("readwrite", (store) => {
      store.delete(id);
    });
  },
};

export type DraftMode = StoredDraft["mode"];

/** Autosave atómico: nunca degrada un estado posterior a BORRADOR. */
export async function saveFormDraft(input: {
  captura_id: string;
  ownerAuthId: string;
  modulo: StoredDraft["modulo"];
  mode: DraftMode;
  formData: unknown;
  contexto: ContextoCaptura | null;
}): Promise<"saved" | "ignored"> {
  return withDraftsDurable("readwrite", async (store) => {
    const current = (await toPromise(store.get(input.captura_id))) as StoredDraft | undefined;
    if (current && current.ownerAuthId !== input.ownerAuthId) return "ignored";
    if (current && current.status !== "BORRADOR" && current.status !== "REQUIERE_CORRECCION") return "ignored";
    const now = new Date().toISOString();
    store.put({
      captura_id: input.captura_id,
      ownerAuthId: input.ownerAuthId,
      modulo: input.modulo,
      mode: input.mode,
      status: "BORRADOR",
      formData: input.formData,
      contexto: input.contexto ?? current?.contexto,
      requestPayload: current?.requestPayload,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
      attempts: current?.attempts ?? 0,
      nextAttemptAt: 0,
      lastErrorCode: current?.lastErrorCode,
    } satisfies StoredDraft);
    return "saved";
  });
}

export class DraftOwnerMismatchError extends Error {
  override readonly name = "DraftOwnerMismatchError";
}

export type MarkPendingResult = "pending" | "already-stored" | "frozen";

/** Estados en los que el payload YA pudo haber llegado al servidor. */
function payloadIsFrozen(current: StoredDraft | undefined): boolean {
  return current?.status === "PENDIENTE" || current?.status === "SINCRONIZANDO" || current?.status === "INCIERTA";
}

/**
 * Transición atómica a PENDIENTE. Persistir ANTES de enviar. Si IndexedDB no
 * confirma, lanza y no se envía nada. Un payload congelado no se sobrescribe:
 * el servidor conservaría la primera versión y la corrección se perdería en
 * silencio bajo un acuse "REPETIDA".
 */
export async function markDraftPending(input: {
  captura_id: string;
  ownerAuthId: string;
  modulo: StoredDraft["modulo"];
  mode: DraftMode;
  formData: unknown;
  contexto: ContextoCaptura;
  requestPayload: StoredDraft["requestPayload"];
}): Promise<MarkPendingResult> {
  const result = await withDraftsDurable("readwrite", async (store) => {
    const current = (await toPromise(store.get(input.captura_id))) as StoredDraft | undefined;
    if (current && current.ownerAuthId !== input.ownerAuthId) return "owner-mismatch" as const;
    if (current?.status === "GUARDADA") return "already-stored" as const;
    const frozen = payloadIsFrozen(current);
    const now = new Date().toISOString();
    store.put({
      captura_id: input.captura_id,
      ownerAuthId: input.ownerAuthId,
      modulo: input.modulo,
      mode: input.mode,
      status: frozen ? (current!.status as StoredDraft["status"]) : "PENDIENTE",
      formData: frozen ? (current?.formData ?? null) : (input.formData ?? current?.formData ?? null),
      // El contexto queda congelado junto con el payload: describe lo que se envió.
      contexto: frozen ? current?.contexto : input.contexto,
      requestPayload: frozen ? current?.requestPayload : input.requestPayload,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
      attempts: current?.attempts ?? 0,
      nextAttemptAt: frozen ? (current?.nextAttemptAt ?? 0) : 0,
      lastErrorCode: frozen ? current?.lastErrorCode : undefined,
      acuse: current?.acuse,
      primerEnvioEn: current?.primerEnvioEn,
    } satisfies StoredDraft);
    return frozen ? ("frozen" as const) : ("pending" as const);
  });
  if (result === "owner-mismatch") throw new DraftOwnerMismatchError();
  return result;
}

export async function listOwnerDrafts(ownerAuthId: string): Promise<StoredDraft[]> {
  const all = await draftStore.list();
  return all.filter((d) => d.ownerAuthId === ownerAuthId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function latestEditableDraft(mode: DraftMode, ownerAuthId: string): Promise<StoredDraft | undefined> {
  const drafts = await listOwnerDrafts(ownerAuthId);
  return drafts.filter((d) => d.mode === mode && (d.status === "BORRADOR" || d.status === "REQUIERE_CORRECCION")).at(-1);
}

/** Reabre una captura rechazada como borrador editable (misma captura_id NO: el servidor pudo guardarla; se usa una nueva). */
export async function discardDraft(captura_id: string, ownerAuthId: string): Promise<void> {
  const current = await draftStore.get(captura_id);
  if (!current || current.ownerAuthId !== ownerAuthId) return;
  if (current.status === "PENDIENTE" || current.status === "SINCRONIZANDO" || current.status === "INCIERTA") return;
  await draftStore.remove(captura_id);
}

/** Borrado explícito de todo lo local de un usuario. */
export async function purgeOwnerData(ownerAuthId: string): Promise<number> {
  const drafts = await listOwnerDrafts(ownerAuthId);
  for (const d of drafts) await draftStore.remove(d.captura_id);
  return drafts.length;
}

/**
 * Retira acuses técnicos ya entregados (sin PII). `conservar` permite dejar
 * los que todavía hacen falta (p. ej. una captura cuya foto de evidencia
 * sigue en curso).
 */
export async function purgeStoredReceipts(ownerAuthId: string, conservar?: (capturaId: string) => Promise<boolean>): Promise<number> {
  const drafts = await listOwnerDrafts(ownerAuthId);
  let n = 0;
  for (const d of drafts.filter((d) => d.status === "GUARDADA")) {
    if (conservar && (await conservar(d.captura_id))) continue;
    await draftStore.remove(d.captura_id);
    n += 1;
  }
  return n;
}
