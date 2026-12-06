import { z } from "zod";
import type { CalidadDefensa, Inicio, PosicionPlantilla, PosicionPromocion, RolDefensa } from "@/lib/api/tipos";
import { clavePosicion, leerClavePosicion } from "@/lib/promocion/posiciones";
import { numeroSeccion } from "@/lib/territorio/almoloya";

/**
 * Contexto de captura: TODO lo que no es la persona y que la pantalla de OCR o
 * manual no debe decidir. Lo elige la pantalla del módulo (Promoción: sección,
 * vínculo, posición; Defensa: versión, rol, calidad, zona/casilla, vínculo) a
 * partir de catálogos REALES y queda en sessionStorage, por usuario, sin PII:
 * sólo identificadores y etiquetas de catálogo.
 */

const posicionBaseSchema = z.object({
  plantilla_version: z.number().int().min(1),
  posicion_clave: z.string().min(1),
});
const posicionAlmoloyaSchema = posicionBaseSchema.extend({ enlace: z.number().int().positive() });
const posicionPromocionSchema = z.discriminatedUnion("rol", [
  posicionAlmoloyaSchema.extend({ rol: z.literal("ENLACE"), rfv: z.null(), familiar: z.null() }),
  posicionAlmoloyaSchema.extend({ rol: z.literal("RFV"), rfv: z.number().int().positive(), familiar: z.null() }),
  posicionAlmoloyaSchema.extend({ rol: z.literal("FAMILIAR"), rfv: z.number().int().positive(), familiar: z.number().int().positive() }),
]);
const posicionAnteriorSchema = posicionBaseSchema.extend({
  rol: z.string().min(1),
  grupo: z.number().int().nullable(),
  ordinal: z.number().int().nullable(),
});

export const contextoPromocionSchema = z.object({
  modulo: z.literal("PROMOCION"),
  contrato_version: z.string().min(1),
  vinculo: z.object({ id: z.string().uuid(), version: z.number().int(), nombre: z.string() }),
  territorio: z.object({
    /** `comun.version_territorial.version_id` con la que se pidió el catálogo. */
    version_id: z.number().int(),
    seccion_version_id: z.number().int(),
    numero: z.number().int(),
    etiqueta: z.string(),
  }),
  // Los borradores previos se siguen leyendo para que se pueda cambiar su destino.
  posicion: z.union([posicionPromocionSchema, posicionAnteriorSchema]),
});

export const contextoDefensaSchema = z.object({
  modulo: z.literal("DEFENSA"),
  org_version_id: z.number().int(),
  cuenta_id: z.string().uuid().nullable(),
  rol: z.enum(["RG", "RC"]),
  calidad: z.enum(["TITULAR", "SUPLENTE"]),
  zona_uid: z.number().int().nullable(),
  casilla_uid: z.number().int().nullable(),
  etiqueta: z.string(),
  vinculo: z.object({ id: z.string().uuid(), version: z.number().int(), nombre: z.string() }),
});

export const contextoSchema = z.discriminatedUnion("modulo", [contextoPromocionSchema, contextoDefensaSchema]);

export type ContextoPromocion = z.infer<typeof contextoPromocionSchema>;
export type ContextoDefensa = z.infer<typeof contextoDefensaSchema>;
export type ContextoCaptura = ContextoPromocion | ContextoDefensa;

export type { RolDefensa, CalidadDefensa };

/** Texto corto para la cabecera de la pantalla de captura. */
export function describirContexto(c: ContextoCaptura): string {
  if (c.modulo === "PROMOCION") {
    return `Promoción · Sección ${numeroSeccion(c.territorio.numero)} · ${nombrePosicion(c.posicion)} · ${c.vinculo.nombre}`;
  }
  return `Defensa · ${c.rol} ${c.calidad.toLowerCase()} · ${c.etiqueta} · ${c.vinculo.nombre}`;
}

export function nombrePosicion(p: PosicionPromocion | Pick<PosicionPlantilla, "rol" | "grupo" | "ordinal">): string {
  if ("enlace" in p) {
    if (p.rol === "ENLACE") return `Enlace ${p.enlace}`;
    if (p.rol === "RFV") return `RFV ${p.rfv} · Enlace ${p.enlace}`;
    return `Familiar ${p.familiar} · Enlace ${p.enlace} · RFV ${p.rfv}`;
  }
  const base =
    p.rol === "COORDINADOR_GENERAL"
      ? "Coordinador general"
      : p.rol === "COORDINADOR_GRUPO"
        ? "Coordinador de grupo"
        : p.rol === "PROMOVIDO"
          ? "Promovido"
          : p.rol.replaceAll("_", " ").toLowerCase();
  const grupo = p.grupo !== null ? ` G${p.grupo}` : "";
  const ordinal = p.ordinal !== null ? ` #${p.ordinal}` : "";
  return `${base}${grupo}${ordinal}`;
}

