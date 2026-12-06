import { test } from "node:test";
import assert from "node:assert/strict";
import { MotorFotos, type FotoEvent, type PuertoStorageFotos, type ResultadoSubida, FOTO_RETENCION_FINAL_MS } from "@/lib/fotos/motor";
import type { FotoEvidencia, FotoStore } from "@/lib/fotos/tipos";
import type { DraftStore, Session, StoredDraft } from "@/lib/queue/types";
import type { PuertoRpc, ResultadoCrudo } from "@/lib/api/transporte";

/* ================================================================
 * Motor de fotografías con puertos simulados (ninguna red, ningún Supabase).
 * Cuerpos con la forma literal del SQL instalado.
 * ================================================================ */

const ID_C = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const ID_F = "9c858901-8a57-4791-81fe-4c455b099bc9";
const USUARIO_A = "11111111-1111-4111-8111-111111111111";
const USUARIO_B = "22222222-2222-4222-8222-222222222222";
const RUTA = `${USUARIO_A}/${ID_C}/${ID_F}.jpg`;
const BUCKET = "bc-capturas-privadas";

function memFotos(inicial: FotoEvidencia[] = []): FotoStore & { mapa: Map<string, FotoEvidencia> } {
  const mapa = new Map(inicial.map((f) => [f.foto_id, f]));
  return {
    mapa,
    async list() {
      return [...mapa.values()];
    },
    async get(id) {
      return mapa.get(id);
    },
    async put(f) {
      mapa.set(f.foto_id, f);
    },
    async remove(id) {
      mapa.delete(id);
    },
  };
}
function memDrafts(drafts: StoredDraft[]): Pick<DraftStore, "get"> {
  return { async get(id) { return drafts.find((d) => d.captura_id === id); } };
}
const draftGuardado = (status: StoredDraft["status"] = "GUARDADA"): StoredDraft => ({ captura_id: ID_C, ownerAuthId: USUARIO_A, modulo: "PROMOCION", mode: "OCR", status, formData: null, createdAt: "2026-10-11T10:00:00.000Z", updatedAt: "2026-10-11T10:00:00.000Z", attempts: 0, nextAttemptAt: 0 });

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

type Guion = { solicitar?: ResultadoCrudo | (() => ResultadoCrudo | Promise<ResultadoCrudo>); confirmar?: ResultadoCrudo | (() => ResultadoCrudo | Promise<ResultadoCrudo>); sesion?: boolean };
function rpc(g: Guion): PuertoRpc & { llamadas: string[] } {
  const llamadas: string[] = [];
  return {
    llamadas,
    async haySesion() {
      return g.sesion ?? true;
    },
    async llamar(_e, nombre) {
      llamadas.push(nombre);
      const r = nombre === "captura_foto_solicitar" ? g.solicitar : g.confirmar;
      if (!r) throw new Error(`MOCK sin respuesta para ${nombre}`);
      return typeof r === "function" ? r() : r;
    },
  };
}
const AUTORIZADA_OK: ResultadoCrudo = { data: { ok: true, recuperada: false, foto_id: ID_F, bucket: BUCKET, object_path: RUTA, estado: "AUTORIZADA", version: 1, max_bytes: 3145728, upsert: false }, error: null };
const CONFIRMADA_OK: ResultadoCrudo = { data: { ok: true, recuperada: false, foto_id: ID_F, estado: "CONFIRMADA", bytes_verificados: 3, mime_verificado: "image/jpeg", verificacion_contenido: "PENDIENTE", hora_servidor: "x" }, error: null };
const PENDIENTE: ResultadoCrudo = { data: { ok: false, codigo: "FOTO_PENDIENTE", foto_id: ID_F, estado: "AUTORIZADA", hora_servidor: "x" }, error: null };
const RED: ResultadoCrudo = { data: null, error: { message: "Failed to fetch" } };

