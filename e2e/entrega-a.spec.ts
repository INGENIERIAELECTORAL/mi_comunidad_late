import { test, expect } from "@playwright/test";
import { instalarSupabaseMock } from "./apoyo/supabase-mock";
import {
  MOCK_INICIO_AMBOS_MODULOS,
  MOCK_INICIO_NO_AUTORIZADO,
  MOCK_INICIO_SIN_PERMISOS,
  MOCK_INICIO_SOLO_CONSULTA_PROMOCION,
} from "../lib/api/mocks/inicio.mock";

/**
 * ENTREGA A — pantallas con Supabase SIMULADO.
 * Evidencia en `evidencia/*.png`. Ninguna petición sale del navegador.
 */

const captura = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });

async function entrar(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
}

test("login: pantalla, validación de usuario y doble toque", async ({ page }) => {
  const mock = await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS } } });
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Mi comunidad late" })).toBeVisible();
  await expect(page.getByText("Almoloya del Río")).toBeVisible();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#166534");
  await expect(page.locator('form button[type="submit"]')).toHaveCSS("background-color", "rgb(22, 101, 52)");
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "Mi comunidad late", theme_color: "#166534", background_color: "#F4F8F5" });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: "192x192" }),
    expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
  ]));
  await expect(page.getByRole("button", { name: "Entrar" })).toBeDisabled();
  await page.screenshot(captura("01-login"));

  // Usuario inválido no llega a Supabase.
  await page.getByLabel("Usuario").fill("a");
  await page.getByLabel("Contraseña").fill("x");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.locator(".aviso")).toContainText("formato válido");
  expect(mock.logins).toBe(0);
  await page.screenshot(captura("02-login-usuario-invalido"));

  // Doble envío antes del siguiente render (dos `submit` seguidos): el cerrojo
  // síncrono `entrandoRef` deja pasar uno solo. Y tras el éxito el botón sigue
  // bloqueado hasta navegar, así que un tercer envío tampoco cuenta.
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  const form = page.locator("form");
  await form.dispatchEvent("submit");
  await form.dispatchEvent("submit");
  await form.dispatchEvent("submit");
  await page.waitForURL("**/inicio");
  expect(mock.logins).toBe(1);
  expect(mock.correos).toEqual(["coordinacion@micomunidadlate.click"]);
});

test("login: credenciales incorrectas y sin red dan mensajes distintos, sin enumerar cuentas", async ({ page }) => {
  await instalarSupabaseMock(page, { login: "credenciales", rpc: {} });
  await entrar(page);
  await expect(page.locator(".aviso")).toContainText("No pudimos entrar con esos datos");
  await page.screenshot(captura("03-login-credenciales"));

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await instalarSupabaseMock(page, { login: "red", rpc: {} });
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.locator(".aviso")).toContainText(/conexión|señal/i);
  await page.screenshot(captura("04-login-sin-red"));
});

