import { z } from "zod";

/**
 * Validadores de las RPC de lectura de `defensa_api`, transcritos del SQL
 * instalado. Todas las respuestas son ANÓNIMAS: conteos, nunca personas.
 */
const entero = z.coerce.number().int();
const enteroNull = z.coerce.number().int().nullable();

/** get_catalogo_version(): versión organizativa activa + reglas de cupo aprobadas. */
export const catalogoVersionSchema = z.object({
  org_version_id: entero,
  codigo: z.string(),
  version_territorial_id: entero,
  activada_en: z.string(),
  territorio_compatible: z.boolean(),
  reglas: z
    .object({
      regla_version_id: entero,
      codigo: z.string(),
      cupos: z.array(
        z.object({
          rol: z.enum(["RG", "RC"]),
          tipo_casilla: z.string().nullable(),
          calidad: z.enum(["TITULAR", "SUPLENTE"]),
          espacios: entero,
          candidaturas_por_espacio: entero,
        }),
      ),
    })
    .nullable(),
});
export type CatalogoVersionDefensa = z.infer<typeof catalogoVersionSchema>;

/**
 * Indicadores de avance (`defensa._indicadores`): conteos de avances_zona /
 * avances_seccion más derivados. En ámbito parcial (`parcial:true`) sólo hay
 * rc_*; rg_* no existe. `null` cuando el worker aún no calculó nada.
 */
export const indicadoresSchema = z
  .object({
    parcial: z.boolean().optional(),
    rg_recibidas: entero.optional(),
    rg_asignaciones: entero.optional(),
    rg_confirmadas: entero.optional(),
    rg_excedentes: entero.optional(),
    rg_pendientes: entero.optional(),
    rg_espacios: enteroNull.optional(),
    rg_espacios_cubiertos: entero.optional(),
    rg_disponibles: enteroNull.optional(),
    rg_porcentaje: z.coerce.number().nullable().optional(),
    rc_recibidas: entero.optional(),
    rc_asignaciones: entero.optional(),
    rc_confirmadas: entero.optional(),
    rc_excedentes: entero.optional(),
    rc_pendientes: entero.optional(),
    rc_espacios: enteroNull.optional(),
    rc_espacios_cubiertos: entero.optional(),
    rc_disponibles: enteroNull.optional(),
    rc_porcentaje: z.coerce.number().nullable().optional(),
    casillas_operables: entero.optional(),
    rc_casillas_cubiertas: entero.optional(),
    actualizado_en: z.string().nullable().optional(),
  })
  .nullable();
export type Indicadores = z.infer<typeof indicadoresSchema>;

/** get_zonas(...): página de zonas RG con avance (completo o parcial) y cursor. */
export const zonasPaginaSchema = z.object({
  org_version_id: entero,
  zonas: z.array(
    z.object({
      zona_uid: entero,
      clave_rg: z.string(),
      etiqueta: z.string().nullable(),
      avance: indicadoresSchema,
      pendiente_refresco: z.boolean(),
    }),
  ),
  siguiente: z.string().nullable(),
  /** {estado_asignacion: n} de RC no asignadas en el ámbito; null si no hay. */
  pendientes_rc_ambito: z.record(z.string(), entero).nullable(),
});
export type ZonasPagina = z.infer<typeof zonasPaginaSchema>;
export type ZonaResumen = ZonasPagina["zonas"][number];

/** get_zona_detalle(...): zona, secciones autorizadas y casillas operables con cupos. */
export const casillaDetalleSchema = z.object({
  casilla_uid: entero,
  etiqueta: z.string(),
  tipo: z.string(),
  /** titular + suplente según reglas; null si falta alguna regla para ese tipo. */
  espacios: enteroNull,
  /** Espacios (calidad, ordinal) con asignación no cerrada. */
  ocupados: entero,
  confirmados: entero,
});
export const zonaDetalleSchema = z.object({
  org_version_id: entero,
  zona: z.object({ zona_uid: entero, clave_rg: z.string(), etiqueta: z.string().nullable(), distrito_local: entero }),
  ambito_completo: z.boolean(),
  avance: indicadoresSchema,
  pendiente_refresco: z.boolean(),
  secciones: z.array(
    z.object({
      seccion_id: entero,
      seccion: entero,
      municipio_ine: entero,
      avance: indicadoresSchema,
      casillas: z.array(casillaDetalleSchema),
    }),
  ),
});
export type ZonaDetalle = z.infer<typeof zonaDetalleSchema>;
export type CasillaDetalle = z.infer<typeof casillaDetalleSchema>;

/** get_catalogo_segmento(...): zonas con secciones y casillas del ámbito (sin avances). */
export const catalogoSegmentoSchema = z.object({
  org_version_id: entero,
  distrito_local: entero,
  zonas: z.array(
    z.object({
      zona_uid: entero,
      clave_rg: z.string(),
      etiqueta: z.string().nullable(),
      secciones: z.array(z.object({ seccion_id: entero, seccion: entero, municipio_ine: entero })).nullable(),
      casillas: z.array(z.object({ casilla_uid: entero, seccion_id: entero, etiqueta: z.string(), tipo: z.string() })),
    }),
  ),
});
export type CatalogoSegmento = z.infer<typeof catalogoSegmentoSchema>;

const parse =
  <T>(schema: z.ZodType<T>) =>
  (cuerpo: unknown): T | null => {
    const r = schema.safeParse(cuerpo);
    return r.success ? r.data : null;
  };

export const parseCatalogoVersion = parse(catalogoVersionSchema);
export const parseZonasPagina = parse(zonasPaginaSchema);
export const parseZonaDetalle = parse(zonaDetalleSchema);
export const parseCatalogoSegmento = parse(catalogoSegmentoSchema);

/** Cupo de una calidad concreta para un rol/tipo, según las reglas aprobadas. */
export function cupoDe(catalogo: CatalogoVersionDefensa | null, rol: "RG" | "RC", calidad: "TITULAR" | "SUPLENTE", tipoCasilla: string | null): { espacios: number; candidaturasPorEspacio: number } | null {
  const cupos = catalogo?.reglas?.cupos ?? [];
  const aplicables = cupos.filter((c) => c.rol === rol && c.calidad === calidad);
  const exacta = rol === "RC" && tipoCasilla !== null ? aplicables.find((c) => c.tipo_casilla === tipoCasilla) : undefined;
  const generica = aplicables.find((c) => c.tipo_casilla === "*") ?? aplicables.find((c) => c.tipo_casilla === null);
  const r = exacta ?? generica;
  return r ? { espacios: r.espacios, candidaturasPorEspacio: r.candidaturas_por_espacio } : null;
}