function storage(resultados: ResultadoSubida[] | ((n: number) => ResultadoSubida)): PuertoStorageFotos & { subidas: { bucket: string; object_path: string; bytes: number }[] } {
  const subidas: { bucket: string; object_path: string; bytes: number }[] = [];
  return {
    subidas,
    async subir({ bucket, object_path, blob }) {
      subidas.push({ bucket, object_path, bytes: blob.size });
      return typeof resultados === "function" ? resultados(subidas.length) : (resultados[subidas.length - 1] ?? resultados.at(-1)!);
    },
  };
}
const sesion = (u: string | null): { current(): Promise<Session | null>; refresh(): Promise<Session | null> } => ({ async current() { return u ? { userId: u } : null; }, async refresh() { return u ? { userId: u } : null; } });

function motor(p: { fotos: FotoStore; drafts?: Pick<DraftStore, "get">; rpc: PuertoRpc; storage: PuertoStorageFotos; usuario?: string | null; now?: () => number; online?: boolean }) {
  const eventos: FotoEvent[] = [];
  const m = new MotorFotos({
    fotos: p.fotos,
    drafts: p.drafts ?? memDrafts([draftGuardado()]),
    session: sesion(p.usuario === undefined ? USUARIO_A : p.usuario),
    rpc: p.rpc,
    storage: p.storage,
    emit: (e) => eventos.push(e),
    now: p.now,
    random: () => 0.5,
    isOnline: () => p.online ?? true,
  });
  return { m, eventos };
}

test("E-motor: camino completo LOCAL → solicitar → subir a la ruta DEL SERVIDOR → confirmar → CONFIRMADA; bytes borrados; verificación PENDIENTE (nunca 'verificada' sin decirlo el servidor)", async () => {
  const fotos = memFotos([foto()]);
  const st = storage([{ kind: "OK" }]);
  const r = rpc({ solicitar: AUTORIZADA_OK, confirmar: CONFIRMADA_OK });
  const { m, eventos } = motor({ fotos, rpc: r, storage: st });
  await m.runOnce();
  const f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "CONFIRMADA");
  assert.equal(f.blob, undefined, "los bytes se borran al confirmar");
  assert.equal(f.verificacion, "PENDIENTE");
  assert.equal(f.bucket, BUCKET);
  assert.equal(f.object_path, RUTA, "ruta tal cual la dio el servidor");
  assert.deepEqual(st.subidas, [{ bucket: BUCKET, object_path: RUTA, bytes: 3 }]);
  assert.deepEqual(r.llamadas, ["captura_foto_solicitar", "captura_foto_confirmar"]);
  assert.deepEqual(eventos.map((e) => (e.type === "foto:cambio" ? e.estado : e.type)), ["AUTORIZADA", "SUBIDA", "CONFIRMADA"]);
});

test("E-motor: la captura sin acuse NO pide ruta (se espera sin gastar red); con acuse sí", async () => {
  const fotos = memFotos([foto()]);
  const r = rpc({ solicitar: AUTORIZADA_OK, confirmar: CONFIRMADA_OK });
  const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), drafts: memDrafts([draftGuardado("INCIERTA")]) });
  await m.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "LOCAL");
  assert.deepEqual(r.llamadas, []);
  const { m: m2 } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), drafts: memDrafts([draftGuardado("GUARDADA")]) });
  await m2.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "CONFIRMADA");
});

test("E-motor: permiso denegado (NO_AUTORIZADO) → REQUIERE_ATENCION, sin reintentos automáticos y con los bytes conservados", async () => {
  const fotos = memFotos([foto()]);
  const r = rpc({ solicitar: { data: { ok: false, codigo: "NO_AUTORIZADO" }, error: null } });
  const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]) });
  await m.runOnce();
  await m.runOnce();
  const f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "REQUIERE_ATENCION");
  assert.equal(f.lastErrorCode, "NO_AUTORIZADO");
  assert.ok(f.blob, "los bytes siguen en el teléfono para reintentar cuando haya permiso");
  assert.equal(r.llamadas.length, 1, "no insiste solo");
});

