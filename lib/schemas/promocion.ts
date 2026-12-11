import { z } from "zod";
import type { AvanceResumenPromocion, FilaOcupacion, SeccionEstadoPromocion } from "@/lib/api/tipos";

const cuenta = z.number().int().nonnegative();
const id = z.number().int().positive();

export const metasPromocionSchema = z.object({
  enlaces: id,
  enlaces_permitidos: z.array(id).min(1).max(1000).optional(),
  rfv: id,
  familiares_minimos: id,
});

export function metasConsistentes({ enlaces, rfv, familiares_minimos, enlaces_permitidos }: z.infer<typeof metasPromocionSchema>): boolean {
  return rfv % enlaces === 0 && familiares_minimos % rfv === 0
    && (enlaces_permitidos === undefined
      || (enlaces_permitidos.length === enlaces && new Set(enlaces_permitidos).size === enlaces));
}

const resumenSchema = z.object({
  metas: metasPromocionSchema.refine(metasConsistentes),
  enlaces_cubiertos: cuenta,
  rfv_cubiertos: cuenta,
  familiares_cubiertos: cuenta,
  familiares_cobertura_minima: cuenta,
  rfv_con_minimo_familiares: cuenta,
  posiciones_previstas: cuenta,
  posiciones_cubiertas: cuenta,
  candidaturas_provisionales: cuenta,
  excedentes: cuenta,
  retenidas: cuenta,
  bajas: cuenta,
  capturas_recibidas: cuenta,
});

const territorioSchema = z.object({
  seccion_version_id: id,
  numero: id,
  municipio_clave: id,
  distrito_local: id,
});

const avanceVivoSchema = z.object({
  ok: z.literal(true),
  modelo: z.literal("ALMOLOYA_V1"),
  generado_en: z.string(),
  fuente: z.literal("EN_VIVO"),
  plantilla_version: id,
});

export const seccionEstadoSchema = avanceVivoSchema.extend({
  seccion: territorioSchema.extend({ version_id: id }),
  resumen: resumenSchema,
  ocupacion: z.array(z.tuple([z.string(), cuenta, cuenta, cuenta])),
  columnas_ocupacion: z.tuple([z.literal("posicion_clave"), z.literal("provisionales"), z.literal("excedentes"), z.literal("retenidas")]),
});

export function parseSeccionEstado(cuerpo: unknown): SeccionEstadoPromocion | null {
  const r = seccionEstadoSchema.safeParse(cuerpo);
  if (!r.success) return null;
  const { ok: _ok, ...resto } = r.data;
  void _ok;
  return resto;
}

export const avanceResumenSchema = avanceVivoSchema.extend({
  plantilla_version: id.nullable(),
  desglose: z.enum(["TOTAL", "MUNICIPIO", "DISTRITO_LOCAL"]),
  secciones: z.array(territorioSchema.extend({ resumen: resumenSchema })),
  total: z.object({
    enlaces_meta: cuenta,
    rfv_meta: cuenta,
    familiares_meta: cuenta,
    enlaces: cuenta,
    rfv: cuenta,
    familiares: cuenta,
    familiares_cobertura: cuenta,
    rfv_con_minimo: cuenta,
    previstas: cuenta,
    cubiertas: cuenta,
    candidaturas: cuenta,
    excedentes: cuenta,
    retenidas: cuenta,
  }),
  porcentaje: z.number().min(0).max(100).nullable(),
  zona_horaria: z.string().min(1),
});

export function parseAvanceResumen(cuerpo: unknown): AvanceResumenPromocion | null {
  const r = avanceResumenSchema.safeParse(cuerpo);
  if (!r.success) return null;
  const { ok: _ok, ...resto } = r.data;
  void _ok;
  return resto;
}

export function estadoPosicion(fila: FilaOcupacion | undefined, cupo = 2) {
  const provisionales = fila?.[1] ?? 0;
  return {
    provisionales,
    excedentes: fila?.[2] ?? 0,
    retenidas: fila?.[3] ?? 0,
    cubierta: provisionales > 0,
    llena: provisionales >= cupo,
  };
}
