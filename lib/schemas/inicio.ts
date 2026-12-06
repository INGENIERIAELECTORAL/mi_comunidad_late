import { z } from "zod";
import type { Inicio } from "@/lib/api/tipos";
import { metasConsistentes, metasPromocionSchema } from "@/lib/schemas/promocion";

/**
 * Validador del cuerpo de `public.captura_inicio()`.
 *
 * Transcribe el `jsonb_build_object` instalado. Es deliberadamente estricto en
 * lo que la UI necesita para decidir (cuenta, permisos, territorio, plantilla)
 * y tolerante en lo que sólo se muestra (límites, hora). Un cuerpo que no pase
 * aquí NO se usa: la pantalla lo dice y ofrece reintentar.
 */

const permisoSchema = z.object({
  modulo: z.enum(["PROMOCION", "DEFENSA"]),
  accion: z.enum(["CAPTURAR", "CONSULTAR"]),
  alcance_tipo: z.enum(["ENTIDAD", "MUNICIPIO", "DISTRITO_LOCAL"]),
  entidad: z.number().int(),
  alcance_ref: z.number().int().nullable(),
  ambito_legado_id: z.number().int().nullable().optional().default(null),
});

const posicionSchema = z.object({
  posicion_clave: z.string().min(1),
  rol: z.string().min(1),
  grupo: z.number().int().nullable(),
  ordinal: z.number().int().nullable(),
});

const plantillaSchema = z.object({
  contrato_version: z.string().nullable(),
  plantilla_activa: z.number().int().min(1).nullable(),
  plantillas_aceptadas: z.array(z.number().int().min(1)).nullable(),
  posiciones: z.array(posicionSchema).nullable(),
});

const promocionSchema = z.union([
  plantillaSchema.extend({
    posiciones: z.tuple([]),
    modelo: z.literal("ALMOLOYA_V1"),
    roles: z.tuple([z.literal("ENLACE"), z.literal("RFV"), z.literal("FAMILIAR")]),
    candidaturas_por_puesto: z.literal(2),
    metas: z.array(metasPromocionSchema.extend({ seccion_version_id: z.number().int().positive(), seccion: z.number().int().positive() }).refine(metasConsistentes)),
  }),
  plantillaSchema.extend({
    modelo: z.undefined().optional(),
    roles: z.undefined().optional(),
    candidaturas_por_puesto: z.undefined().optional(),
    metas: z.undefined().optional(),
  }).refine((p) => p.contrato_version !== "PROMOCION-ALMOLOYA-1"),
]);

export const inicioSchema = z.object({
  ok: z.literal(true),
  hora_servidor: z.string(),
  cuenta: z.object({ cuenta_id: z.string().uuid(), nombre_visible: z.string() }),
  permisos: z.array(permisoSchema),
  territorio: z.object({
    activa: z.object({ version_id: z.number().int(), codigo: z.string(), entidad: z.number().int() }).nullable(),
    aceptadas: z.array(z.object({ version_id: z.number().int(), codigo: z.string(), estado: z.string() })),
  }),
  promocion: promocionSchema,
  vinculos_version: z.number().int(),
  limites: z.object({
    max_bytes_solicitud: z.number().int().nullable(),
    foto_max_bytes: z.number().int().nullable(),
    // jsonb de comun.cfg: se exige arreglo de cadenas; otra forma se rechaza.
    foto_mime_permitidos: z.array(z.string()).nullable().transform((v) => v ?? []),
    max_ids_estado: z.number().int().nullable(),
  }),
});

export function parseInicio(cuerpo: unknown): Inicio | null {
  const r = inicioSchema.safeParse(cuerpo);
  if (!r.success) return null;
  const { ok: _ok, ...resto } = r.data;
  void _ok;
  return resto as Inicio;
}