test("E-motor: contrato inválido (bytes/mime) → REQUIERE_ATENCION con detalle; Storage 403 → REQUIERE_ATENCION; Storage 413 → REQUIERE_ATENCION", async () => {
  const f1 = memFotos([foto()]);
  const { m: m1 } = motor({ fotos: f1, rpc: rpc({ solicitar: { data: { ok: false, codigo: "CONTRATO_INVALIDO", detalle: "bytes" }, error: null } }), storage: storage([{ kind: "OK" }]) });
  await m1.runOnce();
  assert.equal(f1.mapa.get(ID_F)!.estado, "REQUIERE_ATENCION");
  assert.equal(f1.mapa.get(ID_F)!.detalle, "bytes");

  const f2 = memFotos([foto()]);
  const { m: m2 } = motor({ fotos: f2, rpc: rpc({ solicitar: AUTORIZADA_OK, confirmar: CONFIRMADA_OK }), storage: storage([{ kind: "DENEGADA", codigo: "403" }]) });
  await m2.runOnce();
  assert.equal(f2.mapa.get(ID_F)!.estado, "REQUIERE_ATENCION");
  assert.equal(f2.mapa.get(ID_F)!.lastErrorCode, "STORAGE_403");

  const f3 = memFotos([foto()]);
  const { m: m3 } = motor({ fotos: f3, rpc: rpc({ solicitar: AUTORIZADA_OK, confirmar: CONFIRMADA_OK }), storage: storage([{ kind: "DEMASIADO_GRANDE" }]) });
  await m3.runOnce();
  assert.equal(f3.mapa.get(ID_F)!.lastErrorCode, "STORAGE_413");
});

test("E-motor: pérdida de conexión al solicitar → sigue LOCAL con backoff y el MISMO foto_id; al volver la red continúa", async () => {
  const fotos = memFotos([foto()]);
  let n = 0;
  const r = rpc({ solicitar: () => (++n === 1 ? RED : AUTORIZADA_OK), confirmar: CONFIRMADA_OK });
  let ahora = 1_000_000;
  const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), now: () => ahora });
  await m.runOnce();
  let f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "LOCAL");
  assert.equal(f.attempts, 1);
  assert.equal(f.lastErrorCode, "RED");
  assert.ok(f.nextAttemptAt > ahora, "espera el backoff");
  await m.runOnce();
  assert.equal(r.llamadas.length, 1, "antes del backoff no vuelve a pedir");
  ahora = f.nextAttemptAt + 1;
  await m.runOnce();
  f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "CONFIRMADA");
  assert.equal(f.foto_id, ID_F);
  assert.deepEqual(r.llamadas, ["captura_foto_solicitar", "captura_foto_solicitar", "captura_foto_confirmar"]);
});

test("E-motor: timeout de subida → SUBIDA_INCIERTA; se pregunta al servidor: si dice PENDIENTE se vuelve a subir (misma ruta); si dice CONFIRMADA no se resube", async () => {
  // Caso 1: el objeto NO llegó.
  const fotos = memFotos([foto()]);
  let confirmaciones = 0;
  const r = rpc({ solicitar: AUTORIZADA_OK, confirmar: () => (++confirmaciones === 1 ? PENDIENTE : CONFIRMADA_OK) });
  const st = storage((n) => (n === 1 ? { kind: "INCIERTA", codigo: "TIEMPO_AGOTADO" } : { kind: "OK" }));
  let ahora = 1_000_000;
  const { m, eventos } = motor({ fotos, rpc: r, storage: st, now: () => ahora });
  await m.runOnce();
  let f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "AUTORIZADA", "el servidor dijo que no está: vuelve a la subida");
  assert.equal(f.lastErrorCode, "OBJETO_AUSENTE");
  assert.ok(eventos.some((e) => e.type === "foto:cambio" && e.estado === "SUBIDA_INCIERTA"), "la incertidumbre se registró y se mostró");
  ahora = f.nextAttemptAt + 1;
  await m.runOnce();
  f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "CONFIRMADA");
  assert.equal(st.subidas.length, 2);
  assert.ok(st.subidas.every((s) => s.object_path === RUTA), "misma ruta, mismo foto_id");

  // Caso 2: el objeto SÍ llegó aunque la respuesta se perdió: no se resube.
  const fotos2 = memFotos([foto()]);
  const st2 = storage([{ kind: "INCIERTA", codigo: "RED" }]);
  const { m: m2 } = motor({ fotos: fotos2, rpc: rpc({ solicitar: AUTORIZADA_OK, confirmar: CONFIRMADA_OK }), storage: st2 });
  await m2.runOnce();
  assert.equal(fotos2.mapa.get(ID_F)!.estado, "CONFIRMADA");
  assert.equal(st2.subidas.length, 1, "ni una subida de más");
});

