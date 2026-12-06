import "server-only";
import { z } from "zod";

/**
 * Configuración de servidor. Se valida una sola vez por instancia.
 *
 * La Defensa Perrona NO usa clave secreta de Supabase en ningún sitio: todas
 * las escrituras van por RPC con el JWT de la persona. El servidor sólo
 * necesita la clave publicable (verificar JWT y consultar `captura_inicio`
 * con el token del usuario) y la clave de Gemini, que jamás llega al navegador.
 */
const serverEnvSchema = z
  .object({
    SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
    GEMINI_API_KEY: z.string().min(20),
    GEMINI_MODEL: z.string().min(1).default("gemini-3.6-flash"),
    APP_ORIGINS: z.string().min(1),
    OCR_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(30),
    /** Segundos que se recuerda que un usuario tiene cuenta activa con CAPTURAR (evita una RPC por foto). */
    OCR_CUENTA_CACHE_SECONDS: z.coerce.number().int().min(0).max(3600).default(300),
    SUPABASE_JWT_ISSUER: z.string().url().optional(),
  })
  .transform((value) => ({
    ...value,
    // Emisor exacto y normalizado (sin barra final).
    jwtIssuer: (value.SUPABASE_JWT_ISSUER ?? `${value.SUPABASE_URL}/auth/v1`).replace(/\/+$/, ""),
    allowedOrigins: value.APP_ORIGINS.split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter(Boolean),
  }));

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Nunca imprimir el detalle: incluiría nombres/valores de secretos.
    throw new Error("Server environment configuration is incomplete");
  }
  cached = parsed.data;
  return cached;
}

/** Sólo para pruebas: invalida la caché de configuración. */
export function resetServerEnvCache() {
  cached = undefined;
}
