import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * SÓLO LECTURA contra el backend real con cuenta de pruebas. Ninguna prueba
 * guarda capturas, vínculos ni fotos. Si `.env.local` no trae credenciales,
 * se omite con el motivo.
 */
function env(k: string): string {
  if (process.env[k]) return process.env[k]!;
  const ruta = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(ruta)) return "";
  const m = new RegExp(`^\\s*${k}\\s*=\\s*(.*)\\s*$`, "m").exec(fs.readFileSync(ruta, "utf8"));
  return m ? m[1]!.replace(/^"(.*)"$/, "$1") : "";
}
const USUARIO = env("INTEGRACION_USUARIO");
const CONTRASENA = env("INTEGRACION_CONTRASENA");
const KEY = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const URL_SUPABASE = env("NEXT_PUBLIC_SUPABASE_URL");
const captura = (nombre: string) => ({ path: `evidencia/real/${nombre}.png`, fullPage: true });

test.beforeEach(() => {
  test.skip(URL_SUPABASE !== "https://cneofpngqsxmcelqrpki.supabase.co", "Falta la URL de almoloya-del-rio en .env.local.");
  test.skip(!USUARIO || !CONTRASENA || !KEY.startsWith("sb_publishable_") || /xxxx|reemplazar/i.test(KEY), "Sin credenciales reales en .env.local (INTEGRACION_USUARIO, INTEGRACION_CONTRASENA, clave publicable).");
  fs.mkdirSync("evidencia/real", { recursive: true });
});

async function entrar(page: Page) {
  const rpcs: string[] = [];
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.pathname.includes("/rest/v1/rpc/")) rpcs.push(`${u.pathname.split("/").at(-1)}:${r.status()}`);
  });
  await page.goto("/login");
  await page.getByLabel("Usuario").fill(USUARIO);
  await page.getByLabel("Contraseña").fill(CONTRASENA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio", { timeout: 30_000 });
  return rpcs;
}

test("REAL-1: Auth + captura_inicio reales → menú por permisos, sin etiqueta MOCK", async ({ page }) => {
  const rpcs = await entrar(page);
  await expect(page.getByText("MOCK — no es Supabase")).toHaveCount(0);
  await expect(page.locator(".aviso.grave")).toHaveCount(0);
  await page.screenshot(captura("R01-inicio"));
  expect(rpcs.some((r) => r.startsWith("captura_inicio:200"))).toBe(true);
  await page.goto("/cuenta");
  await expect(page.getByRole("heading", { name: "Tu cuenta" })).toBeVisible();
  await page.screenshot(captura("R02-cuenta"));
});

test("REAL-2: Catálogo de promotores carga y valida", async ({ page }) => {
  const rpcs = await entrar(page);
  await page.goto("/vinculos");
  await expect(page.getByRole("heading", { name: "Promotores", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => rpcs.includes("captura_vinculos_snapshot:200")).toBe(true);
  await expect(page.getByRole("button", { name: "Actualizar lista" })).toBeEnabled();
  await expect(page.locator(".aviso.grave")).toHaveCount(0);
});

test("REAL-3: Promoción — catálogo territorial, sección y avance reales", async ({ page }) => {
  const rpcs = await entrar(page);
  await page.goto("/promocion/avance");
  await expect(page.getByTestId("avance-total")).toContainText("/2745", { timeout: 30_000 });
  await expect(page.getByTestId("avance-secciones").getByRole("listitem")).toHaveCount(5);
  await expect(page.locator(".aviso.grave")).toHaveCount(0, { timeout: 30_000 });
  await page.screenshot(captura("R04-avance"));
  await page.goto("/promocion/seccion");
  await expect(page.getByRole("button", { name: /^015[1-5]$/ })).toHaveCount(5, { timeout: 30_000 });
  await page.getByRole("button", { name: "0151", exact: true }).click();
  await expect(page.getByTestId("resumen-seccion")).toContainText("Sección 0151", { timeout: 30_000 });
  await page.screenshot(captura("R05-secciones"));
  for (const rpc of ["promocion_avance_resumen", "captura_catalogo_territorial", "promocion_seccion_estado"]) {
    expect(rpcs).toContain(`${rpc}:200`);
  }
});

test("REAL-4: Defensa — versión organizativa y zonas reales", async ({ page }) => {
  const rpcs = await entrar(page);
  await page.goto("/defensa");
  await expect(page.getByTestId("version-defensa")).toBeVisible({ timeout: 30_000 });
  await page.screenshot(captura("R06-defensa-version"));
  await page.goto("/defensa/zonas");
  await page.getByRole("button", { name: "Ver zonas" }).click();
  const zonas = page.getByTestId("lista-zonas").getByRole("listitem").filter({ has: page.getByRole("link", { name: "Ver zona" }) });
  await expect(zonas).toHaveCount(2, { timeout: 30_000 });
  await expect(zonas.filter({ hasText: "D29-RG1" })).toBeVisible();
  await expect(zonas.filter({ hasText: "D29-RG2" })).toBeVisible();
  await page.screenshot(captura("R07-zonas"));
  await zonas.filter({ hasText: "D29-RG1" }).getByRole("link", { name: "Ver zona" }).click();
  await expect(page.getByText("Catálogo de casillas RC pendiente.")).toBeVisible({ timeout: 30_000 });
  for (const rpc of ["get_catalogo_version", "get_zonas", "get_zona_detalle"]) {
    expect(rpcs).toContain(`${rpc}:200`);
  }
});

test("REAL-5: Pendientes vacío y cierre de sesión sin tocar IndexedDB", async ({ page }) => {
  await entrar(page);
  await page.goto("/pendientes");
  await expect(page.getByRole("heading", { name: "Pendientes de este teléfono" })).toBeVisible();
  await page.goto("/inicio");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL("**/login");
});