test("E-motor: 409 (ya existe) en la subida cuenta como subida; confirmación incierta (red) → se vuelve a preguntar, nunca se resube", async () => {
  const fotos = memFotos([foto({ estado: "AUTORIZADA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
  let n = 0;
  const r = rpc({ confirmar: () => (++n === 1 ? RED : CONFIRMADA_OK) });
  const st = storage([{ kind: "YA_EXISTE" }]);
  let ahora = 1_000_000;
  const { m } = motor({ fotos, rpc: r, storage: st, now: () => ahora });
  await m.runOnce();
  let f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "SUBIDA");
  assert.equal(f.lastErrorCode, "CONFIRMACION_RED");
  ahora = f.nextAttemptAt + 1;
  await m.runOnce();
  f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "CONFIRMADA");
  assert.equal(st.subidas.length, 1);
});

test("E-motor: subida OK pero el servidor dice PENDIENTE tres veces → vuelve a subir (409 inofensivo); el rechazo del servidor es final y borra los bytes", async () => {
  const fotos = memFotos([foto({ estado: "AUTORIZADA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
  let n = 0;
  const r = rpc({ confirmar: () => (++n <= 3 ? PENDIENTE : CONFIRMADA_OK) });
  const st = storage([{ kind: "OK" }, { kind: "YA_EXISTE" }]);
  let ahora = 1_000_000;
  const { m } = motor({ fotos, rpc: r, storage: st, now: () => ahora });
  for (let i = 0; i < 4; i++) {
    await m.runOnce();
    ahora = Math.max(ahora, fotos.mapa.get(ID_F)!.nextAttemptAt) + 1;
  }
  assert.equal(fotos.mapa.get(ID_F)!.estado, "CONFIRMADA");
  assert.equal(st.subidas.length, 2, "una resubida tras tres PENDIENTE");

  const f2 = memFotos([foto({ estado: "SUBIDA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
  const { m: m2 } = motor({ fotos: f2, rpc: rpc({ confirmar: { data: { ok: false, codigo: "FOTO_RECHAZADA", detalle: "PROPIETARIO_DISTINTO" }, error: null } }), storage: storage([{ kind: "OK" }]) });
  await m2.runOnce();
  const g = f2.mapa.get(ID_F)!;
  assert.equal(g.estado, "RECHAZADA");
  assert.equal(g.detalle, "PROPIETARIO_DISTINTO");
  assert.equal(g.blob, undefined);
});

test("E-motor: otra foto ya confirmada o en curso para la misma captura → DUPLICADA (no se pide reemplazo automático)", async () => {
  const fotos = memFotos([foto()]);
  const { m } = motor({ fotos, rpc: rpc({ solicitar: { data: { ok: false, codigo: "FOTO_YA_CONFIRMADA", foto_id: "otra", version: 1 }, error: null } }), storage: storage([{ kind: "OK" }]) });
  await m.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "DUPLICADA");
  assert.equal(fotos.mapa.get(ID_F)!.blob, undefined);
});

test("E-motor: sesión cerrada → nada se envía y nada se borra; SIN_SESION en la RPC → auth:required y la foto espera", async () => {
  const fotos = memFotos([foto()]);
  const r = rpc({ solicitar: AUTORIZADA_OK });
  const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), usuario: null });
  await m.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "LOCAL");
  assert.ok(fotos.mapa.get(ID_F)!.blob);
  assert.deepEqual(r.llamadas, []);

  const r2 = rpc({ solicitar: AUTORIZADA_OK, sesion: false });
  const { m: m2, eventos } = motor({ fotos, rpc: r2, storage: storage([{ kind: "OK" }]) });
  await m2.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "LOCAL");
  assert.equal(fotos.mapa.get(ID_F)!.lastErrorCode, "AUTH_REQUIRED");
  assert.ok(eventos.some((e) => e.type === "auth:required"));
});

test("E-motor: cambio de usuario → las fotos de A no se tocan con la sesión de B (ni se envían ni se borran); 401 de Storage pide sesión", async () => {
  const fotos = memFotos([foto(), foto({ foto_id: "b".repeat(8) + "-0000-4000-8000-000000000000", ownerAuthId: USUARIO_B, captura_id: "c".repeat(8) + "-0000-4000-8000-000000000000" })]);
  const r = rpc({ solicitar: { data: { ok: false, codigo: "NO_AUTORIZADO" }, error: null } });
  const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), usuario: USUARIO_B, drafts: memDrafts([]) });
  await m.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "LOCAL", "la de A sigue intacta");
  assert.equal(r.llamadas.length, 1, "sólo se procesó la de B");

  const f3 = memFotos([foto({ estado: "AUTORIZADA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
  const { m: m3, eventos } = motor({ fotos: f3, rpc: rpc({ confirmar: CONFIRMADA_OK }), storage: storage([{ kind: "AUTH" }]) });
  await m3.runOnce();
  assert.equal(f3.mapa.get(ID_F)!.estado, "AUTORIZADA");
  assert.ok(eventos.some((e) => e.type === "auth:required"));
});

test("E-motor: sin conexión no hace nada; los registros finales se retiran tras la retención y los que tienen bytes nunca se retiran solos", async () => {
  const vieja = new Date(1_000_000).toISOString();
  const fotos = memFotos([foto({ estado: "CONFIRMADA", blob: undefined, updatedAt: vieja }), foto({ foto_id: "d".repeat(8) + "-0000-4000-8000-000000000000", estado: "LOCAL", updatedAt: vieja })]);
  const r = rpc({ solicitar: RED });
  const { m: off } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), online: false, now: () => 1_000_000 + FOTO_RETENCION_FINAL_MS + 1 });
  await off.runOnce();
  assert.equal(fotos.mapa.size, 2, "sin red no se toca nada");
  const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]), now: () => 1_000_000 + FOTO_RETENCION_FINAL_MS + 1 });
  await m.runOnce();
  assert.equal(fotos.mapa.has(ID_F), false, "registro final retirado tras 24 h");
  assert.equal(fotos.mapa.size, 1, "la LOCAL con bytes sigue (su captura está pendiente de red)");
});

