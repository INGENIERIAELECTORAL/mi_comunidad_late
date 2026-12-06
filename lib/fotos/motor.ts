import { nextBackoffMs } from "@/lib/queue/backoff";
import { ErrorApi } from "@/lib/api/errores";
import type { PuertoRpc } from "@/lib/api/transporte";
import { confirmarFoto, solicitarFoto } from "@/lib/api/fotos";
import type { DraftStore, SessionPort } from "@/lib/queue/types";
import { ESTADOS_FINALES_FOTO, type EstadoFoto, type FotoEvidencia, type FotoStore } from "@/lib/fotos/tipos";

/**
 * Resultado de escribir el objeto en Storage, ya clasificado por el puerto:
 *   OK            Storage respondió 200.
 *   YA_EXISTE     409: el objeto ya estaba (una subida anterior sí llegó). Vale como OK.
 *   INCIERTA      red/tiempo: no se sabe si quedó escrito. Decide `captura_foto_confirmar`.
 *   DENEGADA      403 (política de ruta/propietario) u otro rechazo definitivo de Storage.
 *   DEMASIADO_GRANDE 413 del bucket.
 *   AUTH          401: hay que renovar la sesión.
 */
export type ResultadoSubida = { kind: "OK" } | { kind: "YA_EXISTE" } | { kind: "INCIERTA"; codigo: string } | { kind: "DENEGADA"; codigo: string } | { kind: "DEMASIADO_GRANDE" } | { kind: "AUTH" };

export type PuertoStorageFotos = {
  /** Sube EXACTAMENTE a `bucket`/`object_path` concedidos por el servidor; sin upsert. */
  subir(input: { bucket: string; object_path: string; blob: Blob; mime: string }): Promise<ResultadoSubida>;
};

export type FotoEvent = { type: "foto:cambio"; fotoId: string; capturaId: string; estado: EstadoFoto } | { type: "auth:required" };

export type PuertosFotos = {
  fotos: FotoStore;
  drafts: Pick<DraftStore, "get">;
  session: SessionPort;
  rpc: PuertoRpc;
  storage: PuertoStorageFotos;
  emit: (e: FotoEvent) => void;
  now?: () => number;
  random?: () => number;
  isOnline?: () => boolean;
};

const SESION_CAMBIADA = { outcome: "SKIPPED", reason: "SESION_CAMBIADA" } as const;

export type ResultadoFoto =
  | { outcome: "CONFIRMADA" }
  | { outcome: "FINAL"; estado: EstadoFoto }
  | { outcome: "RETRY"; errorCode: string; delayMs: number }
  | { outcome: "ATENCION"; errorCode: string }
  | { outcome: "AUTH_REQUIRED" }
  | { outcome: "SKIPPED"; reason: string };

/** Cuánto se conserva localmente el registro (sin bytes) de una foto en estado final. */
export const FOTO_RETENCION_FINAL_MS = 24 * 60 * 60_000;
/** Tras tantos PENDIENTE seguidos con subida "OK", se vuelve a subir (409 = ya existe, inofensivo). */
const PENDIENTES_ANTES_DE_RESUBIR = 3;

/**
 * Motor de fotografías privadas. Mismos principios que la cola de capturas:
 * una foto a la vez, aislamiento por usuario, el mismo `foto_id` en cada
 * reintento, y jamás un "éxito" sin la respuesta del servidor que lo diga.
 *
 *   LOCAL ──solicitar──▶ AUTORIZADA ──subir──▶ SUBIDA ──confirmar──▶ CONFIRMADA
 *                                     └─corte─▶ SUBIDA_INCIERTA ──confirmar──┤
 *                                                   ▲        PENDIENTE ──────┘ (vuelve a AUTORIZADA)
 * Una captura sin acuse no pide ruta: `captura_foto_solicitar` exige que la
 * captura exista en el servidor y esté cubierta por un permiso CAPTURAR.
 */
export class MotorFotos {
  private chain: Promise<unknown> = Promise.resolve();
  private readonly p: PuertosFotos;
  /**
   * Generación de sesión. `invalidar()` la avanza al cerrar sesión o cambiar de
   * cuenta: toda operación en vuelo iniciada con una generación anterior deja
   * de escribir en cuanto despierta de su `await`. La foto se queda en el
   * estado que ya tenía persistido, con su `foto_id`, para la cuenta dueña.
   */
  private generacion = 0;

  constructor(p: PuertosFotos) {
    this.p = p;
  }

