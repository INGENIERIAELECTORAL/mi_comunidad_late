import { detectImageKind, readImageDimensions, type ImageKind } from "@/lib/image/jpeg";

export const MAX_IMAGE_BYTES = 3_000_000;
export const MIN_IMAGE_WIDTH = 320;
export const MIN_IMAGE_HEIGHT = 200;
export const MAX_IMAGE_PIXELS = 20_000_000;

export type CheckedImage = {
  mime: ImageKind;
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
};

export class ImageRejection extends Error {
  // Sin "parameter properties": el ejecutor de pruebas de Node sólo borra tipos,
  // no transforma sintaxis, y debe poder importar este módulo tal cual.
  readonly status: 400 | 413 | 415 | 422;
  readonly code: string;

  constructor(status: 400 | 413 | 415 | 422, code: string) {
    super(code);
    this.name = "ImageRejection";
    this.status = status;
    this.code = code;
  }
}

/**
 * El `Content-Type` declarado por el cliente NO se acepta como prueba: el tipo
 * se decide por bytes mágicos y las dimensiones se leen de la cabecera real.
 */
export function validateImageBytes(bytes: Uint8Array): CheckedImage {
  if (bytes.byteLength === 0) throw new ImageRejection(400, "IMAGE_EMPTY");
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new ImageRejection(413, "IMAGE_TOO_LARGE");

  const mime = detectImageKind(bytes);
  if (!mime) throw new ImageRejection(415, "IMAGE_UNSUPPORTED");

  const dimensions = readImageDimensions(bytes);
  const width = dimensions?.width ?? null;
  const height = dimensions?.height ?? null;

  if (width !== null && height !== null) {
    if (width < MIN_IMAGE_WIDTH || height < MIN_IMAGE_HEIGHT) throw new ImageRejection(422, "IMAGE_TOO_SMALL");
    if (width * height > MAX_IMAGE_PIXELS) throw new ImageRejection(413, "IMAGE_DIMENSIONS");
  }

  return { mime, bytes, width, height };
}
