import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PREPARE_OPTIONS,
  decideAction,
  estimatedDecodedBytes,
  orientedDimensions,
  planDecode,
  planResize,
} from "@/lib/image/pipeline";
import { detectContainerKind, detectSourceKind, orientationSwapsAxes } from "@/lib/image/jpeg";

/**
 * HALLAZGO F-05 — memoria en fotografías de 48 MP.
 *
 * "Reducir después de decodificar" no es una estrategia en un teléfono de gama
 * media: la imagen completa en RGBA existe ANTES de poder reducirla. Estas
 * pruebas fijan el presupuesto y verifican que el camino elegido nunca supera
 * lo que el teléfono puede sostener.
 */

const MB = 1024 * 1024;
const OPCIONES = DEFAULT_PREPARE_OPTIONS;

// Resoluciones reales de cámaras de teléfono.
const DOCE_MP = { width: 4032, height: 3024 };
const VEINTICUATRO_MP = { width: 5664, height: 4248 };
const CUARENTA_Y_OCHO_MP = { width: 8000, height: 6000 };

test("el coste real de decodificar se calcula en RGBA, no en bytes del archivo", () => {
  assert.equal(estimatedDecodedBytes(DOCE_MP.width, DOCE_MP.height), 48_771_072);
  // ~183 MB: más de lo que un navegador de gama media concede a una pestaña.
  assert.ok(estimatedDecodedBytes(CUARENTA_Y_OCHO_MP.width, CUARENTA_Y_OCHO_MP.height) > 180 * MB);
});

test("F-05: con reducción en el decode, 48 MP NUNCA materializa la imagen completa", () => {
  const plan = planDecode(CUARENTA_Y_OCHO_MP.width, CUARENTA_Y_OCHO_MP.height, OPCIONES, true);
  assert.equal(plan.strategy, "RESIZE_ON_DECODE");
  assert.ok(plan.fullDecodeBytes > 180 * MB);
  // Lo que de verdad se reserva: ~2048×1536 en RGBA, unos 12 MB.
  assert.ok(plan.plannedDecodeBytes < 16 * MB, `${plan.plannedDecodeBytes} bytes`);
  assert.ok(plan.plannedDecodeBytes < plan.fullDecodeBytes / 10);
});

test("F-05: sin reducción en el decode, 48 MP se RECHAZA antes de reservar memoria", () => {
  const plan = planDecode(CUARENTA_Y_OCHO_MP.width, CUARENTA_Y_OCHO_MP.height, OPCIONES, false);
  assert.equal(plan.strategy, "REFUSE_TOO_LARGE");
  assert.equal(plan.plannedDecodeBytes, 0, "rechazar es correcto; matar la pestaña, no");
});

test("F-05: 12 MP cabe en el presupuesto incluso sin reducción en el decode", () => {
  const plan = planDecode(DOCE_MP.width, DOCE_MP.height, OPCIONES, false);
  assert.equal(plan.strategy, "FULL_DECODE");
  assert.ok(plan.plannedDecodeBytes <= OPCIONES.maxDecodeBytes);
  assert.equal(plan.target.width, 2048);
  assert.equal(plan.target.height, 1536);
});

test("F-05: 24 MP es el último caso que el camino conservador acepta", () => {
  const plan = planDecode(VEINTICUATRO_MP.width, VEINTICUATRO_MP.height, OPCIONES, false);
  assert.equal(plan.strategy, "FULL_DECODE");
  assert.ok(plan.fullDecodeBytes <= OPCIONES.maxDecodeBytes);
});

test("el presupuesto de memoria es configurable y se respeta", () => {
  const teléfonoMuyLimitado = { ...OPCIONES, maxDecodeBytes: 24 * MB };
  const plan = planDecode(DOCE_MP.width, DOCE_MP.height, teléfonoMuyLimitado, false);
  assert.equal(plan.strategy, "REFUSE_TOO_LARGE");
});

/**
 * HALLAZGO N-04 — orientación EXIF antes de dimensionar.
 */
test("N-04: una foto vertical de iPhone se planifica sobre sus ejes REALES", () => {
  // Se almacena 4032×3024 con orientación 6: al aplicarla mide 3024×4032.
  const oriented = orientedDimensions(4032, 3024, 6);
  assert.deepEqual(oriented, { width: 3024, height: 4032 });

  const malo = planResize(4032, 3024, OPCIONES);
  const bueno = planResize(oriented.width, oriented.height, OPCIONES);
  assert.deepEqual(malo, { width: 2048, height: 1536, resized: true });
  assert.deepEqual(bueno, { width: 1536, height: 2048, resized: true });
  assert.notDeepEqual(malo, bueno, "dimensionar antes de orientar aplasta la credencial");
});

test("N-04: sólo las orientaciones 5-8 intercambian ejes", () => {
  for (const orientation of [1, 2, 3, 4]) {
    assert.equal(orientationSwapsAxes(orientation), false, String(orientation));
    assert.deepEqual(orientedDimensions(4000, 3000, orientation), { width: 4000, height: 3000 });
  }
  for (const orientation of [5, 6, 7, 8]) {
    assert.equal(orientationSwapsAxes(orientation), true, String(orientation));
    assert.deepEqual(orientedDimensions(4000, 3000, orientation), { width: 3000, height: 4000 });
  }
  assert.deepEqual(orientedDimensions(4000, 3000, null), { width: 4000, height: 3000 });
});

