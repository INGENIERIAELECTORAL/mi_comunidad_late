import { orientationSwapsAxes } from "@/lib/image/jpeg";

/**
 * Decisiones del pipeline de imagen, sin DOM y sin Node: puras y probables.
 *
 * El adaptador de navegador (lib/image/browser.ts) y el banco de pruebas
 * (scripts/bench-image.mjs) inyectan el codificador real. Así la lógica que
 * decide "cuánto reducir", "cuándo NO recomprimir" y "cuánta memoria costaría
 * decodificar esto" se prueba de verdad en CI, sin necesidad de un teléfono.
 */
export type PrepareOptions = {
  /** Lado largo máximo enviado al OCR. */
  maxLongSide: number;
  /** Suelo de legibilidad: por debajo de esto la Clave de Elector se degrada. */
  minLongSide: number;
  /** Tamaño objetivo normal. */
  targetBytes: number;
  /** Techo operativo antes del endpoint. */
  hardMaxBytes: number;
  startQuality: number;
  minQuality: number;
  qualityStep: number;
  /**
   * Presupuesto de memoria para una decodificación COMPLETA (hallazgo F-05).
   * Sólo se aplica cuando el navegador no sabe reducir durante el decode.
   */
  maxDecodeBytes: number;
};

export const DEFAULT_PREPARE_OPTIONS: PrepareOptions = {
  maxLongSide: 2048,
  minLongSide: 1400,
  targetBytes: 1_800_000,
  hardMaxBytes: 3_000_000,
  startQuality: 0.82,
  minQuality: 0.66,
  qualityStep: 0.06,
  // 96 MB. Deja pasar 12 MP (48 MB) y 24 MP (96 MB) en el camino conservador y
  // detiene 48 MP (192 MB), que es donde un teléfono de gama media muere.
  maxDecodeBytes: 96 * 1024 * 1024,
};

/** Un píxel decodificado ocupa 4 bytes (RGBA), sin contar la copia del canvas. */
export const BYTES_PER_PIXEL = 4;

export type SourceDescriptor = {
  mime: string;
  bytes: number;
  width: number;
  height: number;
  hasMetadata: boolean;
  /** Orientación EXIF ya leída. 1 o null significan "no hay que girar nada". */
  orientation?: number | null;
};

export type ResizePlan = { width: number; height: number; resized: boolean };

/**
 * Dimensiones REALES tras aplicar la orientación EXIF (hallazgo N-04).
 *
 * Una foto vertical de iPhone se almacena como 4032×3024 con orientación 6.
 * Medirla por la cabecera y planificar sobre 4032×3024 la aplastaría al girarla.
 * Toda la planificación —tamaño y memoria— tiene que hacerse sobre estas
 * dimensiones, no sobre las del contenedor.
 */
export function orientedDimensions(
  width: number,
  height: number,
  orientation: number | null | undefined,
): { width: number; height: number } {
  return orientationSwapsAxes(orientation ?? null) ? { width: height, height: width } : { width, height };
}

