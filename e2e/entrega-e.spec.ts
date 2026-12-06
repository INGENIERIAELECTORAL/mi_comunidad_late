import { test, expect } from "@playwright/test";
import { BUCKET, elegirContexto, entrar, fotoLeida, guardar, reconocerAviso } from "./apoyo/fotos-mock";

/**
 * ENTREGA E — fotografía privada de evidencia, consentimiento y protección
 * local, con Supabase SIMULADO en el navegador (ver `apoyo/fotos-mock.ts`).
 * Ninguna petición sale del navegador; ningún byte llega a un bucket real.
 */
const captura = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });

test("E-1: antes de la primera captura se exige leer el aviso (borrador) y Guardar queda bloqueado; el aviso no inventa responsable ni afirma acreditación INE", async ({ page }) => {
  await entrar(page);
  await elegirContexto(page);
  await expect(page.getByTestId("reconocimiento-aviso")).toBeVisible();
  await expect(page.getByTestId("boton-guardar")).toBeDisabled();
  await page.screenshot(captura("49-aviso-antes-de-capturar"));
  await expect(page.getByTestId("aceptar-aviso")).toBeDisabled();
  await page.getByTestId("leido-aviso").check();
  await page.getByTestId("aceptar-aviso").click();
  await expect(page.getByTestId("reconocimiento-aviso")).toHaveCount(0);
  await expect(page.getByTestId("boton-guardar")).toBeEnabled();
  // Recordado por usuario y teléfono: al recargar no se pide otra vez.
  await page.reload();
  await expect(page.getByTestId("boton-guardar")).toBeVisible();
  await expect(page.getByTestId("reconocimiento-aviso")).toHaveCount(0);

  await page.goto("/privacidad");
  await expect(page.getByRole("heading", { name: "Aviso de privacidad" })).toBeVisible();
  await expect(page.getByText("Borrador sujeto a revisión jurídica")).toBeVisible();
  await expect(page.locator("mark.por-definir").first()).toContainText("por definir en revisión jurídica");
  await expect(page.getByText(/No está afiliada al Instituto Nacional Electoral/)).toBeVisible();
  const texto = await page.locator("main").innerText();
  expect(texto).not.toMatch(/no se guardan datos personales/i);
  expect(texto).not.toMatch(/acreditad[oa] por el INE/i);
  await page.screenshot(captura("50-aviso-privacidad"));
});

test("E-2: OCR + consentimiento → captura recibida → foto solicitada (sha256, bytes, sin reemplazo) → subida a la ruta DEL SERVIDOR → confirmada; 'verificada' sólo cuando el acuse lo dice", async ({ page }) => {
  const reg = await entrar(page);
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await expect(page.getByTestId("evidencia-foto")).toBeVisible();
  await expect(page.getByText(/Leerla NO la guarda/)).toBeVisible();
  await page.getByTestId("consentimiento-foto").check();
  await page.screenshot(captura("51-consentimiento-foto"));
  await guardar(page);
  await expect(page.getByTestId("evidencia-ligada")).toBeVisible();
  await expect(page.getByTestId("confirmacion-captura")).toContainText("Guardada en este teléfono");

  await page.goto("/pendientes");
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  const fila = page.locator("[data-testid^='foto-']").first();
  await expect(fila).toHaveAttribute("data-estado", "CONFIRMADA", { timeout: 15_000 });
  await expect(fila).toContainText("Foto confirmada por el servidor");
  await expect(fila.getByTestId("verificacion-foto")).toContainText("Verificación de contenido pendiente");
  await expect(fila).not.toContainText("Verificada por el sistema interno");
  await page.screenshot(captura("52-foto-confirmada"));

  // Contrato con el servidor: UN foto_id (la solicitud es idempotente y puede repetirse si una respuesta se perdió al cambiar de pantalla), una subida a la ruta concedida, una confirmación.
  expect(reg.fotos.size).toBe(1);
  expect(reg.solicitudes).toBeGreaterThanOrEqual(1);
  const f = [...reg.fotos.values()][0]!;
  expect(f.captura_id).toBe(reg.recibir[0]);
  expect(f.tipo).toBe("INE_FRENTE");
  expect(f.mime).toBe("image/jpeg");
  expect(f.bytes).toBeGreaterThan(1000);
  expect(f.bytes).toBeLessThanOrEqual(3145728);
  expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(f.reemplazar).toBe(false);
  // Si la respuesta de la primera subida se perdió al cambiar de pantalla, la segunda va a la MISMA ruta y recibe 409 (ya existe): nunca una ruta distinta ni upsert.
  expect(reg.subidas.length).toBeGreaterThanOrEqual(1);
  expect(new Set(reg.subidas.map((s) => decodeURIComponent(s.url)))).toEqual(new Set([`/storage/v1/object/${BUCKET}/${reg.userId}/${f.captura_id}/${f.foto_id}.jpg`]));
  expect(reg.subidas[0]!.bytes).toBeGreaterThanOrEqual(f.bytes);
  expect(reg.subidas.every((s) => s.upsert !== "true")).toBe(true);
  expect(reg.confirmaciones).toBeGreaterThanOrEqual(1);

  // El verificador interno marcó el contenido: sólo entonces la UI dice "verificada", y sólo tras consultar el acuse.
  reg.contenido = "VERIFICADO";
  await fila.getByRole("button", { name: "Comprobar foto con el acuse" }).click();
  await expect(fila.getByTestId("verificacion-foto")).toContainText("Verificada por el sistema interno");
  expect(reg.estados).toBeGreaterThanOrEqual(1);
  await page.screenshot(captura("53-foto-verificada-por-acuse"));
});

