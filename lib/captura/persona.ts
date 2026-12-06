import { z } from "zod";
import type { DomicilioEstado, OrigenCaptura } from "@/lib/api/tipos";

/**
 * `persona` es la misma para Promoción y Defensa: la valida `comun.persona_validar`
 * (y en línea `promocion_recibir_captura`) con estas reglas exactas:
 *   nombre_completo  2..200, sin caracteres de control
 *   clave_elector    1..40 (obligatoria, no vacía)
 *   celular          opcional; si llega, normalizable a 10 dígitos
 *   seccion_ine      opcional; 1..10 (texto tal como lo leyó el OCR o la persona)
 *   domicilio_estado PRESENTE | ILEGIBLE | NO_PRESENTE
 *   domicilio        obligatorio (1..400) si PRESENTE; null en los otros dos
 *   origen           OCR | OCR_REVISADO | MANUAL
 *
 * Esta validación es para la persona que captura (foco al primer error, texto
 * claro). La autoridad sigue siendo el servidor.
 */

export type Persona = {
  nombre_completo: string;
  clave_elector: string;
  celular?: string;
  seccion_ine?: string;
  domicilio_estado: DomicilioEstado;
  domicilio: string | null;
  origen: OrigenCaptura;
};

/** Lo que la pantalla edita. Todo texto; nada se infiere. */
export type ValoresPersona = {
  nombre_completo: string;
  clave_elector: string;
  celular: string;
  seccion_ine: string;
  domicilio_estado: DomicilioEstado | "";
  domicilio: string;
  /** Lo que devolvió el OCR antes de que la persona tocara nada; null si manual. */
  ocr_original: Record<string, string | null> | null;
  ocr_calidad: string;
};

export const VALORES_PERSONA_INICIAL: ValoresPersona = {
  nombre_completo: "",
  clave_elector: "",
  celular: "",
  seccion_ine: "",
  domicilio_estado: "",
  domicilio: "",
  ocr_original: null,
  ocr_calidad: "",
};

export const ORDEN_CAMPOS_PERSONA = ["nombre_completo", "clave_elector", "celular", "seccion_ine", "domicilio_estado", "domicilio"] as const;

export const ETIQUETAS_PERSONA: Record<string, string> = {
  nombre_completo: "Nombre completo",
  clave_elector: "Clave de Elector",
  celular: "Celular",
  seccion_ine: "Sección",
  domicilio_estado: "Domicilio",
  domicilio: "Domicilio",
  _form: "Formulario",
  _contexto: "Contexto de captura",
};

const sinControl = (s: string) => !/[\p{Cc}]/u.test(s);
const limpiar = (s: string) => s.replace(/\s+/g, " ").trim();

const personaSchema = z
  .object({
    nombre_completo: z
      .string()
      .transform(limpiar)
      .refine((v) => v.length >= 2 && v.length <= 200, "Escribe el nombre completo (de 2 a 200 letras).")
      .refine(sinControl, "El nombre tiene caracteres no permitidos."),
    clave_elector: z
      .string()
      .transform((v) => v.replace(/\s+/g, "").toUpperCase())
      .refine((v) => v.length >= 1 && v.length <= 40, "La Clave de Elector es obligatoria. Si no se lee, cópiala de la credencial."),
    celular: z
      .string()
      .transform((v) => v.replace(/\D/g, ""))
      .refine((v) => v === "" || v.length === 10, "El celular debe tener 10 dígitos."),
    seccion_ine: z
      .string()
      .transform((v) => v.replace(/\s+/g, ""))
      .refine((v) => v.length <= 10, "La sección debe tener como máximo 10 caracteres."),
    domicilio_estado: z.enum(["PRESENTE", "ILEGIBLE", "NO_PRESENTE"], { message: "Indica si el domicilio se lee, es ilegible o no aparece." }),
    domicilio: z.string().transform(limpiar),
  })
  .superRefine((v, ctx) => {
    if (v.domicilio_estado === "PRESENTE" && (v.domicilio.length < 1 || v.domicilio.length > 400)) {
      ctx.addIssue({ code: "custom", path: ["domicilio"], message: "Escribe el domicilio tal como aparece (hasta 400 caracteres)." });
    }
    if (v.domicilio_estado === "PRESENTE" && !sinControl(v.domicilio)) {
      ctx.addIssue({ code: "custom", path: ["domicilio"], message: "El domicilio tiene caracteres no permitidos." });
    }
  });

export type ResultadoPersona = { ok: true; persona: Persona } | { ok: false; issues: Array<{ path: string; message: string }> };

/**
 * Origen declarado al servidor:
 *   MANUAL         → sin OCR;
 *   OCR            → el OCR llenó y la persona NO cambió ninguno de los 4 campos leídos;
 *   OCR_REVISADO   → el OCR llenó y la persona corrigió algo.
 * El servidor acepta además OCR_CORREGIDO sólo en Defensa; aquí no se usa.
 */
export function origenDe(valores: ValoresPersona): OrigenCaptura {
  const o = valores.ocr_original;
  if (!o) return "MANUAL";
  const igual = (a: string | null | undefined, b: string) => (a ?? "") === b;
  const sinCambios =
    igual(o.nombre_completo, valores.nombre_completo) &&
    igual(o.clave_elector, valores.clave_elector) &&
    igual(o.seccion, valores.seccion_ine) &&
    igual(o.domicilio_ine_texto, valores.domicilio);
  return sinCambios ? "OCR" : "OCR_REVISADO";
}

export function validarPersona(valores: ValoresPersona): ResultadoPersona {
  const r = personaSchema.safeParse(valores);
  if (!r.success) {
    return { ok: false, issues: r.error.issues.map((i) => ({ path: String(i.path[0] ?? "_form"), message: i.message })) };
  }
  const v = r.data;
  const persona: Persona = {
    nombre_completo: v.nombre_completo,
    clave_elector: v.clave_elector,
    domicilio_estado: v.domicilio_estado,
    domicilio: v.domicilio_estado === "PRESENTE" ? v.domicilio : null,
    origen: origenDe(valores),
  };
  if (v.celular) persona.celular = v.celular;
  if (v.seccion_ine) persona.seccion_ine = v.seccion_ine;
  return { ok: true, persona };
}
