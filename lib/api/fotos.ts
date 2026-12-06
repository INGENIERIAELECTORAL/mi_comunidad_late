import { ErrorApi, desdeErrorPostgrest, desdeErrorPublic, desdeExcepcion } from "@/lib/api/errores";
import { esObjeto } from "@/lib/api/llamar";
import { TIMEOUT_ESCRITURA_MS, type PuertoRpc } from "@/lib/api/transporte";
import type { ArgsFotoSolicitar } from "@/lib/api/tipos";

/**
 * Las dos RPC de fotografía privada, transcritas del SQL instalado:
 *
 *   public.captura_foto_solicitar(p_captura_id, p_foto_id, p_tipo, p_mime, p_bytes, p_sha256, p_reemplazar)
 *   public.captura_foto_confirmar(p_foto_id)
 *
 * A diferencia del resto de `public.*`, estas dos devuelven `ok:false` con
 * cuerpos que NO son errores sino estados del flujo (FOTO_EN_CURSO,
 * FOTO_YA_CONFIRMADA, FOTO_PENDIENTE) y traen campos adicionales. Aquí se
 * convierten en resultados tipados; sólo lo que `comun.error` emite como
 * error (NO_AUTORIZADO, CONTRATO_INVALIDO, CONFLICTO_IDEMPOTENCIA, LIMITE,
 * FOTO_RECHAZADA…) se lanza como `ErrorApi`.
 *
 * El bucket y la ruta SIEMPRE salen de la respuesta del servidor. Esta capa
 * no sabe construir rutas y la aplicación tampoco.
 */

const esEntero = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const esTexto = (v: unknown): v is string => typeof v === "string" && v.length > 0;

export type ResultadoSolicitar =
  /** Ruta concedida (nueva o recuperada por idempotencia con el mismo foto_id). */
  | { kind: "AUTORIZADA"; foto_id: string; bucket: string; object_path: string; version: number; recuperada: boolean; max_bytes: number | null }
  /** Mismo foto_id y el servidor ya la tiene CONFIRMADA: no hay nada que subir. */
  | { kind: "YA_CONFIRMADA_MISMA"; foto_id: string; version: number }
  /** Mismo foto_id, pero una versión posterior la REEMPLAZÓ: estuvo confirmada y ya no es la vigente. */
  | { kind: "REEMPLAZADA_MISMA"; foto_id: string; version: number }
  /** Mismo foto_id, pero el servidor la tiene RECHAZADA. */
  | { kind: "RECHAZADA_MISMA"; foto_id: string; version: number }
  /** Hay OTRA foto autorizada (otro foto_id) del mismo tipo para esta captura. */
  | { kind: "OTRA_EN_CURSO"; foto_id: string; bucket: string; object_path: string; version: number }
  /** Hay OTRA foto ya confirmada del mismo tipo y no se pidió reemplazar. */
  | { kind: "OTRA_YA_CONFIRMADA"; foto_id: string; version: number };

export async function solicitarFoto(puerto: PuertoRpc, args: ArgsFotoSolicitar): Promise<ResultadoSolicitar> {
  const rpc = "public.captura_foto_solicitar";
  const cuerpo = await llamarCrudo(puerto, "captura_foto_solicitar", args);
  if (cuerpo.ok === true) {
    const { foto_id, bucket, object_path, version, estado } = cuerpo;
    if (!esTexto(foto_id) || !esEntero(version)) throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", "foto", null, "escritura");
    if (cuerpo.recuperada === true && estado !== "AUTORIZADA") {
      if (estado === "CONFIRMADA") return { kind: "YA_CONFIRMADA_MISMA", foto_id, version };
      if (estado === "REEMPLAZADA") return { kind: "REEMPLAZADA_MISMA", foto_id, version };
      if (estado === "RECHAZADA") return { kind: "RECHAZADA_MISMA", foto_id, version };
      throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", `estado ${String(estado)}`, null, "escritura");
    }
    if (!esTexto(bucket) || !esTexto(object_path)) throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", "ruta", null, "escritura");
    return { kind: "AUTORIZADA", foto_id, bucket, object_path, version, recuperada: cuerpo.recuperada === true, max_bytes: esEntero(cuerpo.max_bytes) ? cuerpo.max_bytes : null };
  }
  const codigo = cuerpo.codigo;
  if (codigo === "FOTO_EN_CURSO" && esTexto(cuerpo.foto_id) && esTexto(cuerpo.bucket) && esTexto(cuerpo.object_path) && esEntero(cuerpo.version)) {
    return { kind: "OTRA_EN_CURSO", foto_id: cuerpo.foto_id, bucket: cuerpo.bucket, object_path: cuerpo.object_path, version: cuerpo.version };
  }
  if (codigo === "FOTO_YA_CONFIRMADA" && esTexto(cuerpo.foto_id) && esEntero(cuerpo.version)) {
    return { kind: "OTRA_YA_CONFIRMADA", foto_id: cuerpo.foto_id, version: cuerpo.version };
  }
  throw desdeErrorPublic(rpc, { codigo: cuerpo.codigo, detalle: cuerpo.detalle }).conContexto("escritura");
}

