import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { draftStore, purgeOwnerData, purgeStoredReceipts } from "@/lib/storage/idb";
import { capturaConFotoEnCurso, fotoStore, guardarFotoLocal, limpiarFotosHuerfanas, listOwnerFotos, purgeFotosFinales, purgeFotosOwner, removeFotosDeBorrador } from "@/lib/storage/fotos-idb";
import { espejoBorrarUsuario, espejoGuardar, espejoLeer, type AlmacenEspejo } from "@/lib/storage/espejo";
import { avisoReconocido, olvidarReconocimiento, reconocerAviso, VERSION_AVISO } from "@/lib/privacidad/reconocimiento";
import { QueueEngine, RECEIPT_RETENTION_MS } from "@/lib/queue/engine";
import type { FotoEvidencia } from "@/lib/fotos/tipos";
import type { StoredDraft } from "@/lib/queue/types";

/**
 * Protección de información local (Entrega E) sobre IndexedDB REAL
 * (fake-indexeddb) y almacenes clave-valor simulados.
 */
const USUARIO_A = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const USUARIO_B = "01890a5d-ac96-774b-bcce-b302099a8057";
const ID_C = "11111111-1111-4111-8111-111111111111";
const ID_C2 = "33333333-3333-4333-8333-333333333333";
const ID_F = "22222222-2222-4222-8222-222222222222";

function foto(o: Partial<FotoEvidencia> = {}): FotoEvidencia {
  return {
    foto_id: ID_F,
    captura_id: ID_C,
    ownerAuthId: USUARIO_A,
    modulo: "PROMOCION",
    tipo: "INE_FRENTE",
    estado: "LOCAL",
    mime: "image/jpeg",
    bytes: 3,
    sha256: "a".repeat(64),
    blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }),
    verificacion: "DESCONOCIDA",
    consentimiento: { informada: true, en: "2026-10-11T10:00:00.000Z" },
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: "2026-10-11T10:00:00.000Z",
    updatedAt: "2026-10-11T10:00:00.000Z",
    ...o,
  };
}
const draft = (o: Partial<StoredDraft> = {}): StoredDraft => ({ captura_id: ID_C, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status: "GUARDADA", formData: null, createdAt: "2026-10-11T10:00:00.000Z", updatedAt: "2026-10-11T10:00:00.000Z", attempts: 0, nextAttemptAt: 0, storedAt: "2026-10-11T10:00:00.000Z", ...o });

afterEach(async () => {
  for (const d of await draftStore.list()) await draftStore.remove(d.captura_id);
  for (const f of await fotoStore.list()) await fotoStore.remove(f.foto_id);
});

test("E-local: la foto se guarda con sus bytes (Blob) en IndexedDB y se recupera íntegra; otra cuenta no la ve", async () => {
  await guardarFotoLocal(foto());
  const [f] = await listOwnerFotos(USUARIO_A);
  assert.ok(f);
  assert.equal(f.estado, "LOCAL");
  assert.ok(f.blob instanceof Blob);
  assert.deepEqual(new Uint8Array(await f.blob!.arrayBuffer()), new Uint8Array([1, 2, 3]));
  assert.deepEqual(await listOwnerFotos(USUARIO_B), [], "aislamiento por cuenta");
  assert.equal(await capturaConFotoEnCurso(ID_C, USUARIO_A), true);
  assert.equal(await capturaConFotoEnCurso(ID_C, USUARIO_B), false);
});

test("E-local: una captura admite UNA foto por tipo; un segundo intento (doble toque) devuelve la existente y no duplica", async () => {
  const a = await guardarFotoLocal(foto());
  const b = await guardarFotoLocal(foto({ foto_id: "44444444-4444-4444-8444-444444444444" }));
  assert.equal(b.foto_id, a.foto_id);
  assert.equal((await fotoStore.list()).length, 1);
});

test("E-local: limpieza segura — una LOCAL sin captura en el teléfono se retira; una con captura pendiente se conserva; descartar un borrador descarta sus fotos locales", async () => {
  await guardarFotoLocal(foto());
  await guardarFotoLocal(foto({ foto_id: "55555555-5555-4555-8555-555555555555", captura_id: ID_C2 }));
  await draftStore.put(draft({ captura_id: ID_C2, status: "PENDIENTE" }));
  assert.equal(await limpiarFotosHuerfanas(USUARIO_A), 1, "sólo la huérfana");
  const restantes = await listOwnerFotos(USUARIO_A);
  assert.equal(restantes.length, 1);
  assert.equal(restantes[0]!.captura_id, ID_C2);
  await removeFotosDeBorrador(ID_C2, USUARIO_A);
  assert.deepEqual(await listOwnerFotos(USUARIO_A), []);
});

