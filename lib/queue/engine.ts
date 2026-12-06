import { nextBackoffMs } from "@/lib/queue/backoff";
import { ErrorApi } from "@/lib/api/errores";
import type { ConsultaOutcome, EnvioOutcome, QueuePorts, StoredDraft } from "@/lib/queue/types";

/** Cuánto se conserva el acuse técnico (sin PII) antes de borrarlo del teléfono. */
export const RECEIPT_RETENTION_MS = 15 * 60_000;

export type ProcessResult =
  | { outcome: "STORED" }
  | { outcome: "RETRY"; errorCode: string; delayMs: number }
  | { outcome: "UNCERTAIN"; errorCode: string; delayMs: number }
  | { outcome: "CORRECTION"; errorCode: string }
  | { outcome: "AUTH_REQUIRED" }
  | { outcome: "SKIPPED"; reason: string };

/**
 * Motor de cola heredado del donador (serialización, backoff, aislamiento por
 * usuario, borrado de PII sólo tras acuse) con dos cambios de contrato:
 *
 *  1. El transporte ya no es HTTP: es el puerto `envio`, que habla con la RPC
 *     del módulo del borrador (Promoción o Defensa) y clasifica el resultado.
 *  2. Estado INCIERTA. Cuando un envío termina sin acuse (red, timeout,
 *     respuesta inválida), el borrador NO se reenvía: en el siguiente barrido
 *     se CONSULTA el acuse con el mismo `captura_id`. Si existe → GUARDADA.
 *     Si el servidor dice que no existe → PENDIENTE y entonces sí se reenvía.
 *     Si la consulta falla → sigue INCIERTA con backoff.
 */
export class QueueEngine {
  private chain: Promise<unknown> = Promise.resolve();
  private readonly ports: QueuePorts;

  constructor(ports: QueuePorts) {
    this.ports = ports;
  }

  private now() {
    return this.ports.now?.() ?? Date.now();
  }
  private random() {
    return this.ports.random?.() ?? Math.random();
  }
  private online() {
    return this.ports.isOnline?.() ?? true;
  }

  private async save(draft: StoredDraft, patch: Partial<StoredDraft>) {
    await this.ports.store.put({ ...draft, ...patch, updatedAt: new Date(this.now()).toISOString() });
  }

  private async retry(draft: StoredDraft, errorCode: string): Promise<ProcessResult> {
    const attempts = draft.attempts + 1;
    const delayMs = nextBackoffMs(attempts, null, () => this.random());
    await this.save(draft, { status: "PENDIENTE", attempts, nextAttemptAt: this.now() + delayMs, lastErrorCode: errorCode });
    this.ports.emit({ type: "capture:pending", capturaId: draft.captura_id, errorCode });
    return { outcome: "RETRY", errorCode, delayMs };
  }

  private async uncertain(draft: StoredDraft, errorCode: string): Promise<ProcessResult> {
    const attempts = draft.attempts + 1;
    const delayMs = nextBackoffMs(attempts, null, () => this.random());
    await this.save(draft, { status: "INCIERTA", attempts, nextAttemptAt: this.now() + delayMs, lastErrorCode: errorCode });
    this.ports.emit({ type: "capture:uncertain", capturaId: draft.captura_id, errorCode });
    return { outcome: "UNCERTAIN", errorCode, delayMs };
  }

  private async correction(draft: StoredDraft, errorCode: string): Promise<ProcessResult> {
    await this.save(draft, { status: "REQUIERE_CORRECCION", lastErrorCode: errorCode, nextAttemptAt: 0 });
    this.ports.emit({ type: "capture:correction", capturaId: draft.captura_id, errorCode });
    return { outcome: "CORRECTION", errorCode };
  }

  private async authRequired(draft: StoredDraft): Promise<ProcessResult> {
    this.ports.emit({ type: "auth:required" });
    await this.save(draft, { status: draft.status === "INCIERTA" ? "INCIERTA" : "PENDIENTE", lastErrorCode: "AUTH_REQUIRED", nextAttemptAt: 0 });
    return { outcome: "AUTH_REQUIRED" };
  }

