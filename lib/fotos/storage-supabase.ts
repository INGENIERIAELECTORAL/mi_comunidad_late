"use client";

import { getBrowserSupabase } from "@/lib/supabase/browser";
import type { PuertoStorageFotos, ResultadoSubida } from "@/lib/fotos/motor";

/** Tiempo máximo de una subida antes de declararla INCIERTA (la confirmación del servidor decide). */
export const TIMEOUT_SUBIDA_MS = 60_000;

/**
 * Subida a Supabase Storage con la sesión del usuario (clave publicable + JWT).
 * Bucket y ruta vienen EXACTOS de `captura_foto_solicitar`; aquí no se
 * compone ninguna ruta. Sin upsert: la política del bucket sólo permite
 * INSERT en la ruta autorizada; un 409 significa que una subida anterior sí
 * llegó, y se trata como éxito.
 *
 * supabase-js no admite cancelar la subida, así que el tiempo límite se
 * resuelve con una carrera: si vence, el resultado es INCIERTO (la escritura
 * pudo completarse) y `captura_foto_confirmar` dirá si el objeto está.
 */
export const storageSupabase: PuertoStorageFotos = {
  async subir({ bucket, object_path, blob, mime }): Promise<ResultadoSubida> {
    const supabase = getBrowserSupabase();
    const subida = supabase.storage.from(bucket).upload(object_path, blob, { contentType: mime, upsert: false, cacheControl: "0" });
    const tiempo = new Promise<"TIMEOUT">((r) => setTimeout(() => r("TIMEOUT"), TIMEOUT_SUBIDA_MS));
    let r: Awaited<typeof subida> | "TIMEOUT";
    try {
      r = await Promise.race([subida, tiempo]);
    } catch (e) {
      return { kind: "INCIERTA", codigo: e instanceof Error ? e.name : "RED" };
    }
    if (r === "TIMEOUT") return { kind: "INCIERTA", codigo: "TIEMPO_AGOTADO" };
    if (!r.error) return { kind: "OK" };
    return clasificarErrorStorage(r.error);
  },
};

type ErrorStorage = { message?: string; status?: number | string; statusCode?: number | string; code?: string; name?: string };

/** Traducción del `error` de storage-js. Exportada para probarla sin red. */
export function clasificarErrorStorage(e: ErrorStorage): ResultadoSubida {
  const status = Number(e.status ?? e.statusCode ?? NaN);
  const code = (e.code ?? "").toString();
  const msg = (e.message ?? "").toString();
  if (status === 409 || code === "ResourceAlreadyExists" || code === "Duplicate" || /already exists|Duplicate/i.test(msg)) return { kind: "YA_EXISTE" };
  if (status === 401 || code === "InvalidJWT" || /jwt|unauthorized/i.test(msg)) return { kind: "AUTH" };
  if (status === 413 || code === "EntityTooLarge" || /too large|exceeded the maximum/i.test(msg)) return { kind: "DEMASIADO_GRANDE" };
  if (status === 403 || status === 400 || status === 404 || status === 415 || code === "AccessDenied" || code === "InvalidMimeType" || /security policy|not allowed|mime type/i.test(msg)) {
    return { kind: "DENEGADA", codigo: code || String(status || "RECHAZO") };
  }
  // Red, 5xx, tiempo: no se sabe si el objeto quedó escrito.
  return { kind: "INCIERTA", codigo: code || (Number.isFinite(status) ? String(status) : "RED") };
}
