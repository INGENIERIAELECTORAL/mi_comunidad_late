import assert from "node:assert/strict";
import test from "node:test";
import { buildOcrRequest, readOutputText, runOcr, type InteractionsClient } from "@/lib/ocr/gemini";

/**
 * CONTRATO DE CABLE DE LA INTERACTIONS API — documento 03.
 *
 * Estas comprobaciones fijan la forma EXACTA del cuerpo que se manda a Gemini,
 * contrastada el 24-08-2026 contra la documentación oficial y contra las
 * definiciones de tipos publicadas de `@google/genai` 2.18.0:
 *
 *   - las claves del cuerpo son snake_case y viajan tal cual al cable;
 *   - `store` vale `true` POR DEFECTO en Interactions: omitirlo significa que
 *     Google conserva la fotografía de una credencial y sus datos;
 *   - una imagen en línea es `{ type: "image", data, mime_type }`;
 *   - `system_instruction` es un campo de nivel superior y es un string;
 *   - la salida estructurada se pide con `response_format`, no con
 *     `responseMimeType`/`responseSchema`, que son de la API legacy.
 *
 * Si Google cambiara alguna de estas formas, estas pruebas son el sitio donde
 * se ve, y no una llamada en producción con datos reales.
 */

const IMAGEN = { mime: "image/jpeg" as const, base64: "QUJD" };

test("toda petición fija store:false de forma literal", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  assert.equal(request.store, false);
  // No basta con que sea "falsy": el valor tiene que ser el booleano exacto.
  assert.strictEqual(request.store, false);
});

test("la petición usa exclusivamente claves snake_case", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN) as unknown as Record<string, unknown>;
  for (const key of Object.keys(request)) {
    assert.equal(/[A-Z]/.test(key), false, `clave camelCase en el cuerpo: ${key}`);
  }
  for (const key of Object.keys(request.response_format as Record<string, unknown>)) {
    assert.equal(/[A-Z]/.test(key), false, `clave camelCase en response_format: ${key}`);
  }
});

test("los campos de nivel superior son los que documenta Interactions", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN) as unknown as Record<string, unknown>;
  assert.deepEqual(Object.keys(request).sort(), [
    "input",
    "model",
    "response_format",
    "store",
    "system_instruction",
  ]);
  // Campos de la API legacy que NO deben aparecer aquí.
  for (const legacy of ["contents", "config", "generationConfig", "responseMimeType", "responseSchema"]) {
    assert.equal(legacy in request, false, legacy);
  }
});

test("la imagen viaja como parte binaria, nunca dentro del texto del prompt", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  const imagen = request.input.find((part) => part.type === "image");
  assert.ok(imagen);
  assert.deepEqual(imagen, { type: "image", data: "QUJD", mime_type: "image/jpeg" });

  const texto = request.input.filter((part) => part.type === "text");
  for (const parte of texto) assert.equal(parte.text.includes(IMAGEN.base64), false);
  assert.equal(request.system_instruction.includes(IMAGEN.base64), false);
});

test("system_instruction es un string de nivel superior, no un rol dentro de input", () => {
  const request = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  assert.equal(typeof request.system_instruction, "string");
  assert.ok(request.system_instruction.length > 0);
  assert.equal(
    request.input.some((part) => (part as { type: string }).type === "system"),
    false,
  );
});

test("la salida estructurada exige el contrato exacto de cinco claves", () => {
  const { response_format } = buildOcrRequest("gemini-3.6-flash", IMAGEN);
  assert.equal(response_format.type, "text");
  assert.equal(response_format.mime_type, "application/json");
  const schema = response_format.schema as { required: string[]; additionalProperties: boolean };
  assert.deepEqual(schema.required.slice().sort(), [
    "clave_elector",
    "domicilio_ine_texto",
    "nombre_completo",
    "ocr_calidad",
    "seccion",
  ]);
  assert.equal(schema.additionalProperties, false);
});

test("el modelo configurado es el que se envía, sin sustituciones silenciosas", () => {
  assert.equal(buildOcrRequest("gemini-3.6-flash", IMAGEN).model, "gemini-3.6-flash");
  assert.equal(buildOcrRequest("gemini-3.7-flash", IMAGEN).model, "gemini-3.7-flash");
});