  /** Éxito: se retira toda la PII local y queda sólo un acuse técnico. */
  private async confirm(draft: StoredDraft, acuse: StoredDraft["acuse"]): Promise<ProcessResult> {
    const ahora = new Date(this.now()).toISOString();
    await this.ports.store.put({
      captura_id: draft.captura_id,
      ownerAuthId: draft.ownerAuthId,
      modulo: draft.modulo,
      mode: draft.mode,
      status: "GUARDADA",
      formData: null,
      requestPayload: undefined,
      createdAt: draft.createdAt,
      updatedAt: ahora,
      attempts: draft.attempts,
      nextAttemptAt: 0,
      lastErrorCode: undefined,
      storedAt: ahora,
      acuse,
      contexto: draft.contexto,
      primerEnvioEn: draft.primerEnvioEn,
    });
    this.ports.emit({ type: "capture:stored", capturaId: draft.captura_id });
    return { outcome: "STORED" };
  }

  private async sendWithRefresh(draft: StoredDraft): Promise<EnvioOutcome | "AUTH_FAILED"> {
    let r = await this.ports.envio.enviar(draft.requestPayload!);
    if (r.kind !== "AUTH") return r;
    const s = await this.ports.session.refresh();
    if (!s || s.userId !== draft.ownerAuthId) return "AUTH_FAILED";
    r = await this.ports.envio.enviar(draft.requestPayload!);
    return r.kind === "AUTH" ? "AUTH_FAILED" : r;
  }

  private async consultWithRefresh(draft: StoredDraft): Promise<ConsultaOutcome | "AUTH_FAILED"> {
    const meta = { primerEnvioEn: draft.primerEnvioEn ?? draft.createdAt, ahora: this.now() };
    let r = await this.ports.envio.consultar(draft.requestPayload!, meta);
    if (r.kind !== "AUTH") return r;
    const s = await this.ports.session.refresh();
    if (!s || s.userId !== draft.ownerAuthId) return "AUTH_FAILED";
    r = await this.ports.envio.consultar(draft.requestPayload!, meta);
    return r.kind === "AUTH" ? "AUTH_FAILED" : r;
  }

  /**
   * La consulta no puede probar la ausencia (fuera de la ventana de acuses).
   * Se deja INCIERTA, sin reintentos automáticos, para que la coordinación
   * la resuelva con otra vía; nunca se reenvía ni se regenera el id.
   */
  private async indeterminate(draft: StoredDraft, motivo: string): Promise<ProcessResult> {
    await this.save(draft, { status: "INCIERTA", lastErrorCode: `ACUSE_INDETERMINADO:${motivo}`, nextAttemptAt: Number.MAX_SAFE_INTEGER });
    this.ports.emit({ type: "capture:uncertain", capturaId: draft.captura_id, errorCode: "ACUSE_INDETERMINADO" });
    return { outcome: "UNCERTAIN", errorCode: "ACUSE_INDETERMINADO", delayMs: Number.MAX_SAFE_INTEGER };
  }