// ------------------------------------------------------------------
// Vigencia y comparación
// ------------------------------------------------------------------

/**
 * ¿Sigue siendo válido este contexto frente a lo que `captura_inicio` dice
 * HOY? Un borrador de ayer puede traer una plantilla, un contrato o una
 * versión territorial que ya no acepta recepción. No se envía nada con un
 * contexto caduco: se informa y se exige volver a elegir.
 */
export function problemasDeVigencia(c: ContextoCaptura, inicio: Inicio, defensa?: { orgVersionActiva: number | null }): string[] {
  const p: string[] = [];
  if (c.modulo === "PROMOCION") {
    if (inicio.promocion.contrato_version !== c.contrato_version) p.push("la versión del contrato de Promoción cambió");
    const plantillas = inicio.promocion.plantillas_aceptadas ?? [];
    if (!plantillas.includes(c.posicion.plantilla_version)) p.push("la plantilla de posiciones ya no está vigente");
    if (!inicio.territorio.aceptadas.some((v) => v.version_id === c.territorio.version_id)) p.push("la versión del territorio ya no acepta capturas");
    if (!inicio.permisos.some((x) => x.modulo === "PROMOCION" && x.accion === "CAPTURAR")) p.push("tu cuenta ya no tiene permiso de captura en Promoción");
    if (inicio.promocion.modelo === "ALMOLOYA_V1") {
      const meta = inicio.promocion.metas.find((m) => m.seccion_version_id === c.territorio.seccion_version_id && m.seccion === c.territorio.numero);
      const posicion = c.posicion;
      if (!meta || !("enlace" in posicion) || clavePosicion(meta.seccion_version_id, posicion) !== posicion.posicion_clave
        || leerClavePosicion(posicion.posicion_clave, meta.seccion_version_id, meta) === null) p.push("el puesto ya no corresponde a la estructura de la sección");
    }
  } else {
    if (!inicio.permisos.some((x) => x.modulo === "DEFENSA" && x.accion === "CAPTURAR")) p.push("tu cuenta ya no tiene permiso de captura en Defensa");
    // La versión organizativa se comprueba cuando se conoce la activa; sin señal
    // no se bloquea aquí (el servidor rechaza con CONTEXTO_INVALIDO si no es ACTIVA/RETIRADA).
    if (defensa && defensa.orgVersionActiva !== null && defensa.orgVersionActiva !== c.org_version_id) p.push("la versión organizativa de Defensa cambió");
  }
  return p;
}

/** Igualdad de contexto por valor (sin etiquetas): decide si un borrador cambió de destino. */
export function mismoContexto(a: ContextoCaptura, b: ContextoCaptura): boolean {
  if (a.modulo !== b.modulo) return false;
  if (a.modulo === "PROMOCION" && b.modulo === "PROMOCION") {
    return (
      a.contrato_version === b.contrato_version &&
      a.vinculo.id === b.vinculo.id &&
      a.vinculo.version === b.vinculo.version &&
      a.territorio.version_id === b.territorio.version_id &&
      a.territorio.seccion_version_id === b.territorio.seccion_version_id &&
      a.posicion.plantilla_version === b.posicion.plantilla_version &&
      a.posicion.posicion_clave === b.posicion.posicion_clave
    );
  }
  if (a.modulo === "DEFENSA" && b.modulo === "DEFENSA") {
    return (
      a.org_version_id === b.org_version_id &&
      a.cuenta_id === b.cuenta_id &&
      a.rol === b.rol &&
      a.calidad === b.calidad &&
      a.zona_uid === b.zona_uid &&
      a.casilla_uid === b.casilla_uid &&
      a.vinculo.id === b.vinculo.id &&
      a.vinculo.version === b.vinculo.version
    );
  }
  return false;
}

// ------------------------------------------------------------------
// Persistencia por usuario (sessionStorage: muere con la pestaña)
// ------------------------------------------------------------------

const clave = (userId: string) => `ldp:contexto:${userId}`;

export function leerContexto(userId: string): ContextoCaptura | null {
  try {
    const crudo = sessionStorage.getItem(clave(userId));
    if (!crudo) return null;
    const r = contextoSchema.safeParse(JSON.parse(crudo));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export function guardarContexto(userId: string, contexto: ContextoCaptura): boolean {
  try {
    sessionStorage.setItem(clave(userId), JSON.stringify(contexto));
    return true;
  } catch {
    return false;
  }
}

export function borrarContexto(userId: string) {
  try {
    sessionStorage.removeItem(clave(userId));
  } catch {
    /* sin almacenamiento de sesión: no hay nada que borrar */
  }
}