test("inicio: menú por permisos con captura_inicio (ambos módulos)", async ({ page }) => {
  const mock = await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS } } });
  await entrar(page);
  await page.waitForURL("**/inicio");
  await expect(page.getByRole("link", { name: /Promoción del voto/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Defensa del voto/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Promotores/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Pendientes de este teléfono/ })).toBeVisible();
  await expect(page.getByText("MOCK — no es Supabase")).toBeVisible();
  await page.screenshot(captura("05-inicio-ambos-modulos"));

  // Una sola llamada a captura_inicio, sin argumentos, en el esquema public.
  const inicios = mock.rpcs.filter((r) => r.nombre === "captura_inicio");
  expect(inicios.length).toBe(1);
  expect(inicios[0]!.esquema).toBe("public");
  expect(inicios[0]!.body).toEqual({});

  // Navegar a los módulos NO vuelve a pedir captura_inicio ni llama otra RPC.
  await page.getByRole("link", { name: /Promoción del voto/ }).click();
  await expect(page.getByRole("heading", { name: "Promoción del voto" })).toBeVisible();
  await expect(page.getByText("Almoloya del Río", { exact: false }).first()).toBeVisible();
  await page.screenshot(captura("06-promocion-plantilla"));

  expect(mock.rpcs.map((r) => r.nombre)).toEqual(["captura_inicio"]);

  // Una recarga completa SÍ vuelve a pedir captura_inicio: los permisos no se
  // guardan en el teléfono a propósito (un permiso revocado no debe sobrevivir).
  await page.goto("/defensa");
  await expect(page.getByRole("heading", { name: "Defensa del voto" })).toBeVisible();
  await page.screenshot(captura("07-defensa"));
  expect(mock.rpcs.filter((r) => r.nombre === "captura_inicio").length).toBe(2);

  await page.goto("/cuenta");
  await expect(page.getByText("Almoloya del Río", { exact: false }).first()).toBeVisible();
  await page.screenshot(captura("08-cuenta-permisos"));
  // Desde la Entrega D, /defensa consulta además la versión organizativa
  // (defensa_api.get_catalogo_version). Ninguna otra RPC se dispara sola.
  expect(mock.rpcs.filter((r) => r.nombre === "captura_inicio").every((r) => r.esquema === "public")).toBe(true);
  expect(mock.rpcs.filter((r) => r.nombre === "get_catalogo_version").every((r) => r.esquema === "defensa_api")).toBe(true);
  expect(new Set(mock.rpcs.map((r) => r.nombre))).toEqual(new Set(["captura_inicio", "get_catalogo_version"]));
});

test("inicio: sólo consulta en Promoción", async ({ page }) => {
  await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: MOCK_INICIO_SOLO_CONSULTA_PROMOCION } } });
  await entrar(page);
  await page.waitForURL("**/inicio");
  await expect(page.getByRole("link", { name: /Promoción del voto/ })).toContainText("Sólo consulta");
  await expect(page.getByRole("link", { name: /Defensa del voto/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Promotores/ })).toHaveCount(0);
  await page.screenshot(captura("09-inicio-solo-consulta"));

  await page.goto("/defensa");
  await expect(page.locator(".aviso")).toContainText("Sin acceso");
  await page.screenshot(captura("10-defensa-sin-acceso"));
});

test("inicio: cuenta sin permisos vigentes", async ({ page }) => {
  await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: MOCK_INICIO_SIN_PERMISOS } } });
  await entrar(page);
  await page.waitForURL("**/inicio");
  await expect(page.locator(".aviso")).toContainText("no tiene permisos vigentes");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await page.screenshot(captura("11-inicio-sin-permisos"));
});

test("inicio: usuario Auth sin cuenta ligada (NO_AUTORIZADO) y reintento", async ({ page }) => {
  let intentos = 0;
  await instalarSupabaseMock(page, {
    login: "ok",
    rpc: {},
  });
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/captura_inicio", (route) => {
    intentos += 1;
    const body = intentos === 1 ? MOCK_INICIO_NO_AUTORIZADO : MOCK_INICIO_AMBOS_MODULOS;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await entrar(page);
  await expect(page.locator(".aviso")).toContainText("todavía no tiene cuenta activa");
  await page.screenshot(captura("12-inicio-no-autorizado"));

  await page.getByRole("button", { name: "Volver a intentar" }).click();
  await expect(page.getByRole("link", { name: /Promoción del voto/ })).toBeVisible();
  expect(intentos).toBe(2);
});

test("inicio: respuesta inválida del servidor no se toma como éxito", async ({ page }) => {
  await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: { ok: true, basura: 1 } } } });
  await entrar(page);
  await expect(page.locator(".aviso")).toContainText("inesperado");
  await page.screenshot(captura("13-inicio-respuesta-invalida"));
});

test("logout vuelve a login y limpia el inicio", async ({ page }) => {
  const mock = await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS } } });
  await entrar(page);
  await page.waitForURL("**/inicio");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL("**/login");
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
  // Sin sesión, una ruta protegida redirige a login y no pide RPC.
  const antes = mock.rpcs.length;
  await page.goto("/promocion");
  await page.waitForURL("**/login");
  expect(mock.rpcs.length).toBe(antes);
});
