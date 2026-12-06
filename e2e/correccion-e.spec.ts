import { test, expect, type Page } from "@playwright/test";
import { elegirContexto, entrar, fotoLeida, guardar, reconocerAviso } from "./apoyo/fotos-mock";

/**
 * CORRECCIÓN E — Supabase SIMULADO (ver `apoyo/fotos-mock.ts`).
 *  CE-1 contexto (`ldp:contexto:<usuario>`) se retira al salir / cambiar de cuenta; IndexedDB no se toca
 *  CE-2 cambio de cuenta con una subida en vuelo: nada de A se registra con B; A la recupera
 *  CE-3 REEMPLAZADA ≠ CONFIRMADA en pantalla
 *  CE-4 textos: consentimiento sólo local; IndexedDB sin cifrado adicional
 */
const captura = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });
const USUARIO_A = "00000000-0000-4000-8000-0000000000u1";
const USUARIO_B = "00000000-0000-4000-8000-0000000000u2";

async function salir(page: Page) {
  await page.goto("/inicio");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  // El botón primero cuenta pendientes (asíncrono): o aparece el aviso o ya estamos en /login.
  const aviso = page.getByTestId("salir-de-todos-modos");
  await expect(aviso.or(page.getByLabel("Usuario"))).toBeVisible();
  if (await aviso.count()) await aviso.click();
  await page.waitForURL("**/login");
}

const claveContexto = (page: Page, userId: string) => page.evaluate((k) => sessionStorage.getItem(k), `ldp:contexto:${userId}`);

test("CE-1: al cerrar sesión se retira el contexto elegido (destino y vínculo); la segunda cuenta no lo hereda; el borrador de A sigue en IndexedDB y A lo recupera", async ({ page }) => {
  await entrar(page);
  await elegirContexto(page);
  await reconocerAviso(page);
  await expect(page.getByText(/Sección 0151/).first()).toBeVisible();
  await expect(page.getByText(/VÍNCULO MOCK UNO/).first()).toBeVisible();
  await page.getByLabel(/Nombre completo/).fill("persona ficticia borrador");
  await page.waitForTimeout(1000); // autoguardado
  expect(await claveContexto(page, USUARIO_A)).not.toBeNull();

  await salir(page);
  expect(await claveContexto(page, USUARIO_A), "borrarContexto() al cerrar sesión").toBeNull();

  // Cuenta B, mismo teléfono, misma pestaña.
  await entrar(page, { userId: USUARIO_B });
  await reconocerAviso(page).catch(() => undefined);
  await page.goto("/captura/ocr");
  await expect(page.getByText("Falta elegir dónde va esta captura.")).toBeVisible();
  await expect(page.getByText(/VÍNCULO MOCK UNO/)).toHaveCount(0);
  await expect(page.getByText(/Sección 0151/)).toHaveCount(0);
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("");
  expect(await claveContexto(page, USUARIO_A)).toBeNull();
  expect(await claveContexto(page, USUARIO_B)).toBeNull();
  await page.screenshot(captura("58-segunda-cuenta-sin-contexto"));
  await page.goto("/cuenta");
  await expect(page.getByTestId("datos-locales").locator("dd").nth(0)).toHaveText("0"); // B no tiene borradores
  await salir(page);

  // Vuelve A: el borrador (IndexedDB) sigue; el contexto lo tiene el propio borrador, no sessionStorage.
  await entrar(page);
  await page.goto("/cuenta");
  await expect(page.getByTestId("datos-locales").locator("dd").nth(0)).toHaveText("1");
  await page.goto("/captura/ocr");
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("persona ficticia borrador");
  await expect(page.getByText(/VÍNCULO MOCK UNO/).first()).toBeVisible();
});

