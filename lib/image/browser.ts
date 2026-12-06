"use client";

import {
  DEFAULT_PREPARE_OPTIONS,
  decideAction,
  orientedDimensions,
  planDecode,
  searchQuality,
  type DecodeStrategy,
  type PrepareOptions,
  type ResizePlan,
} from "@/lib/image/pipeline";
import {
  detectContainerKind,
  detectImageKind,
  detectSourceKind,
  hasStrippableMetadata,
  readImageDimensions,
  readJpegOrientation,
  stripJpegMetadata,
} from "@/lib/image/jpeg";

export class ImageCancelledError extends Error {
  override readonly name = "ImageCancelledError";
  constructor() {
    super("IMAGE_CANCELLED");
  }
}

/**
 * Fallo de preparación con un código estable para la interfaz. La pantalla
 * traduce el código a una frase que un capturista entiende; nunca muestra el
 * código en sí.
 */
export type ImagePrepareCode =
  | "UNSUPPORTED_IMAGE"
  | "CONTAINER_UNDECODABLE"
  | "IMAGE_TOO_LARGE_TO_DECODE"
  | "IMAGE_ENCODING_FAILED"
  | "IMAGE_TOO_LARGE_AFTER_COMPRESSION"
  | "CANVAS_UNAVAILABLE";

export class ImagePrepareError extends Error {
  override readonly name = "ImagePrepareError";
  readonly code: ImagePrepareCode;
  constructor(code: ImagePrepareCode) {
    super(code);
    this.code = code;
  }
}

export type PrepareReport = {
  action: "SEND_AS_IS" | "STRIP_METADATA_ONLY" | "REENCODE";
  decodeStrategy: DecodeStrategy | "NONE";
  /** Bytes RGBA que habría costado decodificar la fuente entera. */
  fullDecodeBytes: number;
  /** Bytes RGBA que realmente se reservaron. */
  plannedDecodeBytes: number;
  /** Si el navegador aplicó de verdad el reescalado durante el decode. */
  resizedOnDecode: boolean;
  originalBytes: number;
  originalWidth: number;
  originalHeight: number;
  finalBytes: number;
  finalWidth: number;
  finalHeight: number;
  quality: number | null;
  encodeAttempts: number;
  elapsedMs: number;
};

export type PreparedImage = { file: File; report: PrepareReport };

const OUTPUT_NAME = "credencial.jpg";

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new ImageCancelledError();
}

/**
 * PNG de 2×2 en gris. Sirve para preguntarle al navegador, una sola vez y sin
 * coste apreciable, si respeta `resizeWidth` en `createImageBitmap`.
 * Detectarlo por adelantado importa: si no lo respeta y la foto es enorme, hay
 * que rechazarla ANTES de reservar la memoria, no después de haberla reservado.
 */
const PROBE_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x02, 0x00, 0x00, 0x00, 0x02, 0x08, 0x00, 0x00, 0x00, 0x00, 0x57, 0xdd, 0x52, 0xf8, 0x00, 0x00, 0x00, 0x0f, 0x49,
  0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0x60, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x05, 0x00, 0x01, 0x87, 0xa1, 0x5d,
  0xd4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

let resizeSupport: Promise<boolean> | undefined;

export function resetResizeSupportProbe() {
  resizeSupport = undefined;
}

export function supportsResizeOnDecode(): Promise<boolean> {
  resizeSupport ??= (async () => {
    if (typeof createImageBitmap !== "function") return false;
    try {
      const blob = new Blob([PROBE_PNG as unknown as BlobPart], { type: "image/png" });
      const bitmap = await createImageBitmap(blob, { resizeWidth: 1, resizeHeight: 1, resizeQuality: "low" });
      const ok = bitmap.width === 1 && bitmap.height === 1;
      bitmap.close();
      return ok;
    } catch {
      return false;
    }
  })();
  return resizeSupport;
}

type Drawable = {
  width: number;
  height: number;
  source: CanvasImageSource;
  resizedOnDecode: boolean;
  release: () => void;
};

/**
 * Decodifica aplicando la orientación EXIF y, cuando se puede, reduciendo
 * DURANTE el decode. `imageOrientation: "from-image"` va siempre: primero la
 * orientación, después el tamaño. Al revés, una foto con orientación 6 sale
 * aplastada y la Clave de Elector deja de leerse.
 */