test("N-04: decideAction también mide sobre las dimensiones orientadas", () => {
  // 3000×4000 tras orientar: el lado largo pasa de 2048 y hay que reducir.
  const decision = decideAction(
    { mime: "image/jpeg", bytes: 900_000, width: 4000, height: 3000, hasMetadata: true, orientation: 6 },
    OPCIONES,
  );
  assert.equal(decision.action, "REENCODE");
  assert.equal(decision.action === "REENCODE" && decision.plan.height, 2048);
});

test("una foto girada JAMÁS toma el atajo de limpiar metadatos", () => {
  // Quitar el EXIF sin recodificar dejaría la credencial de lado: ilegible.
  for (const orientation of [3, 6, 8]) {
    const decision = decideAction(
      { mime: "image/jpeg", bytes: 500_000, width: 1600, height: 1200, hasMetadata: true, orientation },
      OPCIONES,
    );
    assert.equal(decision.action, "REENCODE", String(orientation));
  }
  const recta = decideAction(
    { mime: "image/jpeg", bytes: 500_000, width: 1600, height: 1200, hasMetadata: true, orientation: 1 },
    OPCIONES,
  );
  assert.equal(recta.action, "STRIP_METADATA_ONLY");
});

/**
 * HALLAZGO F-12 — la cámara entrega una imagen que NO hay que recodificar.
 */
test("F-12: el frame de cámara ya planificado se envía tal cual, sin segunda compresión", () => {
  // Lo que produce ahora CameraCapture: dibujado al plan, JPEG de canvas (sin
  // EXIF) y por debajo del objetivo. `decideAction` debe verlo como apto.
  const plan = planResize(2560, 1440, OPCIONES);
  assert.deepEqual(plan, { width: 2048, height: 1152, resized: true });

  const decision = decideAction(
    { mime: "image/jpeg", bytes: 900_000, width: plan.width, height: plan.height, hasMetadata: false, orientation: null },
    OPCIONES,
  );
  assert.equal(decision.action, "SEND_AS_IS", "el pipeline no debe recodificar lo que la cámara ya dejó listo");
});

test("F-12: un vídeo que ya cabe en el plan no se reescala", () => {
  assert.deepEqual(planResize(1920, 1080, OPCIONES), { width: 1920, height: 1080, resized: false });
});

/**
 * HALLAZGO F-06 — formatos de iPhone.
 */
test("F-06: se reconoce HEIC de la cámara de iOS por bytes mágicos", () => {
  const heic = ftyp("heic");
  assert.equal(detectContainerKind(heic), "image/heic");
  assert.equal(detectSourceKind(heic), "image/heic");
});

test("F-06: se reconocen las marcas HEIF que iOS usa en la práctica", () => {
  for (const brand of ["heic", "heix", "heim", "heis", "hevc", "mif1", "msf1"]) {
    assert.equal(detectContainerKind(ftyp(brand)), "image/heic", brand);
  }
  for (const brand of ["avif", "avis"]) {
    assert.equal(detectContainerKind(ftyp(brand)), "image/avif", brand);
  }
});

test("F-06: la marca compatible también cuenta, no sólo la principal", () => {
  // `ftypmif1` con `heic` entre las compatibles: caso real de fotos de galería.
  const bytes = ftyp("mp42", ["isom", "heic"]);
  assert.equal(detectContainerKind(bytes), "image/heic");
});

test("F-06: un vídeo MP4 NO se confunde con una fotografía", () => {
  assert.equal(detectContainerKind(ftyp("mp42", ["isom", "avc1"])), null);
  assert.equal(detectSourceKind(ftyp("mp42", ["isom", "avc1"])), null);
});

test("F-06: JPEG y PNG siguen detectándose antes que cualquier contenedor", () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(32).fill(0)]);
  assert.equal(detectSourceKind(jpeg), "image/jpeg");
  assert.equal(detectContainerKind(jpeg), null);
});

test("F-06: bytes demasiado cortos no se interpretan como contenedor", () => {
  assert.equal(detectContainerKind(Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])), null);
  assert.equal(detectContainerKind(new Uint8Array(0)), null);
});

/** Construye una cabecera ISOBMFF `[size]ftyp[major][minor][compatibles...]`. */
function ftyp(major: string, compatibles: string[] = []): Uint8Array {
  const size = 16 + compatibles.length * 4;
  const bytes = new Uint8Array(Math.max(size, 32));
  bytes[0] = (size >> 24) & 0xff;
  bytes[1] = (size >> 16) & 0xff;
  bytes[2] = (size >> 8) & 0xff;
  bytes[3] = size & 0xff;
  const write = (text: string, offset: number) => {
    for (let index = 0; index < 4; index += 1) bytes[offset + index] = text.charCodeAt(index);
  };
  write("ftyp", 4);
  write(major, 8);
  // minor_version en 12..16
  compatibles.forEach((brand, index) => write(brand, 16 + index * 4));
  return bytes;
}
