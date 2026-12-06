import "server-only";
import { getServerEnv } from "@/lib/env";
import { isAllowedOrigin } from "@/lib/security/origin-rules";

export function assertAllowedOrigin(request: Request) {
  const { allowedOrigins } = getServerEnv();
  if (!isAllowedOrigin(request.headers.get("origin"), allowedOrigins)) {
    throw Response.json({ error: "FORBIDDEN_ORIGIN" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
}
