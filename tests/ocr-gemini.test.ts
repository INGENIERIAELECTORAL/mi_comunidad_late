import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOcrRequest, OcrInvalidResponseError, runOcr, type InteractionRequest, type InteractionsClient } from "@/lib/ocr/gemini";
import { normalizeOcrResult, ocrResultSchema } from "@/lib/schemas/ocr";
import { RequestTimeoutError } from "@/lib/net/http";

const IMAGEN = { mime: "image/jpeg", base64: "/9j/4AAQSkZJRg==" } as const;

const CONTRATO_OK = {
  nombre_completo: "PERSONA DE PRUEBA",
  domicilio_ine_texto: "C SIN NOMBRE 1",
  clave_elector: "ABCDE12345678901AB",
  seccion: "0451",
  ocr_calidad: "EXCELENTE",
};

function cliente(responder: (request: InteractionRequest) => Promise<{ output_text?: string }>): {
  client: InteractionsClient;
  peticiones: InteractionRequest[];
} {
  const peticiones: InteractionRequest[] = [];
  return {
    peticiones,
    client: {
      interactions: {
        create(request) {
          peticiones.push(request);
          return responder(request);
        },
      },
    },
  };
}

// Hallazgo CRÍTICO B-01: prueba automática de que TODA llamada lleva store:false.
test("toda petición a Gemini lleva store:false", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  assert.equal(request.store, false);
  assert.equal(Object.hasOwn(request, "store"), true);
});

test("la petición no puede construirse sin el parámetro store", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN) as Record<string, unknown>;
  const claves = Object.keys(request);
  assert.ok(claves.includes("store"));
  assert.notEqual(request.store, true);
});

test("la petición real enviada al SDK conserva store:false", async () => {
  const { client, peticiones } = cliente(async () => ({ output_text: JSON.stringify(CONTRATO_OK) }));
  await runOcr(client, { model: "gemini-3.6-flash", image: IMAGEN, timeoutMs: 1_000 });

  assert.equal(peticiones.length, 1);
  assert.equal(peticiones[0]?.store, false);
});

test("la imagen viaja como dato binario codificado, nunca en el texto del prompt", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  const partesTexto = request.input.filter((part) => part.type === "text");
  assert.equal(partesTexto.length, 0, "la instrucción va en system_instruction, no mezclada con la imagen");
  assert.equal(request.input.length, 1);
  assert.equal(request.input[0]?.type, "image");
});

test("se exige salida estructurada con el contrato exacto de cinco claves", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  assert.equal(request.response_format.mime_type, "application/json");
  const schema = request.response_format.schema as { required: string[] };
  assert.deepEqual(schema.required.sort(), [
    "clave_elector",
    "domicilio_ine_texto",
    "nombre_completo",
    "ocr_calidad",
    "seccion",
  ]);
});

test("la instrucción prohíbe inventar y reinterpretar la sección", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  assert.match(request.system_instruction, /No inventes/i);
  assert.match(request.system_instruction, /sección histórica/i);
});

test("una lectura correcta se normaliza sin inventar caracteres", async () => {
  const { client } = cliente(async () => ({
    output_text: JSON.stringify({ ...CONTRATO_OK, nombre_completo: "  PERSONA   DE  PRUEBA  ", seccion: " 04 51 " }),
  }));
  const resultado = await runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 1_000 });

  assert.equal(resultado.nombre_completo, "PERSONA DE PRUEBA");
  assert.equal(resultado.seccion, "0451");
  assert.equal(resultado.clave_elector, "ABCDE12345678901AB");
});

test("las cinco claves existen siempre, aunque todas sean nulas", () => {
  const vacio = {
    nombre_completo: null,
    domicilio_ine_texto: null,
    clave_elector: null,
    seccion: null,
    ocr_calidad: null,
  };
  const parsed = ocrResultSchema.safeParse(vacio);
  assert.ok(parsed.success);
  assert.deepEqual(Object.keys(normalizeOcrResult(vacio)).sort(), [
    "clave_elector",
    "domicilio_ine_texto",
    "nombre_completo",
    "ocr_calidad",
    "seccion",
  ]);
});

test("una calidad ILEGIBLE es una respuesta válida que exige revisión humana", async () => {
  const { client } = cliente(async () => ({
    output_text: JSON.stringify({ ...CONTRATO_OK, clave_elector: null, ocr_calidad: "ILEGIBLE" }),
  }));
  const resultado = await runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 1_000 });
  assert.equal(resultado.ocr_calidad, "ILEGIBLE");
  assert.equal(resultado.clave_elector, null);
});

test("una respuesta vacía se rechaza en lugar de inventar datos", async () => {
  const { client } = cliente(async () => ({}));
  await assert.rejects(() => runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 1_000 }), OcrInvalidResponseError);
});

test("JSON inválido del modelo se rechaza", async () => {
  const { client } = cliente(async () => ({ output_text: "{no es json" }));
  await assert.rejects(
    () => runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 1_000 }),
    (error: unknown) => error instanceof OcrInvalidResponseError && error.message === "OCR_INVALID_JSON",
  );
});

test("una respuesta fuera de contrato se rechaza", async () => {
  const casos = [
    JSON.stringify({ nombre_completo: "X" }),
    JSON.stringify({ ...CONTRATO_OK, extra: "campo no permitido" }),
    JSON.stringify({ ...CONTRATO_OK, ocr_calidad: "MAS_O_MENOS" }),
    JSON.stringify([CONTRATO_OK]),
  ];
  for (const salida of casos) {
    const { client } = cliente(async () => ({ output_text: salida }));
    await assert.rejects(
      () => runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 1_000 }),
      OcrInvalidResponseError,
      salida,
    );
  }
});

test("el OCR tiene fecha límite: una llamada colgada no bloquea la petición", async () => {
  const { client } = cliente(() => new Promise(() => undefined));
  await assert.rejects(() => runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 30 }), RequestTimeoutError);
});

test("un error del proveedor se propaga sin transformarse en dato falso", async () => {
  const { client } = cliente(async () => {
    throw Object.assign(new Error("rate limited"), { status: 429 });
  });
  await assert.rejects(
    () => runOcr(client, { model: "m", image: IMAGEN, timeoutMs: 1_000 }),
    (error: unknown) => (error as { status?: number }).status === 429,
  );
});