export function planResize(width: number, height: number, options: PrepareOptions): ResizePlan {
  const longSide = Math.max(width, height);
  if (longSide <= options.maxLongSide) return { width, height, resized: false };
  // Nunca por debajo del suelo de legibilidad, aunque el máximo sea menor.
  const effectiveLongSide = Math.max(options.maxLongSide, options.minLongSide);
  const scale = effectiveLongSide / longSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

export function estimatedDecodedBytes(width: number, height: number): number {
  return width * height * BYTES_PER_PIXEL;
}

export type DecodeStrategy = "RESIZE_ON_DECODE" | "FULL_DECODE" | "REFUSE_TOO_LARGE";

export type DecodePlan = {
  strategy: DecodeStrategy;
  /** Dimensiones finales, ya orientadas. */
  target: ResizePlan;
  /** Coste de decodificar la fuente entera, en bytes. */
  fullDecodeBytes: number;
  /** Coste de la estrategia elegida. */
  plannedDecodeBytes: number;
};

/**
 * ESTRATEGIA DE MEMORIA (hallazgo F-05).
 *
 * "Reducir después de decodificar" no sirve en un teléfono económico: una foto
 * de 48 MP ocupa ~192 MB en RGBA ANTES de poder tocarla, y el navegador mata la
 * pestaña sin avisar. Se pierde la captura y el capturista no entiende por qué.
 *
 * Orden de preferencia:
 *
 * 1. `RESIZE_ON_DECODE` — `createImageBitmap` con `resizeWidth/resizeHeight`.
 *    El navegador decodifica ya reducido y nunca materializa el bitmap completo.
 *    Es el camino normal en Chrome Android y Safari actuales.
 * 2. `FULL_DECODE` — sólo si la imagen cabe en el presupuesto. Cubre navegadores
 *    sin redimensionado en el decode con fotos de tamaño razonable.
 * 3. `REFUSE_TOO_LARGE` — se rechaza ANTES de reservar memoria y se le pide al
 *    capturista retomar la foto con la cámara integrada, que entrega una imagen
 *    ya acotada. Rechazar es correcto: matar la pestaña, no.
 */
export function planDecode(
  orientedWidth: number,
  orientedHeight: number,
  options: PrepareOptions,
  canResizeOnDecode: boolean,
): DecodePlan {
  const target = planResize(orientedWidth, orientedHeight, options);
  const fullDecodeBytes = estimatedDecodedBytes(orientedWidth, orientedHeight);
  const targetDecodeBytes = estimatedDecodedBytes(target.width, target.height);

  if (canResizeOnDecode && target.resized) {
    return { strategy: "RESIZE_ON_DECODE", target, fullDecodeBytes, plannedDecodeBytes: targetDecodeBytes };
  }
  if (fullDecodeBytes <= options.maxDecodeBytes) {
    return { strategy: "FULL_DECODE", target, fullDecodeBytes, plannedDecodeBytes: fullDecodeBytes };
  }
  return { strategy: "REFUSE_TOO_LARGE", target, fullDecodeBytes, plannedDecodeBytes: 0 };
}

export type SkipDecision =
  | { action: "SEND_AS_IS" }
  | { action: "STRIP_METADATA_ONLY" }
  | { action: "REENCODE"; plan: ResizePlan };

/**
 * "Optimizar" no es "hacer la imagen lo más pequeña posible".
 * Si ya cumple dimensiones y peso, no se vuelve a comprimir: sólo se limpian
 * metadatos, y eso se hace sin pérdida.
 */
export function decideAction(source: SourceDescriptor, options: PrepareOptions): SkipDecision {
  const oriented = orientedDimensions(source.width, source.height, source.orientation);
  const plan = planResize(oriented.width, oriented.height, options);
  const alreadyJpeg = source.mime === "image/jpeg";
  const smallEnough = source.bytes <= options.targetBytes;
  // Con orientación distinta de 1 hay que recodificar sí o sí: sólo así queda
  // aplicada de forma permanente. Limpiar el EXIF sin recodificar dejaría la
  // credencial girada y, por tanto, ilegible para el OCR.
  const needsRotation = (source.orientation ?? 1) !== 1;

  if (alreadyJpeg && !plan.resized && smallEnough && !needsRotation) {
    return source.hasMetadata ? { action: "STRIP_METADATA_ONLY" } : { action: "SEND_AS_IS" };
  }
  return { action: "REENCODE", plan };
}

export type EncodeAttempt = { quality: number; bytes: number };

export type EncodeFn = (plan: ResizePlan, quality: number) => Promise<{ bytes: number }>;

export type CompressionOutcome = {
  quality: number;
  bytes: number;
  attempts: EncodeAttempt[];
  withinTarget: boolean;
  withinHardMax: boolean;
};

/**
 * Búsqueda descendente de calidad, acotada. Se detiene en cuanto entra en el
 * objetivo: cada intento extra es una recodificación completa en un teléfono.
 */
export async function searchQuality(
  plan: ResizePlan,
  options: PrepareOptions,
  encode: EncodeFn,
): Promise<CompressionOutcome> {
  const attempts: EncodeAttempt[] = [];
  let quality = options.startQuality;
  let last = await encode(plan, quality);
  attempts.push({ quality, bytes: last.bytes });

  while (last.bytes > options.targetBytes && quality - options.qualityStep >= options.minQuality) {
    quality = Number((quality - options.qualityStep).toFixed(4));
    last = await encode(plan, quality);
    attempts.push({ quality, bytes: last.bytes });
  }

  return {
    quality,
    bytes: last.bytes,
    attempts,
    withinTarget: last.bytes <= options.targetBytes,
    withinHardMax: last.bytes <= options.hardMaxBytes,
  };
}
