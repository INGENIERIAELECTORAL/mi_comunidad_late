import type { SolicitudDefensa, SolicitudPromocion } from "@/lib/api/tipos";
import type { ContextoDefensa, ContextoPromocion } from "@/lib/captura/contexto";
import type { Persona } from "@/lib/captura/persona";

/**
 * Adaptadores: de (contexto + persona + captura_id) al JSON EXACTO que acepta
 * cada RPC de recepción. Son funciones puras y deterministas: el mismo
 * borrador produce siempre el mismo cuerpo, que es lo que hace útil la
 * idempotencia por `captura_id` del servidor.
 *
 * Nada del JSON del OCR viaja aquí tal cual: la persona ya pasó por revisión
 * humana y `validarPersona`.
 */

export const DISPOSITIVO_MAX = 64;

/** Identificador de dispositivo sin datos personales (modelo/navegador abreviado). */
export function dispositivoDeclarado(userAgent: string | undefined): string {
  const ua = (userAgent ?? "").replace(/[\p{Cc}]/gu, "");
  const movil = /Android|iPhone|iPad/i.exec(ua)?.[0] ?? "web";
  const nav = /(Chrome|Safari|Firefox|SamsungBrowser|Edg)\/[\d.]+/.exec(ua)?.[0] ?? "";
  return `${movil} ${nav}`.trim().slice(0, DISPOSITIVO_MAX) || "web";
}

export function construirSolicitudPromocion(
  contexto: ContextoPromocion,
  persona: Persona,
  capturaId: string,
  clienteCreadoEn: string,
  dispositivo: string,
): SolicitudPromocion {
  const { posicion_clave: _clave, ...posicion } = contexto.posicion;
  void _clave;
  const solicitud: SolicitudPromocion = {
    contrato_version: contexto.contrato_version,
    captura_id: capturaId,
    modulo: "PROMOCION",
    vinculo: { id: contexto.vinculo.id, version: contexto.vinculo.version },
    territorio: { seccion_version_id: contexto.territorio.seccion_version_id },
    posicion,
    persona: { ...persona },
    cliente_creado_en: clienteCreadoEn,
    transporte: { dispositivo: dispositivo.slice(0, DISPOSITIVO_MAX) },
  };
  return solicitud;
}

export function construirSolicitudDefensa(contexto: ContextoDefensa, persona: Persona, capturaId: string): SolicitudDefensa {
  const solicitud: SolicitudDefensa = {
    contrato: "DEFENSA_RECEPCION_V1",
    modulo: "DEFENSA",
    captura_id: capturaId,
    rol: contexto.rol,
    calidad: contexto.calidad,
    org_version_id: contexto.org_version_id,
    vinculo_id: contexto.vinculo.id,
    vinculo_version: contexto.vinculo.version,
    persona: { ...persona },
  };
  if (contexto.cuenta_id) solicitud.cuenta_id = contexto.cuenta_id;
  // RG: zona y NUNCA casilla. RC: casilla operable (el servidor deduce la zona).
  if (contexto.rol === "RG") {
    if (contexto.zona_uid !== null) solicitud.zona_uid = contexto.zona_uid;
  } else if (contexto.casilla_uid !== null) {
    solicitud.casilla_uid = contexto.casilla_uid;
  }
  return solicitud;
}

/** Tamaño en bytes del JSON tal como viajará (límite Defensa: 32 KiB; Promoción: `max_bytes_solicitud`). */
export function bytesJson(valor: unknown): number {
  return new TextEncoder().encode(JSON.stringify(valor)).byteLength;
}
