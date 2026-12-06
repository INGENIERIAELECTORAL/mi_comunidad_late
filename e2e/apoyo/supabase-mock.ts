import type { Page, Route } from "@playwright/test";

/**
 * Supabase SIMULADO en el navegador. Intercepta `auth/v1/*` y `rest/v1/rpc/*`
 * del host mock y responde con cuerpos etiquetados. Registra las RPC pedidas
 * para afirmar sobre ellas. Nada sale a Internet.
 */

function b64url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}

/** JWT con forma válida y firma vacía: sólo para que supabase-js lo guarde. */
export function jwtMock(userId: string, email: string): string {
  const ahora = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const payload = b64url({ sub: userId, email, role: "authenticated", aud: "authenticated", iat: ahora, exp: ahora + 3600, session_id: "00000000-0000-4000-8000-0000000000aa" });
  return `${header}.${payload}.firma-mock`;
}

export type RpcMock = { status?: number; body: unknown };

export type SupabaseMock = {
  rpcs: { nombre: string; esquema: string; body: unknown }[];
  logins: number;
  correos: string[];
};

export async function instalarSupabaseMock(
  page: Page,
  opciones: {
    login: "ok" | "credenciales" | "red";
    rpc: Record<string, RpcMock>;
    userId?: string;
    email?: string;
  },
): Promise<SupabaseMock> {
  const registro: SupabaseMock = { rpcs: [], logins: 0, correos: [] };
  const userId = opciones.userId ?? "00000000-0000-4000-8000-0000000000u1";
  const email = opciones.email ?? "coordinacion@micomunidadlate.click";

  await page.route("https://mock-local.supabase.co/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const metodo = route.request().method();

    if (url.pathname === "/auth/v1/token") {
      if (url.searchParams.get("grant_type") === "password") {
        registro.logins += 1;
        const login = route.request().postDataJSON() as { email: string };
        registro.correos.push(login.email);
      }
      if (opciones.login === "red") return route.abort("connectionfailed");
      if (opciones.login === "credenciales") {
        return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials", code: 400, msg: "Invalid login credentials" }) });
      }
      const token = jwtMock(userId, email);
      const user = { id: userId, aud: "authenticated", role: "authenticated", email, app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: token, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "refresh-mock", user }) });
    }
    if (url.pathname === "/auth/v1/user") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: userId, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {} }) });
    }
    if (url.pathname === "/auth/v1/logout") {
      return route.fulfill({ status: 204, body: "" });
    }

    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
    if (rpc && metodo === "POST") {
      const nombre = rpc[1]!;
      const esquema = route.request().headers()["content-profile"] ?? route.request().headers()["accept-profile"] ?? "public";
      let body: unknown = null;
      try {
        body = JSON.parse(route.request().postData() ?? "null");
      } catch {
        body = null;
      }
      registro.rpcs.push({ nombre, esquema, body });
      const r = opciones.rpc[`${esquema}.${nombre}`] ?? opciones.rpc[nombre];
      if (!r) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "PGRST202", message: `MOCK: sin respuesta para ${nombre}` }) });
      return route.fulfill({ status: r.status ?? 200, contentType: "application/json", body: JSON.stringify(r.body) });
    }

    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: `MOCK: ruta no simulada ${url.pathname}` }) });
  });

  return registro;
}
