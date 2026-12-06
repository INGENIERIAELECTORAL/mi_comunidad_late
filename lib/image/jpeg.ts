/**
 * Utilidades de bytes puras, compartidas por navegador y servidor.
 * No dependen de DOM ni de Node: se pueden probar directamente.
 */
export type ImageKind = "image/jpeg" | "image/png";

/**
 * Formatos que un iPhone puede entregar por `capture` o por galería y que este
 * sistema acepta como ENTRADA (hallazgo F-06). Nunca como salida: el formato
 * final enviado al servidor es siempre JPEG o PNG validado por bytes.
 */
export type ContainerKind = "image/heic" | "image/avif";
export type SourceKind = ImageKind | ContainerKind;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 24 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return "image/png";
  return null;
}

/** Marcas ISOBMFF de HEIF/HEIC que produce la cámara de iOS. */
const HEIF_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs", "mif1", "msf1"]);
const AVIF_BRANDS = new Set(["avif", "avis"]);

function readBrand(bytes: Uint8Array, offset: number): string {
  let out = "";
  for (let index = 0; index < 4; index += 1) out += String.fromCharCode(bytes[offset + index] ?? 0);
  return out.toLowerCase();
}

/**
 * Detecta el contenedor ISOBMFF (`....ftyp<brand>`) sin decodificar nada.
 *
 * Se limita a IDENTIFICAR. La decodificación se delega al navegador: Safari sabe
 * abrir HEIC de forma nativa. NO se incorpora ningún códec propio, que costaría
 * megabytes de descarga en un teléfono de gama baja para un caso minoritario.
 */
export function detectContainerKind(bytes: Uint8Array): ContainerKind | null {
  if (bytes.length < 16) return null;
  if (readBrand(bytes, 4) !== "ftyp") return null;
  const major = readBrand(bytes, 8);
  if (HEIF_BRANDS.has(major)) return "image/heic";
  if (AVIF_BRANDS.has(major)) return "image/avif";

  // Marcas compatibles declaradas tras `minor_version` (bytes 12..16).
  const boxSize = (((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0)) >>> 0;
  const limit = Math.min(bytes.length, boxSize > 16 && boxSize < 4096 ? boxSize : 64);
  for (let offset = 16; offset + 4 <= limit; offset += 4) {
    const brand = readBrand(bytes, offset);
    if (HEIF_BRANDS.has(brand)) return "image/heic";
    if (AVIF_BRANDS.has(brand)) return "image/avif";
  }
  return null;
}

/** Tipo de origen aceptado: JPEG/PNG nativos, o contenedor que el navegador pueda abrir. */
export function detectSourceKind(bytes: Uint8Array): SourceKind | null {
  return detectImageKind(bytes) ?? detectContainerKind(bytes);
}

export type Dimensions = { width: number; height: number };

export function readPngDimensions(bytes: Uint8Array): Dimensions | null {
  if (detectImageKind(bytes) !== "image/png") return null;
  if (bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // IHDR debe ser el primer chunk.
  if (view.getUint32(12) !== 0x49484452) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export function readJpegDimensions(bytes: Uint8Array): Dimensions | null {
  if (detectImageKind(bytes) !== "image/jpeg") return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    if (marker === 0xda) break; // Inicio de datos comprimidos.
    const length = ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    if (SOF_MARKERS.has(marker) && offset + 8 < bytes.length) {
      const height = ((bytes[offset + 5] ?? 0) << 8) + (bytes[offset + 6] ?? 0);
      const width = ((bytes[offset + 7] ?? 0) << 8) + (bytes[offset + 8] ?? 0);
      if (width > 0 && height > 0) return { width, height };
    }
    offset += 2 + length;
  }
  return null;
}

export function readImageDimensions(bytes: Uint8Array): Dimensions | null {
  return readJpegDimensions(bytes) ?? readPngDimensions(bytes);
}

/** Segmentos que sólo aportan metadatos: EXIF (APP1), ICC/otros APPn y comentarios. */
function isDroppableMarker(marker: number): boolean {
  if (marker === 0xfe) return true; // COM
  // APP1..APP15. APP0 (JFIF) se conserva porque describe densidad y es inofensivo.
  return marker >= 0xe1 && marker <= 0xef;
}

export function hasStrippableMetadata(bytes: Uint8Array): boolean {
  if (detectImageKind(bytes) !== "image/jpeg") return false;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) return false;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda) return false;
    const length = ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0);
    if (length < 2 || offset + 2 + length > bytes.length) return false;
    if (isDroppableMarker(marker)) return true;
    offset += 2 + length;
  }
  return false;
}

