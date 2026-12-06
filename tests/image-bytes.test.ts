import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectImageKind,
  hasStrippableMetadata,
  readImageDimensions,
  readJpegDimensions,
  readPngDimensions,
  stripJpegMetadata,
} from "@/lib/image/jpeg";
import { ImageRejection, validateImageBytes } from "@/lib/image/validate";

function segmento(marcador: number, contenido: number[]): number[] {
  const length = contenido.length + 2;
  return [0xff, marcador, (length >> 8) & 0xff, length & 0xff, ...contenido];
}

function jpeg(options: { width: number; height: number; exif?: boolean; relleno?: number }): Uint8Array {
  const sof = segmento(0xc0, [
    0x08,
    (options.height >> 8) & 0xff,
    options.height & 0xff,
    (options.width >> 8) & 0xff,
    options.width & 0xff,
    0x03,
  ]);
  const exif = options.exif ? segmento(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...Array(64).fill(0x41)]) : [];
  const datos = Array(options.relleno ?? 512).fill(0x55);
  return new Uint8Array([0xff, 0xd8, ...exif, ...sof, 0xff, 0xda, 0x00, 0x02, ...datos, 0xff, 0xd9]);
}

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

test("el tipo se decide por bytes mágicos, no por lo que diga el cliente", () => {
  assert.equal(detectImageKind(jpeg({ width: 1600, height: 1000 })), "image/jpeg");
  assert.equal(detectImageKind(png(1600, 1000)), "image/png");
  assert.equal(detectImageKind(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null, "GIF no está permitido");
  assert.equal(detectImageKind(new Uint8Array([0x25, 0x50, 0x44, 0x46])), null, "PDF disfrazado");
  assert.equal(detectImageKind(new Uint8Array(0)), null);
});

test("las dimensiones se leen de la cabecera real", () => {
  assert.deepEqual(readJpegDimensions(jpeg({ width: 1920, height: 1080 })), { width: 1920, height: 1080 });
  assert.deepEqual(readPngDimensions(png(800, 600)), { width: 800, height: 600 });
  assert.deepEqual(readImageDimensions(png(800, 600)), { width: 800, height: 600 });
  assert.equal(readJpegDimensions(png(800, 600)), null);
});

test("una imagen truncada no rompe el lector de dimensiones", () => {
  const completa = jpeg({ width: 1600, height: 1000 });
  for (const corte of [4, 8, 12, 20]) {
    assert.doesNotThrow(() => readImageDimensions(completa.slice(0, corte)));
  }
});

test("se detecta y elimina EXIF sin recodificar", () => {
  const conExif = jpeg({ width: 1600, height: 1000, exif: true });
  const sinExif = jpeg({ width: 1600, height: 1000 });

  assert.ok(hasStrippableMetadata(conExif));
  assert.ok(!hasStrippableMetadata(sinExif));

  const limpia = stripJpegMetadata(conExif);
  assert.ok(limpia.byteLength < conExif.byteLength, "la versión limpia pesa menos");
  assert.ok(!hasStrippableMetadata(limpia));
  // El contenido de imagen sobrevive intacto: mismas dimensiones, mismos datos.
  assert.deepEqual(readJpegDimensions(limpia), { width: 1600, height: 1000 });
  assert.equal(detectImageKind(limpia), "image/jpeg");
});

test("un PNG no se altera al pedir limpieza de metadatos", () => {
  const original = png(800, 600);
  assert.equal(stripJpegMetadata(original), original);
});

test("una imagen válida pasa la validación de servidor", () => {
  const checked = validateImageBytes(jpeg({ width: 1600, height: 1000 }));
  assert.equal(checked.mime, "image/jpeg");
  assert.equal(checked.width, 1600);
});

const RECHAZOS: Array<[string, Uint8Array, number, string]> = [
  ["vacía", new Uint8Array(0), 400, "IMAGE_EMPTY"],
  ["formato no permitido", new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]), 415, "IMAGE_UNSUPPORTED"],
  ["demasiado pequeña", jpeg({ width: 200, height: 120 }), 422, "IMAGE_TOO_SMALL"],
  ["dimensiones desmesuradas", jpeg({ width: 20_000, height: 15_000 }), 413, "IMAGE_DIMENSIONS"],
  ["demasiado pesada", jpeg({ width: 1600, height: 1000, relleno: 3_100_000 }), 413, "IMAGE_TOO_LARGE"],
];

for (const [nombre, bytes, status, code] of RECHAZOS) {
  test(`imagen rechazada: ${nombre}`, () => {
    assert.throws(
      () => validateImageBytes(bytes),
      (error: unknown) =>
        error instanceof ImageRejection && error.status === status && error.code === code,
      nombre,
    );
  });
}

test("un ejecutable renombrado como .jpg se rechaza", () => {
  const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, ...Array(1000).fill(0)]);
  assert.throws(() => validateImageBytes(elf), ImageRejection);
});

test("se lee la orientación EXIF y se detecta cuándo intercambia ejes", async () => {
  const { default: sharp } = await import("sharp");
  const { orientationSwapsAxes, readJpegOrientation } = await import("@/lib/image/jpeg");

  const base = sharp({ create: { width: 800, height: 600, channels: 3, background: "#cccccc" } });
  const sinExif = await base.clone().jpeg().toBuffer();
  const conOrientacion6 = await base.clone().withMetadata({ orientation: 6 }).jpeg().toBuffer();

  assert.equal(readJpegOrientation(new Uint8Array(sinExif)), null);
  assert.equal(readJpegOrientation(new Uint8Array(conOrientacion6)), 6);
  assert.ok(orientationSwapsAxes(6));
  assert.ok(!orientationSwapsAxes(1));
  assert.ok(!orientationSwapsAxes(null));
});

test("una foto girada NUNCA toma el atajo de limpiar metadatos", async () => {
  const { decideAction, DEFAULT_PREPARE_OPTIONS } = await import("@/lib/image/pipeline");

  // Sin la orientación, esta imagen tomaría el atajo y llegaría de lado al OCR.
  const conGiro = decideAction(
    { mime: "image/jpeg", bytes: 900_000, width: 1800, height: 1200, hasMetadata: true, orientation: 6 },
    DEFAULT_PREPARE_OPTIONS,
  );
  assert.equal(conGiro.action, "REENCODE");

  const sinGiro = decideAction(
    { mime: "image/jpeg", bytes: 900_000, width: 1800, height: 1200, hasMetadata: true, orientation: 1 },
    DEFAULT_PREPARE_OPTIONS,
  );
  assert.equal(sinGiro.action, "STRIP_METADATA_ONLY");
});
