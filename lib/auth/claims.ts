import { isDbUuid } from "@/lib/domain/uuid";

/**
 * Validación estricta de claims (hallazgo MEDIO M-09).
 *
 * Se ejecuta DESPUÉS de la verificación criptográfica oficial de Supabase.
 * `exp`, `iss` y `aud` son obligatorios y el emisor debe coincidir exactamente.
 * La identidad nunca se lee del cuerpo de la petición. El permiso de captura
 * se comprueba aparte contra `captura_inicio` (ver lib/auth/cuenta.ts).
 */
export type VerifiedCapturista = {
  authId: string;
  usuario: string | null;
  nombre: string | null;
};

export type ClaimsRejection =
  | "SUB_INVALID"
  | "EXP_MISSING"
  | "EXP_EXPIRED"
  | "IAT_IN_FUTURE"
  | "ISS_MISSING"
  | "ISS_MISMATCH"
  | "AUD_MISSING"
  | "AUD_MISMATCH";

export type ClaimsVerdict =
  | { ok: true; user: VerifiedCapturista }
  | { ok: false; reason: ClaimsRejection; httpStatus: 401 | 403 };

const EXPECTED_AUD = "authenticated";
/** Tolerancia de reloj entre el teléfono, Vercel y Supabase. */
export const CLOCK_SKEW_SECONDS = 60;

function normalizeIssuer(value: string): string {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

function readString(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function verifyClaims(
  claims: Record<string, unknown>,
  options: { expectedIssuer: string; nowSeconds: number },
): ClaimsVerdict {
  const sub = typeof claims.sub === "string" ? claims.sub : "";
  // Hallazgo F-03: Supabase documenta `sub` como UUID, NUNCA como UUID v4.
  // Se valida con el patrón genérico compatible con la columna `uuid` de la base.
  // Exigir v4 aquí convertiría una observación en contrato de negocio y rechazaría
  // usuarios legítimos el día que Supabase cambiara de versión de UUID.
  if (!isDbUuid(sub)) return { ok: false, reason: "SUB_INVALID", httpStatus: 401 };

  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) {
    return { ok: false, reason: "EXP_MISSING", httpStatus: 401 };
  }
  if (claims.exp <= options.nowSeconds - CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: "EXP_EXPIRED", httpStatus: 401 };
  }
  if (typeof claims.iat === "number" && claims.iat > options.nowSeconds + CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: "IAT_IN_FUTURE", httpStatus: 401 };
  }

  const iss = typeof claims.iss === "string" ? claims.iss : "";
  if (!iss) return { ok: false, reason: "ISS_MISSING", httpStatus: 401 };
  if (normalizeIssuer(iss) !== normalizeIssuer(options.expectedIssuer)) {
    return { ok: false, reason: "ISS_MISMATCH", httpStatus: 401 };
  }

  const aud = claims.aud;
  const audience = typeof aud === "string" ? [aud] : Array.isArray(aud) ? aud : null;
  if (!audience || audience.length === 0) return { ok: false, reason: "AUD_MISSING", httpStatus: 401 };
  if (!audience.includes(EXPECTED_AUD)) return { ok: false, reason: "AUD_MISMATCH", httpStatus: 401 };

  const appMeta =
    claims.app_metadata && typeof claims.app_metadata === "object" && !Array.isArray(claims.app_metadata)
      ? (claims.app_metadata as Record<string, unknown>)
      : {};

  // En La Defensa Perrona la autorización NO vive en el JWT: la decide
  // `comun.cuenta` + `comun.permiso_cuenta` a través de `captura_inicio`.
  // Aquí sólo se verifica que el token es válido, vigente y de este proyecto.
  return {
    ok: true,
    user: {
      authId: sub,
      usuario: readString(appMeta, "usuario")?.slice(0, 80) ?? null,
      nombre: readString(appMeta, "nombre")?.slice(0, 160) ?? null,
    },
  };
}
