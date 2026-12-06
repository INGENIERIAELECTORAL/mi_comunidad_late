import "server-only";
import { getServerEnv } from "@/lib/env";
import { parseInicio } from "@/lib/schemas/inicio";

/**
 * ¿Este JWT corresponde a una cuenta ACTIVA con permiso CAPTURAR en algún
 * módulo? Se pregunta al propio backend con el token de la persona
 * (`public.captura_inicio`, STABLE, sin escrituras) usando sólo la clave
 * publicable. Así el OCR —que cuesta dinero en Gemini— no lo puede usar un
 * usuario de Auth sin cuenta ligada. Resultado en memoria unos minutos por
 * usuario; un permiso revocado tarda como mucho ese tiempo en cerrar el OCR.
 */
type Entrada = { hasta: number; permitido: boolean };
const cache = new Map<string, Entrada>();

export type VerificacionCuenta = { permitido: true } | { permitido: false; motivo: "SIN_CUENTA" | "SIN_CAPTURAR" | "NO_VERIFICABLE" };

export async function cuentaPuedeCapturar(authId: string, token: string, fetchImpl: typeof fetch = fetch): Promise<VerificacionCuenta> {
  const env = getServerEnv();
  const ahora = Date.now();
  const previa = cache.get(authId);
  if (previa && previa.hasta > ahora) return previa.permitido ? { permitido: true } : { permitido: false, motivo: "SIN_CAPTURAR" };

  let cuerpo: unknown;
  try {
    const r = await fetchImpl(`${env.SUPABASE_URL}/rest/v1/rpc/captura_inicio`, {
      method: "POST",
      headers: {
        apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) return { permitido: false, motivo: r.status === 401 || r.status === 403 ? "SIN_CUENTA" : "NO_VERIFICABLE" };
    cuerpo = await r.json();
  } catch {
    return { permitido: false, motivo: "NO_VERIFICABLE" };
  }

  const inicio = parseInicio(cuerpo);
  if (!inicio) {
    const ok = typeof cuerpo === "object" && cuerpo !== null && (cuerpo as { ok?: unknown }).ok;
    return { permitido: false, motivo: ok === false ? "SIN_CUENTA" : "NO_VERIFICABLE" };
  }
  const permitido = inicio.permisos.some((p) => p.accion === "CAPTURAR");
  cache.set(authId, { hasta: ahora + env.OCR_CUENTA_CACHE_SECONDS * 1000, permitido });
  return permitido ? { permitido: true } : { permitido: false, motivo: "SIN_CAPTURAR" };
}

/** Sólo para pruebas. */
export function resetCuentaCache() {
  cache.clear();
}
