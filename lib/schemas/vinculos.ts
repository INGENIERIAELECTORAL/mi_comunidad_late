import { z } from "zod";
import type { VinculoEstado, VinculoGuardado, VinculosSnapshot } from "@/lib/api/tipos";

/**
 * Validadores estrictos de las tres RPC de vínculos, transcritos del SQL
 * instalado. Un cuerpo incompleto o con tipos distintos es RESPUESTA_INVALIDA
 * y NUNCA entra al catálogo.
 *
 * captura_vinculos_snapshot:
 *   {ok, version, sin_cambios:true}
 *   {ok, version, sin_cambios:false, vinculos:[[uuid, nombre, telefono|null, activo, version]...], columnas}
 * captura_vinculo_guardar: {ok, vinculo_id, version, activo, catalogo_version, cambio: ALTA|EDICION|SIN_CAMBIOS}
 * captura_vinculo_estado:  {ok, vinculo_id, version, activo, catalogo_version, cambio: REACTIVACION|DESACTIVACION|SIN_CAMBIOS}
 */
const entero = z.number().int();

const filaVinculo = z.tuple([z.string().uuid(), z.string(), z.string().nullable(), z.boolean(), entero]);

export const snapshotSchema = z.discriminatedUnion("sin_cambios", [
  z.object({ ok: z.literal(true), version: entero, sin_cambios: z.literal(true) }),
  z.object({
    ok: z.literal(true),
    version: entero,
    sin_cambios: z.literal(false),
    vinculos: z.array(filaVinculo),
    columnas: z.tuple([z.literal("vinculo_id"), z.literal("nombre_completo"), z.literal("telefono"), z.literal("activo"), z.literal("version")]),
  }),
]);

export function parseSnapshot(cuerpo: unknown): VinculosSnapshot | null {
  const r = snapshotSchema.safeParse(cuerpo);
  if (!r.success) return null;
  const { ok: _ok, ...resto } = r.data;
  void _ok;
  return resto as VinculosSnapshot;
}

const escrituraBase = { ok: z.literal(true), vinculo_id: z.string().uuid(), version: entero.min(1), activo: z.boolean(), catalogo_version: entero.min(0) };

export const guardadoSchema = z.object({ ...escrituraBase, cambio: z.enum(["ALTA", "EDICION", "SIN_CAMBIOS"]) });
export const estadoSchema = z.object({ ...escrituraBase, cambio: z.enum(["REACTIVACION", "DESACTIVACION", "SIN_CAMBIOS"]) });

export function parseGuardado(cuerpo: unknown): VinculoGuardado | null {
  const r = guardadoSchema.safeParse(cuerpo);
  if (!r.success) return null;
  const { ok: _ok, ...resto } = r.data;
  void _ok;
  return resto;
}

export function parseEstado(cuerpo: unknown): VinculoEstado | null {
  const r = estadoSchema.safeParse(cuerpo);
  if (!r.success) return null;
  const { ok: _ok, ...resto } = r.data;
  void _ok;
  return resto;
}