test("CE-2: cambio de cuenta mientras la SUBIDA de A está en vuelo: la respuesta no se registra ni se confirma con B; B no ve la foto; A vuelve y la termina con el mismo identificador", async ({ page }) => {
  const reg = await entrar(page);
  reg.storageRetrasoMs = 6000;
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await guardar(page);
  await page.goto("/pendientes");
  const fila = page.locator("[data-testid^='foto-']").first();
  await expect(fila).toHaveAttribute("data-estado", "AUTORIZADA", { timeout: 15_000 }); // subiendo (Storage tarda 4 s)
  const fotoId = (await fila.getAttribute("data-testid"))!.replace("foto-", "");
  await expect.poll(() => reg.subidas.length).toBeGreaterThanOrEqual(1); // una subida en vuelo (si la pantalla anterior inició otra y la recarga la cortó, también cuenta)

  // Sale A y entra B con la subida todavía en vuelo. Navegación INTERNA (sin recargar): el fetch de A sigue vivo
  // y su respuesta llegará cuando la sesión ya sea de B.
  await page.locator(".boton-atras").first().click();
  await page.waitForURL("**/inicio");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.getByTestId("salir-de-todos-modos").click();
  await page.waitForURL("**/login");
  const regB = await entrar(page, { userId: USUARIO_B });
  await page.getByRole("link", { name: /Pendientes de este teléfono/ }).click(); // sin recargar: la respuesta de A llega a esta misma página
  await page.waitForURL("**/pendientes");
  await expect(page.getByText("No hay capturas pendientes.")).toBeVisible();
  await page.waitForTimeout(7000); // Storage ya respondió a la subida iniciada por A
  await expect(page.locator("[data-testid^='foto-']")).toHaveCount(0);
  expect(regB.confirmaciones, "con la sesión de B no se confirma nada de A").toBe(0);
  expect(regB.subidas.length).toBe(0);
  await page.screenshot(captura("59-cambio-de-cuenta-subida-en-vuelo"));
  await salir(page);

  // A vuelve: la foto sigue con su identificador; resube a la misma ruta (409 = ya existe) y confirma.
  const regA = await entrar(page);
  regA.recibir.push(reg.recibir[0]!);
  regA.fotos.set(fotoId, { ...reg.fotos.get(fotoId)! }); // el servidor ya tenía la autorización y el objeto
  await page.goto("/pendientes");
  const filaA = page.locator(`[data-testid='foto-${fotoId}']`);
  await expect(filaA).toHaveAttribute("data-estado", "CONFIRMADA", { timeout: 15_000 });
  expect(regA.confirmaciones).toBeGreaterThanOrEqual(1);
  expect(new Set(regA.subidas.map((s) => s.url)).size).toBeLessThanOrEqual(1);
});

test("CE-3: una respuesta recuperada REEMPLAZADA se muestra como reemplazada, nunca como confirmada; RECHAZADA recuperada se muestra rechazada", async ({ page }) => {
  const reg = await entrar(page);
  reg.confirmarRecuperada = "REEMPLAZADA";
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await guardar(page);
  await page.goto("/pendientes");
  const fila = page.locator("[data-testid^='foto-']").first();
  await expect(fila).toHaveAttribute("data-estado", "REEMPLAZADA", { timeout: 15_000 });
  await expect(fila).toContainText("Foto reemplazada en el servidor");
  await expect(fila).toContainText("ya no es la foto vigente");
  await expect(fila).not.toContainText("Foto confirmada por el servidor");
  await expect(fila.getByTestId("verificacion-foto")).toHaveCount(0);
  await page.screenshot(captura("60-foto-reemplazada"));

  reg.confirmarRecuperada = "RECHAZADA";
  await page.goto("/captura/ocr");
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H903");
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  const rech = page.locator("[data-testid^='foto-'][data-estado='RECHAZADA']");
  await expect(rech).toHaveCount(1, { timeout: 15_000 });
  await expect(rech).toContainText("Foto rechazada por el servidor");
  await expect(rech).toContainText("el archivo lo subió otra sesión");
});

test("CE-4: la pantalla y el aviso dicen que el consentimiento se registra sólo en el teléfono y que IndexedDB no lleva cifrado adicional", async ({ page }) => {
  await entrar(page);
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await expect(page.getByTestId("alcance-consentimiento")).toContainText("no reciben un registro de consentimiento independiente");
  await expect(page.getByTestId("alcance-consentimiento")).toContainText("se registra en este teléfono");
  await page.goto("/privacidad");
  const texto = await page.locator("main").innerText();
  expect(texto).toMatch(/sin cifrado adicional de la aplicación/);
  expect(texto).toMatch(/no la transmiten como un registro de consentimiento independiente/);
  expect(texto).not.toMatch(/constancia permanente/i);
  await page.screenshot(captura("61-aviso-alcance-consentimiento"));
});