  async processDraft(input: StoredDraft): Promise<ProcessResult> {
    const draft = input;
    if (draft.status === "GUARDADA") return { outcome: "SKIPPED", reason: "ALREADY_STORED" };
    if (!draft.requestPayload) return this.correction(draft, "MISSING_REQUEST_PAYLOAD");

    const session = await this.ports.session.current();
    if (!session) return this.retry(draft, "NO_SESSION");
    if (session.userId !== draft.ownerAuthId) return { outcome: "SKIPPED", reason: "OTHER_OWNER" };

    // ---- INCIERTA: consultar antes de reenviar -------------------------
    if (draft.status === "INCIERTA") {
      let consulta: ConsultaOutcome | "AUTH_FAILED";
      try {
        consulta = await this.consultWithRefresh(draft);
      } catch {
        consulta = { kind: "FALLO", error: new ErrorApi("acuse", "DESCONOCIDO") };
      }
      if (consulta === "AUTH_FAILED") return this.authRequired(draft);
      if (consulta.kind === "ENCONTRADA") return this.confirm(draft, consulta.acuse);
      if (consulta.kind === "INDETERMINADA") return this.indeterminate(draft, consulta.motivo);
      if (consulta.kind === "NO_EXISTE") {
        // El servidor afirma que no la tiene: ahora sí se puede reenviar con el mismo id.
        await this.save(draft, { status: "PENDIENTE", nextAttemptAt: 0, lastErrorCode: "NO_RECIBIDA" });
        return { outcome: "RETRY", errorCode: "NO_RECIBIDA", delayMs: 0 };
      }
      return this.uncertain(draft, `CONSULTA_${consulta.error.codigo}`);
    }

    // ---- PENDIENTE: enviar ---------------------------------------------
    const primerEnvioEn = draft.primerEnvioEn ?? new Date(this.now()).toISOString();
    await this.save(draft, { status: "SINCRONIZANDO", primerEnvioEn });
    const enviando: StoredDraft = { ...draft, status: "SINCRONIZANDO", primerEnvioEn };

    let r: EnvioOutcome | "AUTH_FAILED";
    try {
      r = await this.sendWithRefresh(enviando);
    } catch {
      // Un fallo inesperado dentro del transporte se trata como incierto: no sabemos si salió.
      return this.uncertain(enviando, "INTERNO");
    }
    if (r === "AUTH_FAILED") return this.authRequired(enviando);

    switch (r.kind) {
      case "CONFIRMADO":
        return this.confirm(enviando, r.acuse);
      case "INCIERTO":
        return this.uncertain(enviando, r.error.codigo);
      case "RECHAZADO":
        return this.correction(enviando, r.error.codigo + (r.error.detalle ? `:${r.error.detalle}` : ""));
      case "AUTH":
        return this.authRequired(enviando);
    }
  }

  /** Barrido secuencial: una captura a la vez, en orden de creación. */
  async runOnce(): Promise<void> {
    if (!this.online()) return;
    const session = await this.ports.session.current();
    if (!session) return;

    const now = this.now();
    const drafts = (await this.ports.store.list())
      .filter((draft) => draft.ownerAuthId === session.userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    for (const draft of drafts) {
      if (draft.status === "GUARDADA") {
        if (draft.storedAt && now - Date.parse(draft.storedAt) > RECEIPT_RETENTION_MS) {
          let retener = false;
          try {
            retener = (await this.ports.retenerAcuse?.(draft.captura_id)) ?? false;
          } catch {
            retener = true; // ante la duda, no se borra
          }
          if (!retener) await this.ports.store.remove(draft.captura_id);
        }
        continue;
      }
      if (draft.status === "BORRADOR" || draft.status === "REQUIERE_CORRECCION") continue;
      if (draft.nextAttemptAt > now) continue;
      // SINCRONIZANDO al arrancar = la pestaña murió a mitad del envío: incierta.
      const efectivo: StoredDraft = draft.status === "SINCRONIZANDO" ? { ...draft, status: "INCIERTA" } : draft;

      let result: ProcessResult;
      try {
        result = await this.processDraft(efectivo);
      } catch {
        await this.ports.store.put({ ...draft, status: "INCIERTA", lastErrorCode: "INTERNO", nextAttemptAt: 0 });
        break;
      }
      if (result.outcome === "RETRY" && result.errorCode === "NO_RECIBIDA") {
        // Se acaba de comprobar que no existe: reenviar en este mismo barrido.
        const fresco = await this.ports.store.get(draft.captura_id);
        if (fresco && fresco.status === "PENDIENTE") {
          try {
            result = await this.processDraft(fresco);
          } catch {
            await this.ports.store.put({ ...fresco, status: "INCIERTA", lastErrorCode: "INTERNO", nextAttemptAt: 0 });
            break;
          }
        }
      }
      if (result.outcome === "RETRY" || result.outcome === "UNCERTAIN" || result.outcome === "AUTH_REQUIRED") break;
    }
  }

  /** Serializa las pasadas: veinte toques en Guardar producen una sola secuencia. */
  sync(): Promise<void> {
    const next = this.chain.then(
      () => this.runOnce(),
      () => this.runOnce(),
    );
    this.chain = next.catch(() => undefined);
    return this.chain as Promise<void>;
  }
}
