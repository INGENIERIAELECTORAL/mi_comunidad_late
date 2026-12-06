"use client";

import { getBrowserSupabase } from "@/lib/supabase/browser";
import type { ErrorPostgrest } from "@/lib/api/errores";

export type Esquema = "public" | "defensa_api";

export type ResultadoCrudo = { data: unknown; error: ErrorPostgrest | null };

/**
 * Puerto de transporte. Hay una sola implementación real (supabase-js con la
 * clave PUBLICABLE y el JWT de la sesión) y las pruebas inyectan la suya con
 * respuestas etiquetadas como MOCK. Ninguna ruta de este módulo toca tablas:
 * sólo `rpc()`.
 */
export type PuertoRpc = {
  llamar(esquema: Esquema, nombre: string, args: Record<string, unknown>, timeoutMs: number): Promise<ResultadoCrudo>;
  /** JWT vigente o `null` si no hay sesión. Se usa para cortar antes de pedir. */
  haySesion(): Promise<boolean>;
};

export const TIMEOUT_LECTURA_MS = 15_000;
export const TIMEOUT_ESCRITURA_MS = 30_000;

export const puertoSupabase: PuertoRpc = {
  async llamar(esquema, nombre, args, timeoutMs) {
    const supabase = getBrowserSupabase();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const consulta = esquema === "public" ? supabase.rpc(nombre, args) : supabase.schema(esquema).rpc(nombre, args);
      const { data, error } = await consulta.abortSignal(controller.signal);
      if (controller.signal.aborted) {
        const e = new Error("REQUEST_TIMEOUT");
        e.name = "RequestTimeoutError";
        throw e;
      }
      return { data, error: error as ErrorPostgrest | null };
    } finally {
      clearTimeout(timer);
    }
  },
  async haySesion() {
    const { data } = await getBrowserSupabase().auth.getSession();
    return Boolean(data.session?.access_token);
  },
};