  /** Cierre de sesión / cambio de cuenta: nada iniciado antes puede seguir escribiendo. */
  invalidar() {
    this.generacion += 1;
  }

  /**
   * Doble control tras cada operación asíncrona: misma generación Y la sesión
   * vigente sigue siendo la dueña de la foto. Si falla, el resultado de red se
   * descarta sin tocar el almacén (ni estado, ni bytes, ni identificador).
   */
  private async sigueVigente(f: FotoEvidencia, gen: number): Promise<boolean> {
    if (gen !== this.generacion) return false;
    const s = await this.p.session.current();
    return s !== null && s.userId === f.ownerAuthId && gen === this.generacion;
  }

  private now() {
    return this.p.now?.() ?? Date.now();
  }
  private random() {
    return this.p.random?.() ?? Math.random();
  }

  private async save(f: FotoEvidencia, patch: Partial<FotoEvidencia>): Promise<FotoEvidencia> {
    const siguiente: FotoEvidencia = { ...f, ...patch, updatedAt: new Date(this.now()).toISOString() };
    await this.p.fotos.put(siguiente);
    if (patch.estado && patch.estado !== f.estado) this.p.emit({ type: "foto:cambio", fotoId: f.foto_id, capturaId: f.captura_id, estado: patch.estado });
    return siguiente;
  }

  private async retry(f: FotoEvidencia, errorCode: string, estado: EstadoFoto = f.estado): Promise<ResultadoFoto> {
    // Tras un error tampoco se escribe si la sesión ya no es la dueña (escritura local obsoleta).
    if (!(await this.sigueVigente(f, this.generacion))) return SESION_CAMBIADA;
    const attempts = f.attempts + 1;
    const delayMs = nextBackoffMs(attempts, null, () => this.random());
    await this.save(f, { estado, attempts, nextAttemptAt: this.now() + delayMs, lastErrorCode: errorCode });
    return { outcome: "RETRY", errorCode, delayMs };
  }

  private async atencion(f: FotoEvidencia, errorCode: string, detalle?: string | null): Promise<ResultadoFoto> {
    if (!(await this.sigueVigente(f, this.generacion))) return SESION_CAMBIADA;
    await this.save(f, { estado: "REQUIERE_ATENCION", lastErrorCode: errorCode, detalle: detalle ?? undefined, nextAttemptAt: Number.MAX_SAFE_INTEGER });
    return { outcome: "ATENCION", errorCode };
  }

  private async final(f: FotoEvidencia, estado: "RECHAZADA" | "DUPLICADA" | "REEMPLAZADA", errorCode: string, detalle?: string | null): Promise<ResultadoFoto> {
    // Final: los bytes ya no sirven y no se conservan.
    await this.save(f, { estado, blob: undefined, lastErrorCode: errorCode, detalle: detalle ?? undefined, nextAttemptAt: Number.MAX_SAFE_INTEGER });
    return { outcome: "FINAL", estado };
  }

  private async confirmada(f: FotoEvidencia, verificacion: FotoEvidencia["verificacion"]): Promise<ResultadoFoto> {
    const ahora = new Date(this.now()).toISOString();
    await this.save(f, { estado: "CONFIRMADA", blob: undefined, verificacion, confirmadaEn: ahora, lastErrorCode: undefined, detalle: undefined, nextAttemptAt: Number.MAX_SAFE_INTEGER });
    return { outcome: "CONFIRMADA" };
  }

  private async auth(f: FotoEvidencia): Promise<ResultadoFoto> {
    this.p.emit({ type: "auth:required" });
    await this.save(f, { lastErrorCode: "AUTH_REQUIRED", nextAttemptAt: 0 });
    return { outcome: "AUTH_REQUIRED" };
  }

  /** Error de una RPC → qué hacer. Las dos RPC son idempotentes por `foto_id`: reintentar nunca duplica. */
  private clasificar(e: unknown): "AUTH" | "ATENCION" | "RETRY" {
    if (!(e instanceof ErrorApi)) return "RETRY";
    switch (e.codigo) {
      case "SIN_SESION":
        return "AUTH";
      case "NO_AUTORIZADO":
      case "CONTRATO_INVALIDO":
      case "CONFLICTO_IDEMPOTENCIA":
      case "LIMITE":
      case "FOTO_RECHAZADA":
      case "ESQUEMA_NO_EXPUESTO":
      case "RPC_INEXISTENTE":
        return "ATENCION";
      default:
        return "RETRY";
    }
  }

