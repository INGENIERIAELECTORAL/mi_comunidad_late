import { isCaptureId } from "@/lib/domain/capture-id";
import type { AcuseResumen } from "@/lib/queue/types";

/**
 * ACUSE ESTRICTO DE PROMOCIÓN.
 *
 * Fuente: `promocion.ack(captura_id, recuperada)` (cuerpo que devuelve
 * `promocion_recibir_captura` en éxito y cada elemento de
 * `captura_estado(...).capturas`). Campos que SÍ construye el SQL:
 *   ok, codigo, captura_id, estado_recepcion, recibida_en, hora_servidor,
 *   contrato_version, recuperada, candidatura{estado,slot,posicion_clave,plantilla_version}, fotos[]
 *
 * Un borrador sólo pasa a GUARDADA si el acuse trae `captura_id` igual al
 * esperado y un `estado_recepcion` de texto. Todo lo demás es ambiguo y se
 * conserva el borrador. Este parser NO sirve para Defensa.
 */
export type VeredictoAcuse = { outcome: "CONFIRMADO"; acuse: AcuseResumen } | { outcome: "AMBIGUO"; reason: string };

export function parseAcusePromocion(cuerpo: unknown, capturaIdEsperado: string): VeredictoAcuse {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) return { outcome: "AMBIGUO", reason: "NO_OBJETO" };
  const a = cuerpo as Record<string, unknown>;
  if ("ok" in a && a.ok !== true) return { outcome: "AMBIGUO", reason: "OK_NO_TRUE" };
  if (!isCaptureId(a.captura_id)) return { outcome: "AMBIGUO", reason: "ID_INVALIDO" };
  if (a.captura_id.toLowerCase() !== capturaIdEsperado.toLowerCase()) return { outcome: "AMBIGUO", reason: "ID_DISTINTO" };
  if (typeof a.estado_recepcion !== "string" || a.estado_recepcion === "") return { outcome: "AMBIGUO", reason: "SIN_ESTADO_RECEPCION" };

  const cand = typeof a.candidatura === "object" && a.candidatura !== null ? (a.candidatura as Record<string, unknown>) : null;
  return {
    outcome: "CONFIRMADO",
    acuse: {
      modulo: "PROMOCION",
      recepcion: a.estado_recepcion,
      asignacion: cand && typeof cand.estado === "string" ? cand.estado : null,
      recibidaEn: typeof a.recibida_en === "string" ? a.recibida_en : null,
    },
  };
}

/** Busca el acuse de `capturaId` dentro de `captura_estado(...).capturas`. */
export function buscarAcusePromocion(capturas: unknown, capturaId: string): VeredictoAcuse | null {
  if (!Array.isArray(capturas)) return { outcome: "AMBIGUO", reason: "CAPTURAS_NO_ARREGLO" };
  const fila = capturas.find(
    (c) => typeof c === "object" && c !== null && typeof (c as { captura_id?: unknown }).captura_id === "string" && (c as { captura_id: string }).captura_id.toLowerCase() === capturaId.toLowerCase(),
  );
  if (!fila) return null;
  return parseAcusePromocion(fila, capturaId);
}