/**
 * HALLAZGO N-03 — `output_text` lo calcula el SDK y está declarado opcional.
 */
test("N-03: si output_text no viene, el texto se recupera de steps", async () => {
  const client: InteractionsClient = {
    interactions: {
      create: async () => ({
        steps: [
          { type: "user_input", content: [{ type: "text", text: "no leer esto" }] },
          {
            type: "model_output",
            content: [
              { type: "text", text: '{"nombre_completo":"PERSONA DE PRUEBA",' },
              { type: "text", text: '"domicilio_ine_texto":null,"clave_elector":null,' },
              { type: "text", text: '"seccion":"975","ocr_calidad":"ACEPTABLE"}' },
            ],
          },
        ],
      }),
    },
  };

  const result = await runOcr(client, { model: "gemini-3.6-flash", image: IMAGEN, timeoutMs: 1_000 });
  assert.equal(result.nombre_completo, "PERSONA DE PRUEBA");
  assert.equal(result.seccion, "975");
  assert.equal(result.ocr_calidad, "ACEPTABLE");
});

test("N-03: se lee el ÚLTIMO model_output, no uno anterior", () => {
  const texto = readOutputText({
    steps: [
      { type: "model_output", content: [{ type: "text", text: "respuesta vieja" }] },
      { type: "user_input", content: [{ type: "text", text: "otra pregunta" }] },
      { type: "model_output", content: [{ type: "text", text: "respuesta buena" }] },
    ],
  });
  assert.equal(texto, "respuesta buena");
});

test("N-03: output_text tiene prioridad cuando el SDK lo informa", () => {
  const texto = readOutputText({
    output_text: "del sdk",
    steps: [{ type: "model_output", content: [{ type: "text", text: "de los steps" }] }],
  });
  assert.equal(texto, "del sdk");
});

test("N-03: una respuesta realmente vacía se rechaza en lugar de inventar datos", async () => {
  for (const respuesta of [{}, { output_text: "" }, { output_text: "   " }, { steps: [] }, { steps: [{ type: "model_output", content: [] }] }]) {
    assert.equal(readOutputText(respuesta), null, JSON.stringify(respuesta));
    const client: InteractionsClient = { interactions: { create: async () => respuesta } };
    await assert.rejects(
      () => runOcr(client, { model: "gemini-3.6-flash", image: IMAGEN, timeoutMs: 1_000 }),
      /OCR_EMPTY_RESPONSE/,
    );
  }
});

test("las cinco claves llegan siempre, aunque todas sean nulas", async () => {
  const nulas = '{"nombre_completo":null,"domicilio_ine_texto":null,"clave_elector":null,"seccion":null,"ocr_calidad":null}';
  const client: InteractionsClient = { interactions: { create: async () => ({ output_text: nulas }) } };
  const result = await runOcr(client, { model: "gemini-3.6-flash", image: IMAGEN, timeoutMs: 1_000 });
  assert.deepEqual(Object.keys(result).sort(), [
    "clave_elector",
    "domicilio_ine_texto",
    "nombre_completo",
    "ocr_calidad",
    "seccion",
  ]);
  assert.deepEqual(Object.values(result), [null, null, null, null, null]);
});

test("una clave de más en la respuesta rompe el contrato en lugar de colarse", async () => {
  const extra =
    '{"nombre_completo":null,"domicilio_ine_texto":null,"clave_elector":null,"seccion":null,"ocr_calidad":null,"curp":"INVENTADA"}';
  const client: InteractionsClient = { interactions: { create: async () => ({ output_text: extra }) } };
  await assert.rejects(
    () => runOcr(client, { model: "gemini-3.6-flash", image: IMAGEN, timeoutMs: 1_000 }),
    /OCR_CONTRACT_MISMATCH/,
  );
});

test("el texto de la respuesta jamás aparece en el mensaje de error", async () => {
  const client: InteractionsClient = {
    interactions: { create: async () => ({ output_text: "NOMBRE REAL DE UNA PERSONA, CALLE 123" }) },
  };
  const error = await runOcr(client, { model: "gemini-3.6-flash", image: IMAGEN, timeoutMs: 1_000 }).then(
    () => null,
    (e: Error) => e,
  );
  assert.ok(error);
  assert.equal(error.message, "OCR_INVALID_JSON");
  assert.equal(error.message.includes("CALLE"), false);
});
