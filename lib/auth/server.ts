import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";
import { verifyClaims, type VerifiedCapturista } from "@/lib/auth/claims";

/**
 * Verificación criptográfica oficial (JWKS asimétrico ECC P-256 con fallback
 * legacy gestionado por el propio SDK) + validación estricta de claims.
 *
 * El cliente verificador usa la clave PUBLICABLE y se construye una sola vez:
 * jamás debe reutilizarse el cliente privilegiado de la Data API para esto.
 */
let verifier: SupabaseClient | undefined;

function getVerifier(): SupabaseClient {
  if (verifier) return verifier;
  const env = getServerEnv();
  verifier = createClient(env.SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return verifier;
}

function readBearer(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

function unauthorized(status: 401 | 403): Response {
  return Response.json(
    { error: status === 401 ? "UNAUTHORIZED" : "FORBIDDEN" },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function verifyCapturista(request: Request): Promise<VerifiedCapturista & { token: string }> {
  const token = readBearer(request);
  if (!token) throw unauthorized(401);

  const env = getServerEnv();
  let claims: Record<string, unknown> | null = null;
  try {
    const { data, error } = await getVerifier().auth.getClaims(token);
    if (error || !data?.claims) throw unauthorized(401);
    claims = data.claims as unknown as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Response) throw error;
    throw unauthorized(401);
  }

  const verdict = verifyClaims(claims, {
    expectedIssuer: env.jwtIssuer,
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  if (!verdict.ok) throw unauthorized(verdict.httpStatus);
  return { ...verdict.user, token };
}

export type { VerifiedCapturista };