  private codigoDe(e: unknown): string {
    return e instanceof ErrorApi ? e.codigo + (e.detalle ? `:${e.detalle}` : "") : "INTERNO";
  }

  // ---------------------------------------------------------------- pasos

  private async pasoSolicitar(f: FotoEvidencia, gen: number): Promise<{ siguiente: FotoEvidencia } | ResultadoFoto> {
    // La captura debe tener acuse. Si el borrador existe y aún no es GUARDADA, se espera sin gastar red.
    const draft = await this.p.drafts.get(f.captura_id);
    if (draft && draft.status !== "GUARDADA") return { outcome: "SKIPPED", reason: `CAPTURA_${draft.status}` };
    if (!f.blob) return this.atencion(f, "SIN_BYTES");
    // Identidad comprobada INMEDIATAMENTE antes de pedir (no sólo al despertar): la lectura del borrador fue asíncrona.
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    let r;
    try {
      r = await solicitarFoto(this.p.rpc, { p_captura_id: f.captura_id, p_foto_id: f.foto_id, p_tipo: f.tipo, p_mime: f.mime, p_bytes: f.bytes, p_sha256: f.sha256, p_reemplazar: false });
    } catch (e) {
      if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
      const c = this.clasificar(e);
      if (c === "AUTH") return this.auth(f);
      if (c === "ATENCION") return this.atencion(f, this.codigoDe(e), e instanceof ErrorApi ? e.detalle : null);
      return this.retry(f, this.codigoDe(e));
    }
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    switch (r.kind) {
      case "AUTORIZADA":
        return { siguiente: await this.save(f, { estado: "AUTORIZADA", bucket: r.bucket, object_path: r.object_path, version: r.version, lastErrorCode: undefined }) };
      case "YA_CONFIRMADA_MISMA":
        return this.confirmada(f, "DESCONOCIDA");
      case "REEMPLAZADA_MISMA":
        return this.final(f, "REEMPLAZADA", "REEMPLAZADA");
      case "RECHAZADA_MISMA":
        return this.final(f, "RECHAZADA", "FOTO_RECHAZADA");
      case "OTRA_EN_CURSO":
      case "OTRA_YA_CONFIRMADA":
        return this.final(f, "DUPLICADA", r.kind);
    }
  }

  private async pasoSubir(f: FotoEvidencia, gen: number): Promise<{ siguiente: FotoEvidencia } | ResultadoFoto> {
    if (!f.blob) return this.atencion(f, "SIN_BYTES");
    if (!f.bucket || !f.object_path) return this.atencion(f, "SIN_RUTA_DEL_SERVIDOR");
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    let r: ResultadoSubida;
    try {
      r = await this.p.storage.subir({ bucket: f.bucket, object_path: f.object_path, blob: f.blob, mime: f.mime });
    } catch {
      r = { kind: "INCIERTA", codigo: "INTERNO" };
    }
    // La subida pudo completarse en Storage, pero si la sesión ya es otra no se registra:
    // la cuenta dueña, al volver, resubirá a la misma ruta (409 = ya existe) y confirmará.
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    switch (r.kind) {
      case "OK":
      case "YA_EXISTE":
        return { siguiente: await this.save(f, { estado: "SUBIDA", lastErrorCode: undefined }) };
      case "INCIERTA":
        // No se reintenta la subida a ciegas: primero pregunta al servidor si el objeto está.
        return { siguiente: await this.save(f, { estado: "SUBIDA_INCIERTA", lastErrorCode: `SUBIDA_${r.codigo}` }) };
      case "DEMASIADO_GRANDE":
        return this.atencion(f, "STORAGE_413");
      case "DENEGADA":
        return this.atencion(f, `STORAGE_${r.codigo}`);
      case "AUTH":
        return this.auth(f);
    }
  }

