import { defineConfig } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * Pruebas de pantalla contra el proyecto Supabase REAL («almoloya-del-rio»)
 * con una cuenta de PRUEBAS. SÓLO LECTURA: entran, recorren Inicio, Cuenta,
 * Promoción, Defensa, Promotores y Pendientes, y comprueban que las RPC reales
 * pasan los validadores de la aplicación. No guardan capturas ni fotos.
 *
 *   npm run build && npm run e2e:real
 *
 * Toma las credenciales de `.env.local` (ignorado por git). Si faltan, cada
 * prueba se omite y lo dice.
 */
function envLocal(): Record<string, string> {
  const ruta = path.join(process.cwd(), ".env.local");
  const salida: Record<string, string> = {};
  if (!fs.existsSync(ruta)) return salida;
  for (const linea of fs.readFileSync(ruta, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (m && !linea.trim().startsWith("#")) salida[m[1]!] = m[2]!.replace(/^"(.*)"$/, "$1");
  }
  return salida;
}
const env = { ...envLocal(), ...process.env } as Record<string, string>;

export default defineConfig({
  testDir: "./e2e-real",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3101",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "es-MX",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM || fs.existsSync("/opt/pw-browsers/chromium") ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM || "/opt/pw-browsers/chromium" } : {},
  },
  webServer: {
    command: "npx next start -p 3101",
    url: "http://localhost:3101/login",
    reuseExistingServer: true,
    timeout: 60_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL ?? "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      NEXT_PUBLIC_AUTH_USERNAME_DOMAIN: env.NEXT_PUBLIC_AUTH_USERNAME_DOMAIN ?? "",
    },
  },
});
