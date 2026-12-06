import { test } from "node:test";
import assert from "node:assert/strict";
import { QueueEngine, RECEIPT_RETENTION_MS } from "@/lib/queue/engine";
import { ErrorApi } from "@/lib/api/errores";
import type { ConsultaOutcome, DraftStore, EnvioOutcome, MetaConsulta, QueueEvent, RequestPayload, Session, StoredDraft } from "@/lib/queue/types";

const ID_A = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const ID_B = "9c858901-8a57-4791-81fe-4c455b099bc9";
const USUARIO_A = "11111111-1111-4111-8111-111111111111";
const USUARIO_B = "22222222-2222-4222-8222-222222222222";

function payload(capturaId: string): RequestPayload {
  return {
    modulo: "PROMOCION",
    solicitud: {
      contrato_version: "PROMOCION-1",
      captura_id: capturaId,
      modulo: "PROMOCION",
      vinculo: { id: USUARIO_A, version: 1 },
      territorio: { seccion_version_id: 1 },
      posicion: { plantilla_version: 1, rol: "PROMOVIDO", grupo: 1, ordinal: 1 },
      persona: { nombre_completo: "PERSONA FICTICIA", clave_elector: "X", domicilio_estado: "NO_PRESENTE", domicilio: null, origen: "MANUAL" },
    },
  };
}

function draft(overrides: Partial<StoredDraft> = {}): StoredDraft {
  const id = overrides.captura_id ?? ID_A;
  return {
    captura_id: id,
    ownerAuthId: USUARIO_A,
    modulo: "PROMOCION",
    mode: "MANUAL_BASICA",
    status: "PENDIENTE",
    formData: { nombre_completo: "PERSONA FICTICIA" },
    requestPayload: payload(id),
    createdAt: "2026-10-11T10:00:00.000Z",
    updatedAt: "2026-10-11T10:00:00.000Z",
    attempts: 0,
    nextAttemptAt: 0,
    ...overrides,
  };
}

function memoryStore(initial: StoredDraft[] = []): DraftStore & { data: Map<string, StoredDraft> } {
  const data = new Map(initial.map((d) => [d.captura_id, d]));
  return {
    data,
    async list() {
      return [...data.values()];
    },
    async get(id) {
      return data.get(id);
    },
    async put(d) {
      data.set(d.captura_id, d);
    },
    async remove(id) {
      data.delete(id);
    },
  };
}

const sesionA: Session = { userId: USUARIO_A };
const acuse = { modulo: "PROMOCION" as const, recepcion: "RECIBIDA", asignacion: "PROVISIONAL", recibidaEn: "2026-10-11T10:00:01Z" };
const red = new ErrorApi("public.promocion_recibir_captura", "RED", null, null, "escritura");

function engine(store: DraftStore, enviar: (p: RequestPayload) => Promise<EnvioOutcome>, consultar: (p: RequestPayload, meta?: MetaConsulta) => Promise<ConsultaOutcome>, extra: { refresh?: () => Promise<Session | null>; eventos?: QueueEvent[]; now?: () => number } = {}) {
  return new QueueEngine({
    store,
    session: { current: async () => sesionA, refresh: extra.refresh ?? (async () => sesionA) },
    envio: { enviar, consultar },
    emit: (e) => extra.eventos?.push(e),
    now: extra.now,
    random: () => 0,
  });
}

test("acuse confirmado → GUARDADA, se borra la PII y queda el resumen técnico", async () => {
  const store = memoryStore([draft()]);
  const eventos: QueueEvent[] = [];
  const e = engine(store, async () => ({ kind: "CONFIRMADO", acuse }), async () => ({ kind: "NO_EXISTE" }), { eventos });
  await e.sync();
  const d = store.data.get(ID_A)!;
  assert.equal(d.status, "GUARDADA");
  assert.equal(d.formData, null);
  assert.equal(d.requestPayload, undefined);
  assert.deepEqual(d.acuse, acuse);
  assert.deepEqual(eventos.map((x) => x.type), ["capture:stored"]);
});