  private async pasoConfirmar(f: FotoEvidencia, gen: number): Promise<ResultadoFoto> {
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    let r;
    try {
      r = await confirmarFoto(this.p.rpc, f.foto_id);
    } catch (e) {
      if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
      const c = this.clasificar(e);
      if (c === "AUTH") return this.auth(f);
      if (c === "ATENCION") return this.atencion(f, this.codigoDe(e), e instanceof ErrorApi ? e.detalle : null);
      // Confirmación incierta: el objeto puede estar confirmado o no. Se vuelve a preguntar; nunca se resube aquí.
      return this.retry(f, `CONFIRMACION_${this.codigoDe(e)}`);
    }
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    switch (r.kind) {
      case "CONFIRMADA":
        return this.confirmada(f, r.verificacion_contenido === "VERIFICADO" ? "VERIFICADO" : "PENDIENTE");
      case "YA_CONFIRMADA":
        return this.confirmada(f, "DESCONOCIDA");
      case "REEMPLAZADA":
        // Estuvo confirmada y otra versión la sustituyó: no es "confirmada" hoy.
        return this.final(f, "REEMPLAZADA", "REEMPLAZADA");
      case "RECHAZADA":
        return this.final(f, "RECHAZADA", "FOTO_RECHAZADA", r.motivo);
      case "PENDIENTE": {
        // El objeto no está en Storage.
        if (f.estado === "SUBIDA_INCIERTA") return this.retry(f, "OBJETO_AUSENTE", "AUTORIZADA"); // la subida no llegó: se vuelve a subir
        const seguidos = (f.lastErrorCode ?? "").startsWith("OBJETO_AUSENTE") ? f.attempts : 0;
        if (seguidos + 1 >= PENDIENTES_ANTES_DE_RESUBIR) return this.retry(f, "OBJETO_AUSENTE_RESUBIR", "AUTORIZADA");
        return this.retry(f, "OBJETO_AUSENTE");
      }
    }
  }

  async processFoto(input: FotoEvidencia): Promise<ResultadoFoto> {
    let f = input;
    if (ESTADOS_FINALES_FOTO.has(f.estado) || f.estado === "REQUIERE_ATENCION") return { outcome: "SKIPPED", reason: f.estado };
    const gen = this.generacion;
    const session = await this.p.session.current();
    if (!session) return { outcome: "SKIPPED", reason: "NO_SESSION" };
    if (session.userId !== f.ownerAuthId) return { outcome: "SKIPPED", reason: "OTHER_OWNER" };

    if (f.estado === "LOCAL") {
      const r = await this.pasoSolicitar(f, gen);
      if (!("siguiente" in r)) return r;
      f = r.siguiente;
    }
    if (f.estado === "AUTORIZADA") {
      if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
      const r = await this.pasoSubir(f, gen);
      if (!("siguiente" in r)) return r;
      f = r.siguiente;
    }
    // SUBIDA o SUBIDA_INCIERTA
    if (!(await this.sigueVigente(f, gen))) return SESION_CAMBIADA;
    return this.pasoConfirmar(f, gen);
  }

  /**
   * Un barrido: una foto a la vez, en orden de creación; se detiene al primer
   * reintento/auth. `forzar` (botón «Enviar pendientes ahora») ignora el
   * backoff de las fotos en curso; nunca toca las detenidas ni las finales.
   */
  async runOnce(forzar = false): Promise<void> {
    if (this.p.isOnline && !this.p.isOnline()) return;
    const session = await this.p.session.current();
    if (!session) return;
    const now = this.now();
    const todas = (await this.p.fotos.list()).filter((f) => f.ownerAuthId === session.userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const f of todas) {
      if (ESTADOS_FINALES_FOTO.has(f.estado)) {
        if (now - Date.parse(f.updatedAt) > FOTO_RETENCION_FINAL_MS) await this.p.fotos.remove(f.foto_id);
        continue;
      }
      if (f.estado === "REQUIERE_ATENCION") continue;
      if (!forzar && f.nextAttemptAt > now) continue;
      let r: ResultadoFoto;
      try {
        r = await this.processFoto(f);
      } catch {
        // Fallo interno: se anota sólo si la sesión sigue siendo la dueña (la foto nunca se degrada ni se borra).
        const s = await this.p.session.current();
        if (s && s.userId === f.ownerAuthId) await this.p.fotos.put({ ...f, lastErrorCode: "INTERNO", nextAttemptAt: now + 60_000, updatedAt: new Date(now).toISOString() });
        break;
      }
      if (r.outcome === "RETRY" || r.outcome === "AUTH_REQUIRED") break;
      if (r.outcome === "SKIPPED" && r.reason === "SESION_CAMBIADA") break; // la nueva sesión arranca su propio barrido
    }
  }

  sync(forzar = false): Promise<void> {
    const next = this.chain.then(
      () => this.runOnce(forzar),
      () => this.runOnce(forzar),
    );
    this.chain = next.catch(() => undefined);
    return this.chain as Promise<void>;
  }
}
