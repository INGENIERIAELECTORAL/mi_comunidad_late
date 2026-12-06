import { z } from "zod";

export const ocrQualitySchema = z.enum(["EXCELENTE", "ACEPTABLE", "ILEGIBLE"]);

/**
 * Contrato OCR exacto: las cinco claves existen siempre; cualquiera puede ser null.
 * Gemini transcribe, no completa ni infiere. Todo pasa por revisión humana.
 */
export const ocrResultSchema = z
  .object({
    nombre_completo: z.string().max(200).nullable(),
    domicilio_ine_texto: z.string().max(350).nullable(),
    clave_elector: z.string().max(40).nullable(),
    seccion: z.string().max(30).nullable(),
    ocr_calidad: ocrQualitySchema.nullable(),
  })
  .strict();

export type OcrResult = z.infer<typeof ocrResultSchema>;

const nullable = (type: "string") => ({ anyOf: [{ type }, { type: "null" }] });

export const OCR_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    nombre_completo: nullable("string"),
    domicilio_ine_texto: nullable("string"),
    clave_elector: nullable("string"),
    seccion: nullable("string"),
    ocr_calidad: {
      anyOf: [{ type: "string", enum: ["EXCELENTE", "ACEPTABLE", "ILEGIBLE"] }, { type: "null" }],
    },
  },
  required: ["nombre_completo", "domicilio_ine_texto", "clave_elector", "seccion", "ocr_calidad"],
} as const;

/** Normalización conservadora: limpia espacios, nunca inventa caracteres. */
export function normalizeOcrResult(result: OcrResult): OcrResult {
  const clean = (value: string | null, max: number) => {
    if (value === null) return null;
    const trimmed = value.replace(/\s+/g, " ").trim();
    return trimmed === "" ? null : trimmed.slice(0, max);
  };
  return {
    nombre_completo: clean(result.nombre_completo, 200),
    domicilio_ine_texto: clean(result.domicilio_ine_texto, 350),
    clave_elector: clean(result.clave_elector, 40)?.toUpperCase().replace(/\s/g, "") ?? null,
    seccion: clean(result.seccion, 30)?.replace(/\s/g, "") ?? null,
    ocr_calidad: result.ocr_calidad,
  };
}