export type ResultadoConfirmar =
  /** El servidor vio el objeto en Storage con owner, tamaño y MIME correctos. La verificación de contenido la hace otro proceso. */
  | { kind: "CONFIRMADA"; foto_id: string; bytes_verificados: number | null; mime_verificado: string | null; verificacion_contenido: string | null; recuperada: boolean }
  /** Ya estaba CONFIRMADA antes de esta llamada (recuperada). */
  | { kind: "YA_CONFIRMADA"; foto_id: string; bytes_verificados: number | null }
  /** Estuvo confirmada y una versión posterior la reemplazó: no es la foto vigente de la captura. */
  | { kind: "REEMPLAZADA"; foto_id: string; bytes_verificados: number | null }
  /** El objeto aún no está en Storage: la subida no llegó (o no terminó). */
  | { kind: "PENDIENTE"; foto_id: string }
  /** La RPC comparó el objeto y lo rechazó (propietario, tamaño o MIME). Final. */
  | { kind: "RECHAZADA"; foto_id: string; motivo: string | null };

export async function confirmarFoto(puerto: PuertoRpc, fotoId: string): Promise<ResultadoConfirmar> {
  const rpc = "public.captura_foto_confirmar";
  const cuerpo = await llamarCrudo(puerto, "captura_foto_confirmar", { p_foto_id: fotoId });
  const foto_id = esTexto(cuerpo.foto_id) ? cuerpo.foto_id : null;
  if (cuerpo.ok === true) {
    if (!foto_id) throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", "foto_id", null, "escritura");
    const bytes = esEntero(cuerpo.bytes_verificados) ? cuerpo.bytes_verificados : null;
    if (cuerpo.recuperada === true) {
      // `ok` recuperado = estado IN ('CONFIRMADA','REEMPLAZADA'): son dos cosas distintas y así se devuelven.
      if (cuerpo.estado === "CONFIRMADA") return { kind: "YA_CONFIRMADA", foto_id, bytes_verificados: bytes };
      if (cuerpo.estado === "REEMPLAZADA") return { kind: "REEMPLAZADA", foto_id, bytes_verificados: bytes };
      throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", `estado ${String(cuerpo.estado)}`, null, "escritura");
    }
    if (cuerpo.estado !== "CONFIRMADA") throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", `estado ${String(cuerpo.estado)}`, null, "escritura");
    return {
      kind: "CONFIRMADA",
      foto_id,
      bytes_verificados: esEntero(cuerpo.bytes_verificados) ? cuerpo.bytes_verificados : null,
      mime_verificado: esTexto(cuerpo.mime_verificado) ? cuerpo.mime_verificado : null,
      verificacion_contenido: esTexto(cuerpo.verificacion_contenido) ? cuerpo.verificacion_contenido : null,
      recuperada: cuerpo.recuperada === true,
    };
  }
  if (cuerpo.codigo === "FOTO_PENDIENTE" && foto_id) return { kind: "PENDIENTE", foto_id };
  if (cuerpo.codigo === "FOTO_RECHAZADA") return { kind: "RECHAZADA", foto_id: fotoId, motivo: esTexto(cuerpo.detalle) ? cuerpo.detalle : null };
  // `recuperada:true` con estado RECHAZADA llega como ok:false sin código: la foto ya fue rechazada antes.
  if (cuerpo.recuperada === true && cuerpo.estado === "RECHAZADA" && foto_id) return { kind: "RECHAZADA", foto_id, motivo: esTexto(cuerpo.rechazo_motivo) ? cuerpo.rechazo_motivo : null };
  throw desdeErrorPublic(rpc, { codigo: cuerpo.codigo, detalle: cuerpo.detalle }).conContexto("escritura");
}

type Cuerpo = Record<string, unknown> & { ok: boolean };

async function llamarCrudo(puerto: PuertoRpc, nombre: string, args: Record<string, unknown>): Promise<Cuerpo> {
  const rpc = `public.${nombre}`;
  if (!(await puerto.haySesion())) throw new ErrorApi(rpc, "SIN_SESION", null, null, "escritura");
  let crudo;
  try {
    crudo = await puerto.llamar("public", nombre, args, TIMEOUT_ESCRITURA_MS);
  } catch (error) {
    throw desdeExcepcion(rpc, error).conContexto("escritura");
  }
  if (crudo.error) throw desdeErrorPostgrest(rpc, crudo.error).conContexto("escritura");
  const cuerpo = crudo.data;
  if (!esObjeto(cuerpo) || typeof cuerpo.ok !== "boolean") throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", null, null, "escritura");
  return cuerpo as Cuerpo;
}