test("E-local: retirar lo que ya tiene acuse no toca acuses con foto en curso ni fotos con bytes; borrar todo exige la función explícita", async () => {
  await draftStore.put(draft({ captura_id: ID_C }));
  await draftStore.put(draft({ captura_id: ID_C2 }));
  await guardarFotoLocal(foto({ captura_id: ID_C, estado: "SUBIDA" }));
  await guardarFotoLocal(foto({ foto_id: "66666666-6666-4666-8666-666666666666", captura_id: ID_C2, estado: "CONFIRMADA", blob: undefined }));
  const retirados = await purgeStoredReceipts(USUARIO_A, (id) => capturaConFotoEnCurso(id, USUARIO_A));
  assert.equal(retirados, 1, "sólo el acuse cuya foto terminó");
  assert.ok(await draftStore.get(ID_C), "el acuse con foto en curso se conserva");
  assert.equal(await purgeFotosFinales(USUARIO_A), 1);
  assert.equal((await listOwnerFotos(USUARIO_A)).length, 1, "la foto con bytes sigue");
  // Borrar todo: explícito.
  assert.equal(await purgeOwnerData(USUARIO_A), 1);
  assert.equal(await purgeFotosOwner(USUARIO_A), 1);
  assert.deepEqual(await listOwnerFotos(USUARIO_A), []);
});

test("E-local: el motor de capturas conserva el acuse GUARDADA mientras `retenerAcuse` lo pida y lo retira después", async () => {
  const viejo = new Date(1_000_000).toISOString();
  await draftStore.put(draft({ captura_id: ID_C, storedAt: viejo, updatedAt: viejo }));
  let retener = true;
  const engine = new QueueEngine({
    store: draftStore,
    session: { current: async () => ({ userId: USUARIO_A }), refresh: async () => ({ userId: USUARIO_A }) },
    envio: { enviar: async () => { throw new Error("no debe enviar"); }, consultar: async () => { throw new Error("no debe consultar"); } },
    emit: () => undefined,
    now: () => 1_000_000 + RECEIPT_RETENTION_MS + 1,
    retenerAcuse: async () => retener,
  });
  await engine.runOnce();
  assert.ok(await draftStore.get(ID_C), "con foto en curso se conserva más de 15 min");
  retener = false;
  await engine.runOnce();
  assert.equal(await draftStore.get(ID_C), undefined);
});

function almacen(): AlmacenEspejo & { mapa: Map<string, string>; length: number; key(i: number): string | null } {
  const mapa = new Map<string, string>();
  return {
    mapa,
    get length() {
      return mapa.size;
    },
    key(i) {
      return [...mapa.keys()][i] ?? null;
    },
    getItem: (k) => mapa.get(k) ?? null,
    setItem: (k, v) => void mapa.set(k, v),
    removeItem: (k) => void mapa.delete(k),
  };
}

test("E-local: cambio de usuario / cierre de sesión retira SÓLO los espejos de ese usuario; los del otro siguen", () => {
  const st = almacen();
  const e = { captura_id: ID_C, formData: { nombre_completo: "X" }, contexto: null, en: 1 };
  espejoGuardar(USUARIO_A, "OCR", e, st);
  espejoGuardar(USUARIO_A, "MANUAL_BASICA", e, st);
  espejoGuardar(USUARIO_B, "OCR", e, st);
  st.setItem("ldp:contexto:" + USUARIO_A, "{}");
  assert.equal(espejoBorrarUsuario(USUARIO_A, st), 2);
  assert.equal(espejoLeer(USUARIO_A, "OCR", st), null);
  assert.ok(espejoLeer(USUARIO_B, "OCR", st), "el otro usuario conserva el suyo");
  assert.equal(st.getItem("ldp:contexto:" + USUARIO_A), "{}", "sólo espejos: el contexto no es PII de la persona capturada y lo gestiona otra capa");
  assert.equal(espejoBorrarUsuario(USUARIO_A, null), 0, "sin almacén no falla");
});

test("E-local: el reconocimiento del aviso es por usuario y por versión; cambiar la versión lo invalida; no guarda datos personales", () => {
  const st = almacen();
  assert.equal(avisoReconocido(USUARIO_A, st), false);
  assert.equal(reconocerAviso(USUARIO_A, st), true);
  assert.equal(avisoReconocido(USUARIO_A, st), true);
  assert.equal(avisoReconocido(USUARIO_B, st), false);
  const guardado = JSON.parse(st.getItem(`ldp:aviso:${USUARIO_A}`)!) as { version: string; en: string };
  assert.deepEqual(Object.keys(guardado).sort(), ["en", "version"]);
  assert.equal(guardado.version, VERSION_AVISO);
  st.setItem(`ldp:aviso:${USUARIO_A}`, JSON.stringify({ version: "otra", en: "x" }));
  assert.equal(avisoReconocido(USUARIO_A, st), false, "otra versión del aviso exige leerlo otra vez");
  olvidarReconocimiento(USUARIO_A, st);
  assert.equal(st.getItem(`ldp:aviso:${USUARIO_A}`), null);
  assert.equal(avisoReconocido(USUARIO_A, null), false);
});
