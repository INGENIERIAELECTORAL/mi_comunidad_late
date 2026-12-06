import type { Modulo, TipoFoto } from "@/lib/api/tipos";

/**
 * FOTOGRAFÍA PRIVADA DE EVIDENCIA — modelo local.
 *
 * Es una cosa distinta de la imagen temporal del OCR: ésa vive en memoria y
 * muere con la pantalla; ésta sólo existe si la persona capturista marcó, con
 * la persona informada, que la fotografía debe conservarse como evidencia.
 *
 * Estados (cada uno significa UNA cosa y la UI los nombra tal cual):
 *
 *   LOCAL             bytes en IndexedDB de este teléfono; nada en el servidor.
 *                     Espera a que la captura tenga acuse (no se puede pedir ruta
 *                     para una captura que el servidor aún no tiene).
 *   AUTORIZADA        el servidor concedió bucket + ruta (captura_foto_solicitar).
 *                     Todavía no hay archivo en Storage.
 *   SUBIDA            Storage respondió que el objeto quedó escrito (o que ya
 *                     existía). Falta que el servidor lo confirme.
 *   SUBIDA_INCIERTA   la subida se cortó (red, tiempo): el objeto puede estar o
 *                     no. NO se vuelve a subir a ciegas: se pregunta al servidor
 *                     (captura_foto_confirmar) y él decide.
 *   CONFIRMADA        captura_foto_confirmar vio el objeto con propietario,
 *                     tamaño y MIME correctos. Los bytes locales se borran.
 *                     La verificación de contenido (JPEG/SHA-256) es de otro
 *                     proceso interno: se refleja en `verificacion`, nunca se
 *                     presume.
 *   RECHAZADA         el servidor rechazó el objeto (propietario, tamaño, MIME) o
 *                     la foto ya estaba rechazada. Final; bytes locales borrados.
 *   REEMPLAZADA       estuvo confirmada, pero una versión posterior la reemplazó
 *                     en el servidor: ya NO es la foto vigente de la captura.
 *                     Final; bytes locales borrados. Nunca se muestra como
 *                     "confirmada".
 *   DUPLICADA         la captura ya tiene otra foto confirmada del mismo tipo.
 *                     Esta no se sube (no se pide reemplazo automático). Final.
 *   REQUIERE_ATENCION el servidor negó la solicitud (sin permiso, contrato) o
 *                     Storage negó la escritura. No se reintenta solo.
 */
export type EstadoFoto = "LOCAL" | "AUTORIZADA" | "SUBIDA" | "SUBIDA_INCIERTA" | "CONFIRMADA" | "REEMPLAZADA" | "RECHAZADA" | "DUPLICADA" | "REQUIERE_ATENCION";

/**
 * Qué se sabe de la verificación de contenido que hace el sistema interno:
 *   DESCONOCIDA   ninguna RPC autorizada ha dicho nada (p. ej. Defensa, cuyo
 *                 acuse no expone contenido_estado).
 *   PENDIENTE     captura_foto_confirmar o el acuse dijeron 'PENDIENTE'.
 *   VERIFICADO    el acuse de Promoción (captura_estado → fotos[].contenido)
 *                 dijo 'VERIFICADO'. Es la ÚNICA fuente que autoriza a la UI a
 *                 decir "verificada".
 */
export type VerificacionFoto = "DESCONOCIDA" | "PENDIENTE" | "VERIFICADO";

export const ESTADOS_FINALES_FOTO: ReadonlySet<EstadoFoto> = new Set<EstadoFoto>(["CONFIRMADA", "REEMPLAZADA", "RECHAZADA", "DUPLICADA"]);

export type FotoEvidencia = {
  foto_id: string;
  captura_id: string;
  /** Aislamiento por usuario, igual que los borradores. */
  ownerAuthId: string;
  modulo: Modulo;
  tipo: TipoFoto;
  estado: EstadoFoto;
  mime: string;
  bytes: number;
  /** Hex de 64 caracteres calculado en el teléfono antes de pedir la ruta. */
  sha256: string;
  /** Bytes JPEG. Sólo mientras no haya confirmación o rechazo. Nunca en logs. */
  blob?: Blob | undefined;
  /** Concedidos por el servidor; jamás construidos aquí. */
  bucket?: string | undefined;
  object_path?: string | undefined;
  version?: number | undefined;
  verificacion: VerificacionFoto;
  /** Marca de consentimiento informado tal como lo registró la persona capturista (sin datos de la persona). */
  consentimiento: { informada: true; en: string };
  attempts: number;
  nextAttemptAt: number;
  lastErrorCode?: string | undefined;
  /** Último motivo legible del servidor (p. ej. TAMANO_FUERA_DE_LIMITE). Sin datos personales. */
  detalle?: string | undefined;
  createdAt: string;
  updatedAt: string;
  confirmadaEn?: string | undefined;
};

export type FotoStore = {
  list(): Promise<FotoEvidencia[]>;
  get(fotoId: string): Promise<FotoEvidencia | undefined>;
  put(foto: FotoEvidencia): Promise<void>;
  remove(fotoId: string): Promise<void>;
};

/** Resumen sin bytes ni rutas para pintar listas (lo que la UI necesita y nada más). */
export type FotoResumen = Omit<FotoEvidencia, "blob" | "bucket" | "object_path">;

export function resumirFoto(f: FotoEvidencia): FotoResumen {
  const { blob: _b, bucket: _k, object_path: _p, ...resto } = f;
  void _b;
  void _k;
  void _p;
  return resto;
}