/* ================================================================
 * CORRECCIÓN E · 2 — identidad y generación de sesión durante operaciones en vuelo
 * ================================================================ */

type Diferida<T> = { promesa: Promise<T>; resolver: (v: T) => void };
function diferida<T>(): Diferida<T> {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((r) => (resolver = r));
  return { promesa, resolver };
}
/** Sesión conmutable a mitad de una operación. */
function sesionConmutable(inicial: string | null) {
  let actual = inicial;
  return {
    set(u: string | null) {
      actual = u;
    },
    puerto: { async current() { return actual ? { userId: actual } : null; }, async refresh() { return actual ? { userId: actual } : null; } },
  };
}

test("E2-sesion: la cuenta cambia a B mientras la SOLICITUD de A está en vuelo → la autorización que llega no se guarda; la foto sigue LOCAL con su foto_id y bytes", async () => {
  const fotos = memFotos([foto()]);
  const d = diferida<ResultadoCrudo>();
  const r = rpc({ solicitar: () => d.promesa, confirmar: CONFIRMADA_OK });
  const st = storage([{ kind: "OK" }]);
  const ses = sesionConmutable(USUARIO_A);
  const m = new MotorFotos({ fotos, drafts: memDrafts([draftGuardado()]), session: ses.puerto, rpc: r, storage: st, emit: () => undefined, random: () => 0.5 });
  const corrida = m.runOnce();
  await new Promise((x) => setImmediate(x));
  ses.set(USUARIO_B); // cambio de cuenta sin SIGNED_OUT
  m.invalidar();
  d.resolver(AUTORIZADA_OK);
  await corrida;
  const f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "LOCAL", "la respuesta tardía de A no escribe");
  assert.equal(f.bucket, undefined);
  assert.ok(f.blob, "bytes conservados");
  assert.equal(f.foto_id, ID_F);
  assert.equal(st.subidas.length, 0, "no se sube nada con la sesión de B");
  assert.deepEqual(r.llamadas, ["captura_foto_solicitar"]);

  // Vuelve A: continúa desde donde estaba, mismo foto_id (la solicitud es idempotente).
  ses.set(USUARIO_A);
  const r2 = rpc({ solicitar: { ...AUTORIZADA_OK, data: { ...(AUTORIZADA_OK.data as object), recuperada: true } }, confirmar: CONFIRMADA_OK });
  const m2 = new MotorFotos({ fotos, drafts: memDrafts([draftGuardado()]), session: ses.puerto, rpc: r2, storage: st, emit: () => undefined, random: () => 0.5 });
  await m2.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "CONFIRMADA");
  assert.equal(st.subidas[0]!.object_path, RUTA);
});