test("envío incierto (red) → INCIERTA; NO se reenvía: el siguiente barrido CONSULTA el acuse", async () => {
  const store = memoryStore([draft()]);
  let envios = 0;
  let consultas = 0;
  let t = 1_000_000;
  const e = engine(
    store,
    async () => {
      envios += 1;
      return { kind: "INCIERTO", error: red };
    },
    async () => {
      consultas += 1;
      return { kind: "ENCONTRADA", acuse };
    },
    { now: () => t },
  );
  await e.sync();
  assert.equal(store.data.get(ID_A)!.status, "INCIERTA");
  assert.equal(envios, 1);
  assert.equal(consultas, 0);

  t += 10 * 60_000; // pasa el backoff
  await e.sync();
  assert.equal(envios, 1, "no hubo segundo envío");
  assert.equal(consultas, 1, "se consultó el acuse");
  assert.equal(store.data.get(ID_A)!.status, "GUARDADA", "el servidor sí la tenía");
});

test("incierta + el servidor dice que NO existe → se reenvía con el MISMO captura_id en ese barrido", async () => {
  const store = memoryStore([draft({ status: "INCIERTA", attempts: 1 })]);
  const ids: string[] = [];
  const e = engine(
    store,
    async (p) => {
      ids.push(p.solicitud.captura_id);
      return { kind: "CONFIRMADO", acuse };
    },
    async () => ({ kind: "NO_EXISTE" }),
  );
  await e.sync();
  assert.deepEqual(ids, [ID_A]);
  assert.equal(store.data.get(ID_A)!.status, "GUARDADA");
});

test("incierta + la consulta falla → sigue INCIERTA con backoff; nunca reenvía", async () => {
  const store = memoryStore([draft({ status: "INCIERTA", attempts: 1 })]);
  let envios = 0;
  const e = engine(
    store,
    async () => {
      envios += 1;
      return { kind: "CONFIRMADO", acuse };
    },
    async () => ({ kind: "FALLO", error: new ErrorApi("public.captura_estado", "RED") }),
  );
  await e.sync();
  const d = store.data.get(ID_A)!;
  assert.equal(d.status, "INCIERTA");
  assert.equal(d.attempts, 2);
  assert.ok(d.nextAttemptAt > 0);
  assert.equal(envios, 0);
});

test("SINCRONIZANDO heredada (pestaña muerta a mitad del envío) se trata como incierta: consulta, no reenvío", async () => {
  const store = memoryStore([draft({ status: "SINCRONIZANDO" })]);
  let envios = 0;
  let consultas = 0;
  const e = engine(
    store,
    async () => {
      envios += 1;
      return { kind: "CONFIRMADO", acuse };
    },
    async () => {
      consultas += 1;
      return { kind: "ENCONTRADA", acuse };
    },
  );
  await e.sync();
  assert.equal(consultas, 1);
  assert.equal(envios, 0);
  assert.equal(store.data.get(ID_A)!.status, "GUARDADA");
});

test("rechazo de contrato → REQUIERE_CORRECCION con el campo; conflicto de idempotencia también, sin reintentos", async () => {
  const store = memoryStore([draft(), draft({ captura_id: ID_B, createdAt: "2026-10-11T10:00:01.000Z" })]);
  const eventos: QueueEvent[] = [];
  const e = engine(
    store,
    async (p) =>
      p.solicitud.captura_id === ID_A
        ? { kind: "RECHAZADO", error: new ErrorApi("public.promocion_recibir_captura", "CONTRATO_INVALIDO", "clave_elector", null, "escritura") }
        : { kind: "RECHAZADO", error: new ErrorApi("public.promocion_recibir_captura", "CONFLICTO_IDEMPOTENCIA", null, null, "escritura") },
    async () => ({ kind: "NO_EXISTE" }),
    { eventos },
  );
  await e.sync();
  assert.equal(store.data.get(ID_A)!.status, "REQUIERE_CORRECCION");
  assert.equal(store.data.get(ID_A)!.lastErrorCode, "CONTRATO_INVALIDO:clave_elector");
  assert.equal(store.data.get(ID_B)!.status, "REQUIERE_CORRECCION");
  assert.equal(eventos.filter((x) => x.type === "capture:correction").length, 2);
});

test("AUTH: se refresca una vez; si falla, queda PENDIENTE sin perder la cola y se avisa", async () => {
  const store = memoryStore([draft()]);
  const eventos: QueueEvent[] = [];
  let envios = 0;
  const e = engine(
    store,
    async () => {
      envios += 1;
      return { kind: "AUTH", error: new ErrorApi("x", "SIN_SESION", null, null, "escritura") };
    },
    async () => ({ kind: "NO_EXISTE" }),
    { eventos, refresh: async () => null },
  );
  await e.sync();
  assert.equal(envios, 1);
  assert.equal(store.data.get(ID_A)!.status, "PENDIENTE");
  assert.equal(store.data.get(ID_A)!.lastErrorCode, "AUTH_REQUIRED");
  assert.ok(eventos.some((x) => x.type === "auth:required"));
});

