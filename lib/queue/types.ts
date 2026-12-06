import type { SolicitudDefensa, SolicitudPromocion, Modulo } from "@/lib/api/tipos";
import type { ErrorApi } from "@/lib/api/errores";
import type { ContextoCaptura } from "@/lib/captura/contexto";

/**
 * Estados de un borrador en el teléfono. Cada uno significa UNA cosa:
 *
 *   BORRADOR             se está editando; autoguardado local.
 *   PENDIENTE            guardado en este teléfono (IndexedDB confirmó); falta enviarlo.
 *   SINCRONIZANDO        viajando al servidor en este instante.
 *   INCIERTA             se envió y no llegó acuse (red, timeout, respuesta rara).
 *                        El servidor pudo recibirlo o no. NO se reenvía: primero
 *                        se consulta el acuse con el mismo captura_id.
 *   GUARDADA             el servidor confirmó con acuse verificado; la PII local se borró.
 *   REQUIERE_CORRECCION  el servidor rechazó el contenido; alguien debe corregirlo.
 */
export type DraftStatus = "BORRADOR" | "PENDIENTE" | "SINCRONIZANDO" | "INCIERTA" | "GUARDADA" | "REQUIERE_CORRECCION";
export type DraftMode = "OCR" | "MANUAL_COMPLETA" | "MANUAL_BASICA";

export type RequestPayload =
  | { modulo: "PROMOCION"; solicitud: SolicitudPromocion }
  | { modulo: "DEFENSA"; solicitud: SolicitudDefensa };

export type StoredDraft = {
  captura_id: string;
  /** Aislamiento por usuario: un teléfono compartido nunca mezcla capturas. */
  ownerAuthId: string;
  modulo: Modulo;
  mode: DraftMode;
  status: DraftStatus;
  /** Forma editable de la pantalla. Se elimina en cuanto la captura queda GUARDADA. */
  formData: unknown;
  /**
   * Dónde va la captura (módulo, versión territorial, sección, posición y
   * vínculo; o versión, rol/calidad, zona/casilla y vínculo). Se guarda con
   * el borrador desde el primer autoguardado y es lo que se usa al reanudar:
   * un borrador nunca se envía con el contexto de otra pantalla.
   */
  contexto?: ContextoCaptura | undefined;
  /** Contrato validado que se enviará. Inmutable desde PENDIENTE. Se elimina con formData. */
  requestPayload?: RequestPayload | undefined;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  nextAttemptAt: number;
  lastErrorCode?: string | undefined;
  /** Marca técnica sin PII para mostrar "recibida" y evitar reenvíos. */
  storedAt?: string | undefined;
  /** Resumen técnico del acuse (sin PII): estado de recepción/candidatura/asignación. */
  acuse?: AcuseResumen | undefined;
  /** Primer intento de envío (para la ventana de 30 días de Defensa). */
  primerEnvioEn?: string | undefined;
};

export type AcuseResumen = {
  modulo: Modulo;
  /** Promoción: estado_recepcion (RECIBIDA, RETENIDA_VINCULO…). Defensa: recepcion NUEVA/REPETIDA o "CONSULTADA". */
  recepcion: string;
  /** Promoción: candidatura.estado (PROVISIONAL/EXCEDENTE/RETENIDA). Defensa: estado_asignacion. */
  asignacion: string | null;
  recibidaEn: string | null;
};

export type DraftStore = {
  list(): Promise<StoredDraft[]>;
  get(id: string): Promise<StoredDraft | undefined>;
  put(draft: StoredDraft): Promise<void>;
  remove(id: string): Promise<void>;
};

export type Session = { userId: string };

export type SessionPort = {
  current(): Promise<Session | null>;
  refresh(): Promise<Session | null>;
};

/** Resultado de un envío, ya clasificado por el adaptador del módulo. */
export type EnvioOutcome =
  | { kind: "CONFIRMADO"; acuse: AcuseResumen }
  | { kind: "INCIERTO"; error: ErrorApi }
  | { kind: "RECHAZADO"; error: ErrorApi }
  | { kind: "AUTH"; error: ErrorApi };

/** Resultado de consultar el acuse de una captura concreta. */
/**
 * `INDETERMINADA`: la consulta respondió bien pero no puede probar la ausencia
 * (Defensa sólo devuelve acuses de los últimos 30 días: una lista vacía para
 * una captura más antigua no demuestra que el original nunca existió). No se
 * reenvía; lo resuelve la coordinación.
 */
export type ConsultaOutcome =
  | { kind: "ENCONTRADA"; acuse: AcuseResumen }
  | { kind: "NO_EXISTE" }
  | { kind: "INDETERMINADA"; motivo: string }
  | { kind: "FALLO"; error: ErrorApi }
  | { kind: "AUTH"; error: ErrorApi };

export type MetaConsulta = {
  /** Cuándo se envió por primera vez (createdAt del borrador si no se sabe). */
  primerEnvioEn: string;
  ahora?: number;
};

export type EnvioPort = {
  enviar(payload: RequestPayload): Promise<EnvioOutcome>;
  consultar(payload: RequestPayload, meta: MetaConsulta): Promise<ConsultaOutcome>;
};

export type QueueEvent =
  | { type: "capture:stored"; capturaId: string }
  | { type: "capture:pending"; capturaId: string; errorCode: string }
  | { type: "capture:uncertain"; capturaId: string; errorCode: string }
  | { type: "capture:correction"; capturaId: string; errorCode: string }
  | { type: "auth:required" };

export type QueuePorts = {
  store: DraftStore;
  session: SessionPort;
  envio: EnvioPort;
  emit: (event: QueueEvent) => void;
  now?: () => number;
  random?: () => number;
  isOnline?: () => boolean;
  /**
   * Entrega E: un acuse GUARDADA no se retira del teléfono mientras su
   * fotografía de evidencia siga en curso (la foto necesita saber que la
   * captura ya tiene acuse y la pantalla muestra ambos estados juntos).
   */
  retenerAcuse?: (capturaId: string) => Promise<boolean>;
};
