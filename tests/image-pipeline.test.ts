import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PREPARE_OPTIONS,
  decideAction,
  estimatedDecodedBytes,
  planResize,
  searchQuality,
  type PrepareOptions,
} from "@/lib/image/pipeline";

const OPCIONES: PrepareOptions = DEFAULT_PREPARE_OPTIONS;

test("una foto de 12 MP se reduce conservando la proporción", () => {
  const plan = planResize(4000, 3000, OPCIONES);
  assert.ok(plan.resized);
  assert.equal(Math.max(plan.width, plan.height), OPCIONES.maxLongSide);
  assert.ok(Math.abs(plan.width / plan.height - 4000 / 3000) < 0.001);
});

test("una foto de 48 MP simulada también cae dentro del límite", () => {
  const plan = planResize(8000, 6000, OPCIONES);
  assert.equal(Math.max(plan.width, plan.height), OPCIONES.maxLongSide);
  assert.ok(plan.width * plan.height < 8000 * 6000 * 0.1);
});

test("la orientación vertical se trata igual que la horizontal", () => {
  const horizontal = planResize(4000, 3000, OPCIONES);
  const vertical = planResize(3000, 4000, OPCIONES);
  assert.equal(horizontal.width, vertical.height);
  assert.equal(horizontal.height, vertical.width);
});

test("una imagen ya pequeña no se reescala", () => {
  const plan = planResize(1500, 1000, OPCIONES);
  assert.deepEqual(plan, { width: 1500, height: 1000, resized: false });
});

test("nunca se baja del suelo de legibilidad", () => {
  const agresivas: PrepareOptions = { ...OPCIONES, maxLongSide: 600, minLongSide: 1400 };
  const plan = planResize(4000, 3000, agresivas);
  assert.equal(Math.max(plan.width, plan.height), 1400);
});

test("un JPEG adecuado y sin metadatos se envía tal cual", () => {
  const accion = decideAction(
    { mime: "image/jpeg", bytes: 900_000, width: 1800, height: 1200, hasMetadata: false },
    OPCIONES,
  );
  assert.deepEqual(accion, { action: "SEND_AS_IS" });
});

test("un JPEG adecuado con EXIF sólo se limpia, no se recomprime", () => {
  const accion = decideAction(
    { mime: "image/jpeg", bytes: 900_000, width: 1800, height: 1200, hasMetadata: true },
    OPCIONES,
  );
  assert.deepEqual(accion, { action: "STRIP_METADATA_ONLY" });
});

test("un PNG siempre se recodifica a JPEG", () => {
  const accion = decideAction(
    { mime: "image/png", bytes: 500_000, width: 1600, height: 1000, hasMetadata: false },
    OPCIONES,
  );
  assert.equal(accion.action, "REENCODE");
});

test("una imagen pesada se recodifica aunque sus dimensiones sean correctas", () => {
  const accion = decideAction(
    { mime: "image/jpeg", bytes: 2_900_000, width: 1800, height: 1200, hasMetadata: false },
    OPCIONES,
  );
  assert.equal(accion.action, "REENCODE");
  assert.equal(accion.action === "REENCODE" ? accion.plan.resized : true, false);
});

test("la búsqueda de calidad se detiene en cuanto entra en el objetivo", async () => {
  const intentos: number[] = [];
  const resultado = await searchQuality({ width: 2048, height: 1365, resized: true }, OPCIONES, async (_plan, quality) => {
    intentos.push(quality);
    return { bytes: quality > 0.75 ? 2_400_000 : 1_500_000 };
  });

  assert.deepEqual(intentos, [0.82, 0.76, 0.7]);
  assert.ok(resultado.withinTarget);
  assert.equal(resultado.attempts.length, 3);
});

test("si la primera calidad ya cumple, sólo hay una codificación", async () => {
  let llamadas = 0;
  const resultado = await searchQuality({ width: 2048, height: 1365, resized: true }, OPCIONES, async () => {
    llamadas += 1;
    return { bytes: 1_100_000 };
  });

  assert.equal(llamadas, 1);
  assert.equal(resultado.quality, OPCIONES.startQuality);
});

test("la calidad nunca baja del mínimo, aunque no se alcance el objetivo", async () => {
  const resultado = await searchQuality({ width: 2048, height: 1365, resized: true }, OPCIONES, async () => ({
    bytes: 2_900_000,
  }));

  assert.ok(resultado.quality >= OPCIONES.minQuality);
  assert.ok(!resultado.withinTarget);
  assert.ok(resultado.withinHardMax, "sigue por debajo del techo operativo");
  assert.ok(resultado.attempts.length <= 4, "el número de recodificaciones está acotado");
});

test("una imagen imposible de comprimir se marca fuera del techo operativo", async () => {
  const resultado = await searchQuality({ width: 2048, height: 1365, resized: true }, OPCIONES, async () => ({
    bytes: 4_000_000,
  }));
  assert.ok(!resultado.withinHardMax);
});

test("la memoria estimada de decodificación sirve para decidir en gama baja", () => {
  assert.equal(estimatedDecodedBytes(4000, 3000), 48_000_000);
  assert.ok(estimatedDecodedBytes(2048, 1365) < 12_000_000);
});