test("aislamiento: la cola de otro usuario no se envía desde esta sesión", async () => {
  const store = memoryStore([draft({ ownerAuthId: USUARIO_B })]);
  let envios = 0;
  const e = engine(
    store,
    async () => {
      envios += 1;
      return { kind: "CONFIRMADO", acuse };
    },
    async () => ({ kind: "NO_EXISTE" }),
  );
  await e.sync();
  assert.equal(envios, 0);
  assert.equal(store.data.get(ID_A)!.status, "PENDIENTE");
});

test("sync serializa: veinte llamadas concurrentes producen un solo envío por captura", async () => {
  const store = memoryStore([draft()]);
  let envios = 0;
  const e = engine(
    store,
    async () => {
      envios += 1;
      await new Promise((r) => setTimeout(r, 5));
      return { kind: "CONFIRMADO", acuse };
    },
    async () => ({ kind: "NO_EXISTE" }),
  );
  await Promise.all(Array.from({ length: 20 }, () => e.sync()));
  assert.equal(envios, 1);
});

test("los acuses se retiran del teléfono tras 15 minutos", async () => {
  let t = Date.parse("2026-10-11T10:00:00.000Z");
  const store = memoryStore([draft({ status: "GUARDADA", formData: null, requestPayload: undefined, storedAt: new Date(t).toISOString() })]);
  const e = engine(store, async () => ({ kind: "CONFIRMADO", acuse }), async () => ({ kind: "NO_EXISTE" }), { now: () => t });
  await e.sync();
  assert.ok(store.data.has(ID_A));
  t += RECEIPT_RETENTION_MS + 1;
  await e.sync();
  assert.ok(!store.data.has(ID_A));
});

test("sin conexión no se intenta nada y nada cambia", async () => {
  const store = memoryStore([draft()]);
  let envios = 0;
  const e = new QueueEngine({
    store,
    session: { current: async () => sesionA, refresh: async () => sesionA },
    envio: {
      enviar: async () => {
        envios += 1;
        return { kind: "CONFIRMADO", acuse };
      },
      consultar: async () => ({ kind: "NO_EXISTE" }),
    },
    emit: () => undefined,
    isOnline: () => false,
  });
  await e.sync();
  assert.equal(envios, 0);
  assert.equal(store.data.get(ID_A)!.status, "PENDIENTE");
});

test("B-2: consulta INDETERMINADA (fuera de ventana) → sigue INCIERTA, sin reenvío ni reintentos automáticos", async () => {
  const store = memoryStore([draft({ status: "INCIERTA", attempts: 1, primerEnvioEn: "2026-01-01T00:00:00.000Z" })]);
  let envios = 0;
  const metas: MetaConsulta[] = [];
  const eventos: QueueEvent[] = [];
  const e = engine(
    store,
    async () => {
      envios += 1;
      return { kind: "CONFIRMADO", acuse };
    },
    async (_p, meta) => {
      if (meta) metas.push(meta);
      return { kind: "INDETERMINADA", motivo: "FUERA_DE_VENTANA_30_DIAS" };
    },
    { eventos },
  );
  await e.sync();
  await e.sync();
  const d = store.data.get(ID_A)!;
  assert.equal(d.status, "INCIERTA");
  assert.equal(envios, 0);
  assert.equal(metas.length, 1, "tras INDETERMINADA no se vuelve a consultar automáticamente");
  assert.equal(metas[0]!.primerEnvioEn, "2026-01-01T00:00:00.000Z", "la consulta lleva la fecha del primer envío");
  assert.match(d.lastErrorCode ?? "", /ACUSE_INDETERMINADO/);
  assert.ok(eventos.some((x) => x.type === "capture:uncertain"));
});

test("B-2: el primer envío registra primerEnvioEn y se conserva en el acuse", async () => {
  const t = Date.parse("2026-10-11T12:00:00.000Z");
  const store = memoryStore([draft()]);
  const e = engine(store, async () => ({ kind: "CONFIRMADO", acuse }), async () => ({ kind: "NO_EXISTE" }), { now: () => t });
  await e.sync();
  assert.equal(store.data.get(ID_A)!.primerEnvioEn, "2026-10-11T12:00:00.000Z");
});