test("E-3: sin la casilla de consentimiento, leer la credencial no guarda ninguna fotografía: la captura viaja sola", async ({ page }) => {
  const reg = await entrar(page);
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await expect(page.getByTestId("consentimiento-foto")).not.toBeChecked();
  await guardar(page);
  await expect(page.getByTestId("evidencia-ligada")).toHaveCount(0);
  await page.goto("/pendientes");
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator("[data-testid^='foto-']")).toHaveCount(0);
  expect(reg.solicitudes).toBe(0);
  expect(reg.subidas.length).toBe(0);
});

test("E-4: pérdida de conexión al subir → 'Subida sin confirmación' → el servidor dice que el objeto no está → se vuelve a subir con la MISMA ruta; un 409 cuenta como subida", async ({ page }) => {
  const reg = await entrar(page);
  reg.storageResponde = "red";
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await guardar(page);
  await page.goto("/pendientes");
  const fila = page.locator("[data-testid^='foto-']").first();
  await expect(fila).toHaveAttribute("data-estado", /SUBIDA_INCIERTA|AUTORIZADA/, { timeout: 15_000 });
  await expect(fila).toContainText(/Subida sin confirmación|subiendo/);
  await page.screenshot(captura("54-foto-subida-incierta"));
  expect(reg.confirmaciones).toBeGreaterThanOrEqual(1);
  const f = [...reg.fotos.values()][0]!;
  expect(f.estado).toBe("AUTORIZADA");
  expect(f.subida).toBe(false);

  // Vuelve la red: se reintenta la subida a la misma ruta y se confirma.
  reg.storageResponde = "ok";
  await page.getByRole("button", { name: "Enviar pendientes ahora" }).click();
  await expect(fila).toHaveAttribute("data-estado", "CONFIRMADA", { timeout: 15_000 });
  const rutas = new Set(reg.subidas.map((s) => s.url));
  expect(rutas.size).toBe(1);
  expect(reg.fotos.size, "un solo foto_id aunque la solicitud idempotente se repita tras un cambio de pantalla").toBe(1);

  // Segunda captura: Storage responde 409 (ya existe) → se toma como subida y se confirma.
  reg.storageResponde = "409";
  await page.goto("/captura/ocr");
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H902");
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.locator("[data-testid^='foto-'][data-estado='CONFIRMADA']")).toHaveCount(2, { timeout: 15_000 });
});

test("E-5: permiso denegado al solicitar la ruta → 'requiere atención', bytes conservados, sin reintentos solos; 'Reintentar foto' con el mismo identificador cuando se resuelve", async ({ page }) => {
  const reg = await entrar(page);
  reg.solicitarResponde = "NO_AUTORIZADO";
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await guardar(page);
  await page.goto("/pendientes");
  const fila = page.locator("[data-testid^='foto-']").first();
  await expect(fila).toHaveAttribute("data-estado", "REQUIERE_ATENCION", { timeout: 15_000 });
  await expect(fila).toContainText("requiere atención");
  await expect(fila).toContainText("Los bytes siguen en este teléfono");
  await page.screenshot(captura("55-foto-requiere-atencion"));
  const solicitudes = reg.solicitudes;
  await page.getByRole("button", { name: "Enviar pendientes ahora" }).click();
  await page.waitForTimeout(700);
  expect(reg.solicitudes).toBe(solicitudes);
  expect(reg.subidas.length).toBe(0);

  const fotoId = (await fila.getAttribute("data-testid"))!.replace("foto-", "");
  reg.solicitarResponde = "ok";
  await fila.getByRole("button", { name: "Reintentar foto" }).click();
  await expect(page.locator(`[data-testid='foto-${fotoId}']`)).toHaveAttribute("data-estado", "CONFIRMADA", { timeout: 15_000 });
  expect([...reg.fotos.keys()]).toEqual([fotoId]);
});

