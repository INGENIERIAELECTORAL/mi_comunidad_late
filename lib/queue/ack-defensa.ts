import { isCaptureId } from "@/lib/domain/capture-id";
import type { VeredictoAcuse } from "@/lib/queue/ack-promocion";

/**
 * ACUSE ESTRICTO DE DEFENSA.
 *
 * `recibir_captura` devuelve `defensa._resumen_captura(id) || {recepcion: NUEVA|REPETIDA, ...}`;
 * `estado_capturas` devuelve un ARREGLO de `defensa._acuse_minimo`:
 *   captura_id, estado_asignacion, foto, version_obsoleta, recibida_en
 * (sólo capturas de los últimos 30 días; máx. 100 ids por consulta).
 *
 * Se exige `captura_id` igual al esperado y, en recepción, `recepcion` ∈
 * {NUEVA, REPETIDA}. Para la consulta basta la presencia de la fila con el id.
 * Este parser NO sirve para Promoción.
 */
export function parseRecepcionDefensa(cuerpo: unknown, capturaIdEsperado: string): VeredictoAcuse {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) return { outcome: "AMBIGUO", reason: "NO_OBJETO" };
  const a = cuerpo as Record<string, unknown>;
  if (!isCaptureId(a.captura_id)) return { outcome: "AMBIGUO", reason: "ID_INVALIDO" };
  if (a.captura_id.toLowerCase() !== capturaIdEsperado.toLowerCase()) return { outcome: "AMBIGUO", reason: "ID_DISTINTO" };
  if (a.recepcion !== "NUEVA" && a.recepcion !== "REPETIDA") return { outcome: "AMBIGUO", reason: "RECEPCION_DESCONOCIDA" };
  return {
    outcome: "CONFIRMADO",
    acuse: {
      modulo: "DEFENSA",
      recepcion: a.recepcion,
      asignacion: typeof a.estado_asignacion === "string" ? a.estado_asignacion : null,
      recibidaEn: typeof a.recibida_en === "string" ? a.recibida_en : typeof a.servidor_en === "string" ? a.servidor_en : null,
    },
  };
}

/** Busca el acuse en el arreglo directo de `estado_capturas`. `null` = no está (no recibida o >30 días). */
export function buscarAcuseDefensa(arreglo: unknown, capturaId: string): VeredictoAcuse | null {
  if (!Array.isArray(arreglo)) return { outcome: "AMBIGUO", reason: "NO_ARREGLO" };
  const fila = arreglo.find(
    (c) => typeof c === "object" && c !== null && typeof (c as { captura_id?: unknown }).captura_id === "string" && (c as { captura_id: string }).captura_id.toLowerCase() === capturaId.toLowerCase(),
  ) as Record<string, unknown> | undefined;
  if (!fila) return null;
  if (!isCaptureId(fila.captura_id)) return { outcome: "AMBIGUO", reason: "ID_INVALIDO" };
  return {
    outcome: "CONFIRMADO",
    acuse: {
      modulo: "DEFENSA",
      recepcion: "CONSULTADA",
      asignacion: typeof fila.estado_asignacion === "string" ? fila.estado_asignacion : null,
      recibidaEn: typeof fila.recibida_en === "string" ? fila.recibida_en : null,
    },
  };
}
