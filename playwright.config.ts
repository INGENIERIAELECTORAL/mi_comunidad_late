import { defineConfig } from "@playwright/test";
import fs from "node:fs";

/** Chromium preinstalado del entorno de desarrollo; en CI u otros equipos se usa el que instala Playwright. */
const chromiumLocal = process.env.PLAYWRIGHT_CHROMIUM || (fs.existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);

/**
 * Pruebas de pantalla con red SIMULADA: todas las peticiones a Supabase se
 * interceptan en el navegador y se responden con cuerpos MOCK etiquetados.
 * Ninguna prueba de esta carpeta llega al proyecto real.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3100",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "es-MX",
    launchOptions: chromiumLocal ? { executablePath: chromiumLocal } : {},
  },
  webServer: {
    command: "npx next start -p 3100",
    url: "http://localhost:3100/login",
    reuseExistingServer: true,
    timeout: 60_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://mock-local.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_MOCK_SOLO_PRUEBAS_LOCALES_000000",
      NEXT_PUBLIC_AUTH_USERNAME_DOMAIN: "micomunidadlate.click",
    },
  },
});