async function decode(blob: Blob, target: ResizePlan | null, signal?: AbortSignal): Promise<Drawable> {
  if (typeof createImageBitmap === "function") {
    const options: ImageBitmapOptions = { imageOrientation: "from-image" };
    if (target?.resized) {
      options.resizeWidth = target.width;
      options.resizeHeight = target.height;
      options.resizeQuality = "high";
    }
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(blob, options);
    } catch {
      // Safari puede abrir HEIC; otros navegadores no. Aquí es donde se sabe.
      throw new ImagePrepareError("CONTAINER_UNDECODABLE");
    }
    assertNotAborted(signal);
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      resizedOnDecode: Boolean(target?.resized) && bitmap.width === target?.width,
      release: () => bitmap.close(),
    };
  }

  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new ImagePrepareError("CONTAINER_UNDECODABLE");
    }
    assertNotAborted(signal);
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      source: image,
      resizedOnDecode: false,
      release: () => {
        image.src = "";
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Surface = {
  encode: (quality: number) => Promise<Blob>;
  release: () => void;
};

function createSurface(drawable: Drawable, plan: ResizePlan): Surface {
  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(plan.width, plan.height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new ImagePrepareError("CANVAS_UNAVAILABLE");
    context.drawImage(drawable.source, 0, 0, plan.width, plan.height);
    return {
      encode: (quality) => canvas.convertToBlob({ type: "image/jpeg", quality }),
      release: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new ImagePrepareError("CANVAS_UNAVAILABLE");
  context.drawImage(drawable.source, 0, 0, plan.width, plan.height);
  return {
    encode: (quality) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new ImagePrepareError("IMAGE_ENCODING_FAILED"))),
          "image/jpeg",
          quality,
        );
      }),
    release: () => {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

/**
 * Cámara/archivo → imagen lista para `/api/ocr/ine`.
 *
 * Nunca produce Base64 ni Data URL: devuelve un `File` binario que viaja como
 * multipart. Tampoco conserva copias: el buffer de cabecera se suelta antes de
 * decodificar y el bitmap se cierra siempre.
 */
export async function prepareOcrImage(
  input: File | Blob,
  options: PrepareOptions = DEFAULT_PREPARE_OPTIONS,
  signal?: AbortSignal,
): Promise<PreparedImage> {
  const startedAt = typeof performance !== "undefined" ? performance.now() : 0;
  const elapsed = () => (typeof performance !== "undefined" ? performance.now() : 0) - startedAt;
  assertNotAborted(signal);

  let header = new Uint8Array(await input.slice(0, 256 * 1024).arrayBuffer());
  const kind = detectSourceKind(header);
  if (!kind) throw new ImagePrepareError("UNSUPPORTED_IMAGE");

  const isContainer = detectContainerKind(header) !== null;
  const nativeKind = detectImageKind(header);

  const dimensions = isContainer ? null : readImageDimensions(header);
  const metadataPresent = nativeKind === "image/jpeg" && hasStrippableMetadata(header);
  const orientation = nativeKind === "image/jpeg" ? readJpegOrientation(header) : null;
  header = new Uint8Array(0);
  assertNotAborted(signal);

  const canResize = await supportsResizeOnDecode();

  // Camino rápido: sólo es posible cuando conocemos las dimensiones por cabecera.
  if (dimensions && nativeKind) {
    const decision = decideAction(
      {
        mime: nativeKind,
        bytes: input.size,
        width: dimensions.width,
        height: dimensions.height,
        hasMetadata: metadataPresent,
        orientation,
      },
      options,
    );
    const oriented = orientedDimensions(dimensions.width, dimensions.height, orientation);

    if (decision.action === "SEND_AS_IS") {
      const file = input instanceof File ? input : new File([input], OUTPUT_NAME, { type: nativeKind });
      return {
        file,
        report: {
          action: "SEND_AS_IS",
          decodeStrategy: "NONE",
          fullDecodeBytes: 0,
          plannedDecodeBytes: 0,
          resizedOnDecode: false,
          originalBytes: input.size,
          originalWidth: oriented.width,
          originalHeight: oriented.height,
          finalBytes: input.size,
          finalWidth: oriented.width,
          finalHeight: oriented.height,
          quality: null,
          encodeAttempts: 0,
          elapsedMs: elapsed(),
        },
      };
    }

    if (decision.action === "STRIP_METADATA_ONLY") {
      const full = new Uint8Array(await input.arrayBuffer());
      assertNotAborted(signal);
      const stripped = stripJpegMetadata(full);
      const file = new File([stripped as unknown as BlobPart], OUTPUT_NAME, { type: "image/jpeg" });
      return {
        file,
        report: {
          action: "STRIP_METADATA_ONLY",
          decodeStrategy: "NONE",
          fullDecodeBytes: 0,
          plannedDecodeBytes: 0,
          resizedOnDecode: false,
          originalBytes: input.size,
          originalWidth: oriented.width,
          originalHeight: oriented.height,
          finalBytes: file.size,
          finalWidth: oriented.width,
          finalHeight: oriented.height,
          quality: null,
          encodeAttempts: 0,
          elapsedMs: elapsed(),
        },
      };
    }
  }

  // Camino con decodificación. Se PLANIFICA antes de reservar un solo byte.
  let plannedWidth = 0;
  let plannedHeight = 0;
  if (dimensions) {
    const oriented = orientedDimensions(dimensions.width, dimensions.height, orientation);
    plannedWidth = oriented.width;
    plannedHeight = oriented.height;
  }

  let plan = plannedWidth > 0 ? planDecode(plannedWidth, plannedHeight, options, canResize) : null;

  if (plan?.strategy === "REFUSE_TOO_LARGE") {
    // Nunca se llega a reservar la memoria: se rechaza con las dimensiones de la
    // cabecera y se le pide al capturista retomar con la cámara integrada.
    throw new ImagePrepareError("IMAGE_TOO_LARGE_TO_DECODE");
  }

  if (!plan) {
    // Contenedor HEIC/AVIF, o JPEG con el SOF lejos del inicio: no hay
    // dimensiones fiables por cabecera. Se mide con una sonda reducida al
    // máximo, que no materializa el bitmap grande cuando el navegador sabe
    // reducir; si no sabe, se acepta el coste una sola vez.
    const probe = await decode(input, { width: 1, height: 1, resized: canResize }, signal);
    const probeWidth = probe.width;
    const probeHeight = probe.height;
    const probeResized = probe.resizedOnDecode;
    probe.release();

    if (probeResized) {
      // La sonda salió a 1×1: no conocemos el tamaño real, así que se decodifica
      // directamente al máximo permitido. Es seguro y cuesta una sola pasada.
      plan = {
        strategy: "RESIZE_ON_DECODE",
        target: { width: options.maxLongSide, height: options.maxLongSide, resized: true },
        fullDecodeBytes: 0,
        plannedDecodeBytes: options.maxLongSide * options.maxLongSide * 4,
      };
    } else {
      plan = planDecode(probeWidth, probeHeight, options, canResize);
      if (plan.strategy === "REFUSE_TOO_LARGE") throw new ImagePrepareError("IMAGE_TOO_LARGE_TO_DECODE");
    }
  }

  const drawable = await decode(input, plan.target, signal);
  // El plan definitivo se fija sobre las dimensiones REALES ya orientadas que
  // devolvió el decodificador: si el navegador ignoró el reescalado, aquí se ve.
  const finalPlan: ResizePlan = drawable.resizedOnDecode
    ? { width: drawable.width, height: drawable.height, resized: true }
    : planDecode(drawable.width, drawable.height, options, false).target;

  let surface: Surface | null = null;
  let best: Blob | null = null;
  try {
    surface = createSurface(drawable, finalPlan);
    drawable.release();

    const local = surface;
    const outcome = await searchQuality(finalPlan, options, async (_plan, quality) => {
      assertNotAborted(signal);
      best = await local.encode(quality);
      return { bytes: best.size };
    });

    if (!best) throw new ImagePrepareError("IMAGE_ENCODING_FAILED");
    const encoded: Blob = best;
    if (!outcome.withinHardMax) throw new ImagePrepareError("IMAGE_TOO_LARGE_AFTER_COMPRESSION");

    const file = new File([encoded], OUTPUT_NAME, { type: "image/jpeg", lastModified: Date.now() });
    return {
      file,
      report: {
        action: "REENCODE",
        decodeStrategy: plan.strategy,
        fullDecodeBytes: plan.fullDecodeBytes,
        plannedDecodeBytes: plan.plannedDecodeBytes,
        resizedOnDecode: drawable.resizedOnDecode,
        originalBytes: input.size,
        originalWidth: plannedWidth || drawable.width,
        originalHeight: plannedHeight || drawable.height,
        finalBytes: file.size,
        finalWidth: finalPlan.width,
        finalHeight: finalPlan.height,
        quality: outcome.quality,
        encodeAttempts: outcome.attempts.length,
        elapsedMs: elapsed(),
      },
    };
  } finally {
    surface?.release();
    drawable.release();
    best = null;
  }
}