test("E2-sesion: cierre de sesión durante la SUBIDA de A → aunque Storage responda OK no se registra; A recupera la foto AUTORIZADA, resube a la misma ruta (409) y confirma", async () => {
  const fotos = memFotos([foto({ estado: "AUTORIZADA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
  const d = diferida<ResultadoSubida>();
  const subidas: string[] = [];
  const st: PuertoStorageFotos = { async subir({ object_path }) { subidas.push(object_path); return subidas.length === 1 ? d.promesa : { kind: "YA_EXISTE" }; } };
  const r = rpc({ confirmar: CONFIRMADA_OK });
  const ses = sesionConmutable(USUARIO_A);
  const m = new MotorFotos({ fotos, drafts: memDrafts([draftGuardado()]), session: ses.puerto, rpc: r, storage: st, emit: () => undefined, random: () => 0.5 });
  const corrida = m.runOnce();
  await new Promise((x) => setImmediate(x));
  ses.set(null); // SIGNED_OUT
  m.invalidar();
  d.resolver({ kind: "OK" });
  await corrida;
  let f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "AUTORIZADA", "la subida completada tras salir no se da por hecha");
  assert.deepEqual(r.llamadas, [], "no se confirma sin sesión");
  assert.ok(f.blob);

  ses.set(USUARIO_A);
  const m2 = new MotorFotos({ fotos, drafts: memDrafts([draftGuardado()]), session: ses.puerto, rpc: r, storage: st, emit: () => undefined, random: () => 0.5 });
  await m2.runOnce();
  f = fotos.mapa.get(ID_F)!;
  assert.equal(f.estado, "CONFIRMADA");
  assert.deepEqual(subidas, [RUTA, RUTA], "misma ruta, misma foto");
  assert.equal(f.blob, undefined);
});

test("E2-sesion: cambio a B durante la CONFIRMACIÓN de A → la confirmación que llega no se aplica; con B el barrido no toca la foto de A; A la termina después", async () => {
  const fotos = memFotos([foto({ estado: "SUBIDA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
  const d = diferida<ResultadoCrudo>();
  let n = 0;
  const r = rpc({ confirmar: () => (++n === 1 ? d.promesa : { data: { ok: true, recuperada: true, foto_id: ID_F, estado: "CONFIRMADA", bytes_verificados: 3, rechazo_motivo: null }, error: null }) });
  const ses = sesionConmutable(USUARIO_A);
  const eventos: FotoEvent[] = [];
  const m = new MotorFotos({ fotos, drafts: memDrafts([draftGuardado()]), session: ses.puerto, rpc: r, storage: storage([{ kind: "OK" }]), emit: (e) => eventos.push(e), random: () => 0.5 });
  const corrida = m.runOnce();
  await new Promise((x) => setImmediate(x));
  ses.set(USUARIO_B);
  m.invalidar();
  d.resolver(CONFIRMADA_OK);
  await corrida;
  assert.equal(fotos.mapa.get(ID_F)!.estado, "SUBIDA", "sigue sin confirmar en el teléfono: la confirmación la verá A");
  assert.equal(eventos.length, 0);
  await m.runOnce(); // sesión de B: la foto es de A
  assert.equal(fotos.mapa.get(ID_F)!.estado, "SUBIDA");
  assert.equal(r.llamadas.length, 1, "B no confirma fotos de A");

  ses.set(USUARIO_A);
  await m.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "CONFIRMADA", "A recupera la confirmación (recuperada:true)");
  assert.equal(fotos.mapa.get(ID_F)!.verificacion, "DESCONOCIDA", "recuperada no trae verificacion_contenido: no se inventa");
});

test("E2-sesion: invalidar() sin cambio de usuario también corta (p. ej. SIGNED_OUT y re-entrada de la misma cuenta): la respuesta vieja no escribe y el nuevo barrido sí", async () => {
  const fotos = memFotos([foto()]);
  const d = diferida<ResultadoCrudo>();
  let n = 0;
  const r = rpc({ solicitar: () => (++n === 1 ? d.promesa : AUTORIZADA_OK), confirmar: CONFIRMADA_OK });
  const st = storage([{ kind: "OK" }]);
  const { m } = motor({ fotos, rpc: r, storage: st });
  const corrida = m.runOnce();
  await new Promise((x) => setImmediate(x));
  m.invalidar();
  d.resolver(AUTORIZADA_OK);
  await corrida;
  assert.equal(fotos.mapa.get(ID_F)!.estado, "LOCAL");
  await m.runOnce();
  assert.equal(fotos.mapa.get(ID_F)!.estado, "CONFIRMADA");
});

/* ================================================================
 * CORRECCIÓN E · 3 — CONFIRMADA ≠ REEMPLAZADA ≠ RECHAZADA
 * ================================================================ */

test("E3-estados: confirmar recuperada CONFIRMADA → CONFIRMADA; REEMPLAZADA → REEMPLAZADA (final, sin bytes, nunca 'confirmada'); RECHAZADA → RECHAZADA", async () => {
  const casos: { estado: string; esperado: string; extra?: Record<string, unknown>; ok?: boolean }[] = [
    { estado: "CONFIRMADA", esperado: "CONFIRMADA" },
    { estado: "REEMPLAZADA", esperado: "REEMPLAZADA" },
    { estado: "RECHAZADA", esperado: "RECHAZADA", ok: false, extra: { rechazo_motivo: "MIME_NO_PERMITIDO" } },
  ];
  for (const c of casos) {
    const fotos = memFotos([foto({ estado: "SUBIDA", bucket: BUCKET, object_path: RUTA, version: 1 })]);
    const r = rpc({ confirmar: { data: { ok: c.ok ?? true, recuperada: true, foto_id: ID_F, estado: c.estado, bytes_verificados: 3, rechazo_motivo: null, ...c.extra }, error: null } });
    const { m } = motor({ fotos, rpc: r, storage: storage([{ kind: "OK" }]) });
    await m.runOnce();
    const f = fotos.mapa.get(ID_F)!;
    assert.equal(f.estado, c.esperado, `estado ${c.estado}`);
    assert.equal(f.blob, undefined, "final: sin bytes");
    if (c.estado === "RECHAZADA") assert.equal(f.detalle, "MIME_NO_PERMITIDO");
  }
});

test("E3-estados: solicitar recuperada con REEMPLAZADA → REEMPLAZADA sin subir nada; con CONFIRMADA → CONFIRMADA sin subir; con RECHAZADA → RECHAZADA", async () => {
  for (const [estado, esperado] of [["REEMPLAZADA", "REEMPLAZADA"], ["CONFIRMADA", "CONFIRMADA"], ["RECHAZADA", "RECHAZADA"]] as const) {
    const fotos = memFotos([foto()]);
    const st = storage([{ kind: "OK" }]);
    const r = rpc({ solicitar: { data: { ok: true, recuperada: true, foto_id: ID_F, bucket: BUCKET, object_path: RUTA, estado, version: 2 }, error: null } });
    const { m } = motor({ fotos, rpc: r, storage: st });
    await m.runOnce();
    assert.equal(fotos.mapa.get(ID_F)!.estado, esperado);
    assert.equal(st.subidas.length, 0, "nada que subir");
    assert.deepEqual(r.llamadas, ["captura_foto_solicitar"]);
  }
});

/* ================================================================
 * ENTREGA F · F1 — identidad inmediatamente antes de cada solicitud; sin escrituras obsoletas tras errores
 * ================================================================ */

test("F1-identidad: si la sesión cambia entre leer el borrador y pedir la ruta, NO se llama a la RPC ni se escribe nada", async () => {
  const fotos = memFotos([foto()]);
  const ses = sesionConmutable(USUARIO_A);
  let lecturas = 0;
  const drafts: Pick<DraftStore, "get"> = {
    async get(id) {
      lecturas += 1;
      if (lecturas === 1) ses.set(USUARIO_B); // la cuenta cambia justo después de leer el borrador
      return draftGuardado().captura_id === id ? draftGuardado() : undefined;
    },
  };
  const r = rpc({ solicitar: AUTORIZADA_OK, confirmar: CONFIRMADA_OK });
  const m = new MotorFotos({ fotos, drafts, session: ses.puerto, rpc: r, storage: storage([{ kind: "OK" }]), emit: () => undefined, random: () => 0.5 });
  await m.runOnce();
  assert.deepEqual(r.llamadas, [], "ninguna solicitud con identidad distinta");
  assert.equal(fotos.mapa.get(ID_F)!.estado, "LOCAL");
  assert.equal(fotos.mapa.get(ID_F)!.updatedAt, "2026-10-11T10:00:00.000Z", "ni una escritura");
});

test("F1-identidad: un error de red que llega cuando la sesión ya es de otra cuenta no deja escritura local (ni attempts, ni lastErrorCode)", async () => {
  const fotos = memFotos([foto()]);
  const d = diferida<ResultadoCrudo>();
  const r = rpc({ solicitar: () => d.promesa });
  const ses = sesionConmutable(USUARIO_A);
  const m = new MotorFotos({ fotos, drafts: memDrafts([draftGuardado()]), session: ses.puerto, rpc: r, storage: storage([{ kind: "OK" }]), emit: () => undefined, random: () => 0.5 });
  const corrida = m.runOnce();
  await new Promise((x) => setImmediate(x));
  ses.set(USUARIO_B);
  m.invalidar();
  d.resolver(RED);
  await corrida;
  const f = fotos.mapa.get(ID_F)!;
  assert.equal(f.attempts, 0);
  assert.equal(f.lastErrorCode, undefined);
  assert.equal(f.updatedAt, "2026-10-11T10:00:00.000Z");
});
