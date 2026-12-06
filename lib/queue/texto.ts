import type { StoredDraft } from "@/lib/queue/types";
import { mensajeHumano, type CodigoApi } from "@/lib/api/errores";

/**
 * Textos de la pantalla de Pendientes. Cada estado dice una sola cosa y no
 * promete lo que no sabe.
 */
export function describirEstado(d: StoredDraft): { titulo: string; detalle: string; tono: "ok" | "espera" | "corte" } {
  switch (d.status) {
    case "BORRADOR":
      return { titulo: "Borrador", detalle: "Sólo en este teléfono. Todavía no se ha guardado para enviar.", tono: "espera" };
    case "PENDIENTE":
      return {
        titulo: d.attempts > 0 ? "Pendiente · se reintentará" : "Guardada en este teléfono",
        detalle: d.attempts > 0 ? `Se volverá a intentar automáticamente${motivo(d)}.` : "Esperando turno para enviarse al servidor.",
        tono: "espera",
      };
    case "SINCRONIZANDO":
      return { titulo: "Enviando…", detalle: "Viajando al servidor en este momento.", tono: "espera" };
    case "INCIERTA":
      if (d.lastErrorCode?.startsWith("ACUSE_INDETERMINADO")) {
        return {
          titulo: "Sin confirmación · requiere coordinación",
          detalle: "Se envió hace más de 30 días y el servidor ya no devuelve acuses de esa fecha: no se puede saber desde el teléfono si la recibió. No se reenvía. Avisa a tu coordinación con la fecha de esta captura.",
          tono: "corte",
        };
      }
      return {
        titulo: "Enviada sin confirmación",
        detalle: `No llegó el acuse del servidor${motivo(d)}. No se reenvía hasta comprobar si la recibió; se comprueba automáticamente.`,
        tono: "espera",
      };
    case "GUARDADA":
      return { titulo: "Recibida por el servidor", detalle: detalleAcuse(d), tono: "ok" };
    case "REQUIERE_CORRECCION":
      return { titulo: "Necesita corrección", detalle: `El servidor no la aceptó${motivo(d)}.`, tono: "corte" };
  }
}

/** Códigos propios de la cola (no vienen de la API). */
const MOTIVOS_COLA: Record<string, string> = {
  NO_RECIBIDA: "el servidor confirmó que no la tenía",
  AUTH_REQUIRED: "hay que volver a entrar para enviar",
  NO_SESSION: "sin sesión para enviar",
  INTERNO: "la aplicación se interrumpió durante el envío",
  MISSING_REQUEST_PAYLOAD: "faltan los datos a enviar",
};

const CODIGOS_API = new Set<string>(["NO_AUTORIZADO", "CONTRATO_INVALIDO", "CONTEXTO_INVALIDO", "CONFLICTO_IDEMPOTENCIA", "CONFLICTO_VERSION", "VINCULO_INACTIVO", "LIMITE", "FOTO_RECHAZADA", "ERROR_TRANSITORIO", "SIN_SESION", "RED", "TIEMPO_AGOTADO", "ESQUEMA_NO_EXPUESTO", "RPC_INEXISTENTE", "RESPUESTA_INVALIDA", "DESCONOCIDO"]);

function motivo(d: StoredDraft): string {
  if (!d.lastErrorCode) return "";
  const [codigoCrudo, detalle] = d.lastErrorCode.split(":", 2);
  const codigo = (codigoCrudo ?? "").replace(/^CONSULTA_/, "");
  let texto: string | undefined;
  if (CODIGOS_API.has(codigo)) texto = mensajeHumano(codigo as CodigoApi, detalle ?? null, "escritura");
  else texto = MOTIVOS_COLA[codigo];
  if (!texto) return "";
  return ` — ${texto.replace(/\.$/, "")}`;
}

function detalleAcuse(d: StoredDraft): string {
  const a = d.acuse;
  if (!a) return "Con acuse del servidor.";
  const partes: string[] = [];
  if (a.modulo === "PROMOCION") {
    partes.push(a.recepcion === "RECIBIDA" ? "Recepción: recibida" : `Recepción: ${a.recepcion.toLowerCase().replaceAll("_", " ")}`);
    if (a.asignacion) partes.push(`Candidatura: ${etiquetaAsignacion(a.asignacion)}`);
  } else {
    partes.push(a.recepcion === "REPETIDA" ? "Recepción: ya la tenía el servidor" : "Recepción: recibida");
    if (a.asignacion) partes.push(`Asignación: ${etiquetaAsignacion(a.asignacion)}`);
  }
  partes.push("No es una acreditación oficial.");
  return partes.join(" · ");
}

export function etiquetaAsignacion(estado: string): string {
  switch (estado.toUpperCase()) {
    case "PROVISIONAL":
      return "provisional (hasta 2 por espacio; no es un puesto cubierto)";
    case "EXCEDENTE":
      return "excedente (el espacio ya tenía dos candidaturas)";
    case "RETENIDA":
      return "retenida (vínculo desactivado)";
    case "ASIGNADA":
      return "asignada";
    case "LIBERADA":
      return "liberada";
    case "PENDIENTE_REGLA":
      return "pendiente de regla";
    default:
      return estado.toLowerCase().replaceAll("_", " ");
  }
}
