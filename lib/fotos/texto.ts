import type { FotoResumen } from "@/lib/fotos/tipos";
import { mensajeHumano, type CodigoApi } from "@/lib/api/errores";

/**
 * Textos de la fotografía de evidencia. Cada estado dice una sola cosa:
 * «en el teléfono», «subida a Storage», «confirmada por el servidor» y
 * «verificada» son cuatro afirmaciones distintas, y la última sólo se hace
 * cuando un acuse autorizado la trae.
 */
export type TonoFoto = "ok" | "espera" | "corte";

export function describirFoto(f: FotoResumen): { titulo: string; detalle: string; tono: TonoFoto } {
  switch (f.estado) {
    case "LOCAL":
      return {
        titulo: "Foto guardada en este teléfono",
        detalle: `Se subirá cuando la captura tenga acuse del servidor${motivo(f)}.`,
        tono: "espera",
      };
    case "AUTORIZADA":
      return { titulo: "Foto autorizada · subiendo", detalle: `El servidor concedió la ruta privada; falta subir el archivo${motivo(f)}.`, tono: "espera" };
    case "SUBIDA":
      return { titulo: "Foto subida a Storage · sin confirmar", detalle: `El archivo llegó al almacenamiento privado; falta que el servidor lo confirme${motivo(f)}.`, tono: "espera" };
    case "SUBIDA_INCIERTA":
      return { titulo: "Subida sin confirmación", detalle: "La subida se cortó: no se sabe si el archivo llegó. Se le pregunta al servidor antes de volver a subir; no se duplica.", tono: "espera" };
    case "CONFIRMADA":
      return { titulo: "Foto confirmada por el servidor", detalle: `${detalleVerificacion(f)}`, tono: "ok" };
    case "REEMPLAZADA":
      return { titulo: "Foto reemplazada en el servidor", detalle: "Estuvo confirmada, pero una versión posterior la sustituyó: ya no es la foto vigente de esta captura. Los bytes se borraron del teléfono.", tono: "corte" };
    case "RECHAZADA":
      return { titulo: "Foto rechazada por el servidor", detalle: `El servidor comparó el archivo y lo rechazó${f.detalle ? ` (${traducirMotivo(f.detalle)})` : ""}. Los bytes se borraron del teléfono.`, tono: "corte" };
    case "DUPLICADA":
      return { titulo: "La captura ya tiene foto", detalle: "El servidor ya tiene otra fotografía de este tipo para esta captura. Esta no se subió ni la reemplazó.", tono: "corte" };
    case "REQUIERE_ATENCION":
      return { titulo: "Foto detenida · requiere atención", detalle: `No se pudo continuar${motivo(f)}. Los bytes siguen en este teléfono; puedes reintentar cuando se resuelva.`, tono: "corte" };
  }
}

export function describirVerificacion(f: FotoResumen): string {
  switch (f.verificacion) {
    case "VERIFICADO":
      return "Verificada por el sistema interno (según el acuse del servidor).";
    case "PENDIENTE":
      return "Verificación de contenido pendiente: la hace un proceso interno del servidor, no esta aplicación.";
    case "DESCONOCIDA":
      return f.modulo === "DEFENSA" ? "La verificación de contenido no se puede consultar desde la aplicación para Defensa." : "La verificación de contenido aún no se ha consultado.";
  }
}

function detalleVerificacion(f: FotoResumen): string {
  return `Propietario, tamaño y tipo comprobados por el servidor. ${describirVerificacion(f)}`;
}

const MOTIVOS_PROPIOS: Record<string, string> = {
  SIN_BYTES: "la fotografía ya no está en este teléfono",
  SIN_RUTA_DEL_SERVIDOR: "no hay ruta concedida por el servidor",
  STORAGE_413: "el almacenamiento rechazó el tamaño del archivo",
  AUTH_REQUIRED: "hay que volver a entrar",
  OBJETO_AUSENTE: "el servidor aún no ve el archivo; se volverá a intentar",
  OBJETO_AUSENTE_RESUBIR: "el servidor no veía el archivo; se vuelve a subir",
  INTERNO: "la aplicación se interrumpió",
  OTRA_EN_CURSO: "hay otra foto en curso para esta captura",
  OTRA_YA_CONFIRMADA: "la captura ya tiene una foto confirmada",
};

const CODIGOS_API = new Set<string>(["NO_AUTORIZADO", "CONTRATO_INVALIDO", "CONTEXTO_INVALIDO", "CONFLICTO_IDEMPOTENCIA", "CONFLICTO_VERSION", "VINCULO_INACTIVO", "LIMITE", "FOTO_RECHAZADA", "ERROR_TRANSITORIO", "SIN_SESION", "RED", "TIEMPO_AGOTADO", "ESQUEMA_NO_EXPUESTO", "RPC_INEXISTENTE", "RESPUESTA_INVALIDA", "DESCONOCIDO"]);

function motivo(f: FotoResumen): string {
  if (!f.lastErrorCode) return "";
  let crudo = f.lastErrorCode;
  for (const prefijo of ["CONFIRMACION_", "SUBIDA_"]) if (crudo.startsWith(prefijo)) crudo = crudo.slice(prefijo.length);
  const [codigo, detalle] = crudo.split(":", 2);
  let texto: string | undefined;
  if (codigo && CODIGOS_API.has(codigo)) texto = mensajeHumano(codigo as CodigoApi, detalle ?? null, "escritura");
  else if (codigo?.startsWith("STORAGE_")) texto = MOTIVOS_PROPIOS[codigo] ?? "el almacenamiento rechazó la escritura en la ruta autorizada";
  else texto = MOTIVOS_PROPIOS[codigo ?? ""];
  if (!texto) return "";
  return ` — ${texto.replace(/\.$/, "")}`;
}

export function traducirMotivo(m: string): string {
  switch (m) {
    case "PROPIETARIO_DISTINTO":
      return "el archivo lo subió otra sesión";
    case "TAMANO_FUERA_DE_LIMITE":
      return "tamaño fuera de límite";
    case "MIME_NO_PERMITIDO":
      return "tipo de archivo no permitido";
    default:
      return m;
  }
}
