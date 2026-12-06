import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Un despliegue de PRODUCCIÓN en Vercel. `VERCEL_ENV` sólo existe en Vercel y
 * vale `production`, `preview` o `development`.
 */
const esProduccionVercel = process.env.VERCEL_ENV === "production";

/**
 * `connect-src` se ata al host EXACTO de Supabase cuando se conoce en build.
 *
 * ENDURECIMIENTO DE RELEASE: antes, si la variable faltaba, el comodín
 * `https://*.supabase.co` se colaba en silencio hasta producción y la CSP
 * quedaba autorizando a CUALQUIER proyecto Supabase del mundo. Un fallo de
 * configuración se convertía en un agujero permanente que nadie miraba.
 *
 * Ahora, en un build de producción de Vercel, eso ROMPE EL BUILD. En local y en
 * preview se mantiene el comodín para no impedir compilar sin configuración.
 */
function supabaseOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!raw) {
    if (esProduccionVercel) {
      throw new Error(
        "BUILD ABORTADO: falta NEXT_PUBLIC_SUPABASE_URL en un despliegue de producción. " +
          "Sin ella, la CSP quedaría con el comodín https://*.supabase.co. " +
          "Defínela en Vercel → Settings → Environment Variables (scope Production).",
      );
    }
    return "https://*.supabase.co";
  }

  try {
    return new URL(raw).origin;
  } catch {
    if (esProduccionVercel) {
      throw new Error(
        "BUILD ABORTADO: NEXT_PUBLIC_SUPABASE_URL no es una URL válida. " +
          "Debe ser exactamente https://<project-ref>.supabase.co",
      );
    }
    return "https://*.supabase.co";
  }
}

const csp = [
  "default-src 'self'",
  // Next inyecta scripts en línea para la hidratación. Se documenta como riesgo
  // residual: pasar a nonce exige middleware y romper el caché estático.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // `blob:` es necesario para la previsualización con object URL. `data:` NO se
  // permite: la aplicación no debe producir Data URLs de fotografías.
  "img-src 'self' blob:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  `connect-src 'self' ${supabaseOrigin()}${isDev ? " ws://localhost:* http://localhost:*" : ""}`,
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=(), interest-cohort=()" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // HSTS sólo en producción: en local rompería el desarrollo por HTTP.
  // Sin `preload`: enviarlo obliga a mantener HTTPS en TODO el dominio y sus
  // subdominios de forma prácticamente irreversible. Es una decisión de
  // organización, no de esta aplicación. Ver GUIA_DESPLIEGUE_VERCEL.md.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];

/**
 * Identificador del despliegue, expuesto al navegador para versionar la caché
 * del Service Worker. NO es un secreto: es el mismo id que Vercel muestra en su
 * panel. En local vale `dev`.
 */
const buildId =
  process.env.VERCEL_DEPLOYMENT_ID ??
  process.env.VERCEL_GIT_COMMIT_SHA ??
  process.env.NEXT_PUBLIC_BUILD_ID ??
  "dev";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,

  env: {
    NEXT_PUBLIC_BUILD_ID: buildId,
  },

  /**
   * Sin mapas de origen del navegador en producción.
   *
   * Es el valor por defecto de Next, pero se declara de forma explícita: activarlo
   * publicaría el código legible de la aplicación —incluida la lógica de cola,
   * validación e identidad— en un fichero descargable por cualquiera.
   */
  productionBrowserSourceMaps: false,

  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Ninguna respuesta de API puede quedar en caché intermedia.
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store, private" }] },
      // El Service Worker no puede quedarse pegado: si un navegador conserva un
      // sw.js viejo, un rollback no llega nunca al teléfono. Ver GUIA_ROLLBACK.md.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