/**
 * Elimina EXIF/ICC/comentarios de un JPEG SIN recodificar.
 *
 * Permite cumplir "quitar metadatos prescindibles" sin pagar una segunda
 * compresión con pérdida en fotografías que ya son adecuadas.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (detectImageKind(bytes) !== "image/jpeg") return bytes;
  const keep: Array<[number, number]> = [];
  let offset = 2;
  let cursorStart = 2;

  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda) break;
    const length = ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    if (isDroppableMarker(marker)) {
      if (offset > cursorStart) keep.push([cursorStart, offset]);
      cursorStart = offset + 2 + length;
    }
    offset += 2 + length;
  }

  if (keep.length === 0 && cursorStart === 2) return bytes;
  keep.push([cursorStart, bytes.length]);

  const total = 2 + keep.reduce((sum, [start, end]) => sum + (end - start), 0);
  const output = new Uint8Array(total);
  output[0] = 0xff;
  output[1] = 0xd8;
  let written = 2;
  for (const [start, end] of keep) {
    output.set(bytes.subarray(start, end), written);
    written += end - start;
  }
  return output;
}

/**
 * Lee la orientación EXIF (TIFF tag 0x0112) de un JPEG.
 *
 * Importa por una razón concreta: si la fotografía trae orientación distinta de 1,
 * NO se puede limpiar metadatos sin recodificar. Quitar el EXIF dejaría la imagen
 * girada, y una credencial de lado es una credencial ilegible.
 */
export function readJpegOrientation(bytes: Uint8Array): number | null {
  if (detectImageKind(bytes) !== "image/jpeg") return null;
  let offset = 2;

  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda) return null;
    const length = ((bytes[offset + 2] ?? 0) << 8) + (bytes[offset + 3] ?? 0);
    if (length < 2 || offset + 2 + length > bytes.length) return null;

    if (marker === 0xe1) {
      const start = offset + 4;
      const cabecera = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
      const esExif = cabecera.every((value, index) => bytes[start + index] === value);
      if (esExif) return readTiffOrientation(bytes, start + 6);
    }
    offset += 2 + length;
  }
  return null;
}

function readTiffOrientation(bytes: Uint8Array, tiffStart: number): number | null {
  if (tiffStart + 8 > bytes.length) return null;
  const b0 = bytes[tiffStart];
  const b1 = bytes[tiffStart + 1];
  let littleEndian: boolean;
  if (b0 === 0x49 && b1 === 0x49) littleEndian = true;
  else if (b0 === 0x4d && b1 === 0x4d) littleEndian = false;
  else return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;

  const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifdStart = tiffStart + ifdOffset;
  if (ifdStart + 2 > bytes.length) return null;

  const entries = view.getUint16(ifdStart, littleEndian);
  for (let index = 0; index < entries; index += 1) {
    const entry = ifdStart + 2 + index * 12;
    if (entry + 12 > bytes.length) return null;
    if (view.getUint16(entry, littleEndian) === 0x0112) {
      const value = view.getUint16(entry + 8, littleEndian);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

/** Orientaciones 5–8 intercambian ancho y alto al aplicarse. */
export function orientationSwapsAxes(orientation: number | null): boolean {
  return orientation !== null && orientation >= 5 && orientation <= 8;
}
