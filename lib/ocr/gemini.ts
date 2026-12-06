import { withDeadline } from "@/lib/net/http";
import { normalizeOcrResult, ocrResultSchema, OCR_JSON_SCHEMA, type OcrResult } from "@/lib/schemas/ocr";

/**
 * Envoltura del SDK de Gemini para OCR de INE/IFE.
 *
 * CRÍTICO B-01: `store: false` es obligatorio y se fija AQUÍ, en un único
 * punto, para que ninguna ruta pueda olvidarlo. La prueba automatizada
 * `tests/ocr-gemini.test.ts` verifica el parámetro en la petición real que se
 * construye, y `scripts/audit-architecture.mjs` impide que se llame al SDK
 * desde fuera de este módulo.
 */
export const OCR_INSTRUCTION = [
  "Actúa exclusivamente como OCR de credenciales para votar INE/IFE mexicanas.",
  "Transcribe únicamente lo que sea legible en la imagen.",
  "No inventes, no completes y no infieras caracteres faltantes.",
  "No conviertas una sección histórica en una sección actual.",
  "Devuelve exactamente el contrato estructurado solicitado.",
  "Para ocr_calidad usa únicamente EXCELENTE, ACEPTABLE o ILEGIBLE.",
  "Si un dato no puede leerse con certeza suficiente, devuelve null.",
].join("\n");

export type OcrImage = { mime: "image/jpeg" | "image/png"; base64: string };

export type InteractionRequest = {
  model: string;
  store: false;
  system_instruction: string;
  input: Array<{ type: "text"; text: string } | { type: "image"; data: string; mime_type: string }>;
  response_format: { type: "text"; mime_type: "application/json"; schema: Record<string, unknown> };
};

/**
 * Forma mínima de la respuesta de Interactions que este módulo necesita.
 *
 * `output_text` lo AÑADE el SDK concatenando el último `model_output`; no lo
 * devuelve el servidor y está declarado como opcional. Por eso se declara
 * también `steps`, para poder leer el texto si el atajo del SDK no viniera
 * informado (hallazgo N-03).
 */
export type InteractionStep = {
  type?: string | undefined;
  content?: Array<{ type?: string | undefined; text?: string | undefined }> | undefined;
};

export type InteractionResponse = {
  output_text?: string | undefined;
  steps?: InteractionStep[] | undefined;
};

export type InteractionsClient = {
  interactions: { create(request: InteractionRequest): Promise<InteractionResponse> };
};

/**
 * Respaldo documentado: recorrer `steps` hacia atrás y concatenar el texto del
 * último bloque `model_output`. Nunca se registra el resultado: contiene datos
 * de la credencial.
 */
export function readOutputText(interaction: InteractionResponse): string | null {
  if (typeof interaction.output_text === "string" && interaction.output_text.trim() !== "") {
    return interaction.output_text;
  }
  const steps = interaction.steps;
  if (!Array.isArray(steps)) return null;

  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (!step || step.type !== "model_output") continue;
    const parts = Array.isArray(step.content) ? step.content : [];
    const text = parts
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text as string)
      .join("");
    if (text.trim() !== "") return text;
  }
  return null;
}

export function buildOcrRequest(model: string, image: OcrImage): InteractionRequest {
  return {
    model,
    // NO NEGOCIABLE: el proveedor no debe conservar petición ni respuesta.
    store: false,
    system_instruction: OCR_INSTRUCTION,
    input: [{ type: "image", data: image.base64, mime_type: image.mime }],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: OCR_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
  };
}

export class OcrInvalidResponseError extends Error {
  override readonly name = "OcrInvalidResponseError";
}

export async function runOcr(
  client: InteractionsClient,
  params: { model: string; image: OcrImage; timeoutMs: number },
): Promise<OcrResult> {
  const request = buildOcrRequest(params.model, params.image);
  const interaction = await withDeadline(client.interactions.create(request), params.timeoutMs);

  const text = readOutputText(interaction);
  if (text === null) {
    throw new OcrInvalidResponseError("OCR_EMPTY_RESPONSE");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // Nunca se registra el texto: puede contener datos de la credencial.
    throw new OcrInvalidResponseError("OCR_INVALID_JSON");
  }

  const parsed = ocrResultSchema.safeParse(raw);
  if (!parsed.success) throw new OcrInvalidResponseError("OCR_CONTRACT_MISMATCH");
  return normalizeOcrResult(parsed.data);
}