test("E-6: cerrar sesión con pendientes avisa y no destruye; otra cuenta en el mismo teléfono no ve nada; la cuenta original recupera su foto y la termina", async ({ page }) => {
  const reg = await entrar(page);
  reg.solicitarResponde = "NO_AUTORIZADO"; // la foto se queda detenida para que haya algo pendiente
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await guardar(page);
  await page.goto("/pendientes");
  await expect(page.locator("[data-testid^='foto-']").first()).toHaveAttribute("data-estado", "REQUIERE_ATENCION", { timeout: 15_000 });

  await page.goto("/inicio");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByTestId("aviso-salir-pendientes")).toContainText("sin acuse del servidor");
  await page.screenshot(captura("56-salir-con-pendientes"));
  await page.getByRole("button", { name: "Quedarme" }).click();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.getByTestId("salir-de-todos-modos").click();
  await page.waitForURL("**/login");

  // Otra cuenta, mismo teléfono.
  const regB = await entrar(page, { userId: "00000000-0000-4000-8000-0000000000u2" });
  await page.goto("/pendientes");
  await expect(page.getByText("No hay capturas pendientes.")).toBeVisible();
  await expect(page.locator("[data-testid^='foto-']")).toHaveCount(0);
  await page.goto("/cuenta");
  await expect(page.getByTestId("datos-locales")).toContainText("Fotos de evidencia en curso / con bytes aquí");
  await expect(page.getByTestId("datos-locales").locator("dd").nth(5)).toHaveText("0 / 0");
  expect(regB.solicitudes).toBe(0);
  await page.goto("/inicio");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL("**/login");

  // La cuenta original vuelve: la foto sigue ahí y, con permiso, termina.
  const regA = await entrar(page);
  regA.recibir.push(reg.recibir[0]!); // el servidor ya tenía la captura
  await page.goto("/pendientes");
  const fila = page.locator("[data-testid^='foto-']").first();
  await expect(fila).toHaveAttribute("data-estado", "REQUIERE_ATENCION");
  await fila.getByRole("button", { name: "Reintentar foto" }).click();
  await expect(fila).toHaveAttribute("data-estado", "CONFIRMADA", { timeout: 15_000 });
});

test("E-7: Tu cuenta muestra lo que hay en el teléfono; 'retirar lo que ya tiene acuse' no toca pendientes; 'borrar todo' exige confirmación y dice cuánto se pierde", async ({ page }) => {
  const reg = await entrar(page);
  reg.solicitarResponde = "NO_AUTORIZADO";
  await elegirContexto(page);
  await reconocerAviso(page);
  await fotoLeida(page);
  await page.getByTestId("consentimiento-foto").check();
  await guardar(page);
  await page.goto("/pendientes");
  await expect(page.locator("[data-testid^='foto-']").first()).toHaveAttribute("data-estado", "REQUIERE_ATENCION", { timeout: 15_000 });

  await page.goto("/cuenta");
  const panel = page.getByTestId("datos-locales");
  await expect(panel.locator("dd").nth(4)).toHaveText("1"); // acuse
  await expect(panel.locator("dd").nth(5)).toHaveText("1 / 1"); // foto en curso con bytes
  await page.screenshot(captura("57-datos-locales"));
  await page.getByTestId("retirar-seguro").click();
  await expect(panel.locator(".aviso")).toContainText("Nada pendiente se tocó");
  await expect(panel.locator("dd").nth(4)).toHaveText("1", { timeout: 3000 }); // el acuse se conserva: su foto sigue en curso
  await expect(panel.locator("dd").nth(5)).toHaveText("1 / 1");

  await page.getByTestId("destruir-todo").click();
  await expect(page.getByTestId("confirmar-destruir")).toContainText("Se perderían 1 elementos sin acuse");
  await page.getByTestId("confirmar-destruir-si").click();
  await expect(panel.locator("dd").nth(5)).toHaveText("0 / 0");
  await expect(panel.locator("dd").nth(4)).toHaveText("0");
});
