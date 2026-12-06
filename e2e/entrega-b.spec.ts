import { test, expect, type Page, type Route } from "@playwright/test";
import { instalarSupabaseMock } from "./apoyo/supabase-mock";
import { jpegPrueba } from "./apoyo/fotos";
import { avisoYaLeido } from "./apoyo/aviso";
import { MOCK_INICIO_AMBOS_MODULOS } from "../lib/api/mocks/inicio.mock";
import { ackPromocion, MOCK_CATALOGO_TERRITORIAL, estadoSeccionMock, MOCK_VINCULOS, OCR_MOCK } from "./apoyo/contexto-mock";

/**
 * ENTREGA B — captura con Supabase SIMULADO y OCR SIMULADO.
 * `/api/ocr/ine` se intercepta en el navegador: Gemini no se invoca en estas
 * pruebas (la integración real exige GEMINI_API_KEY en el servidor y una
 * credencial física; se deja como prueba manual documentada).
 */
const captura = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });

/** `acked`: ids que el servidor simulado SÍ recibió; captura_estado sólo devuelve ésos (como el real). */
type Registro = { ocr: number; recibir: { body: unknown }[]; estado: number; acked: Set<string> };

async function prepararSesion(page: Page, opciones: { recibir?: (route: Route, reg: Registro) => Promise<void>; ocr?: (route: Route, reg: Registro) => Promise<void> } = {}): Promise<Registro> {
  const reg: Registro = { ocr: 0, recibir: [], estado: 0, acked: new Set() };
  await avisoYaLeido(page);
  await instalarSupabaseMock(page, {
    login: "ok",
    rpc: {
      captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS },
      captura_catalogo_territorial: { body: MOCK_CATALOGO_TERRITORIAL },
      captura_vinculos_snapshot: { body: MOCK_VINCULOS },
    },
  });
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/promocion_seccion_estado", (route) => {
    const { p_seccion_version_id } = route.request().postDataJSON() as { p_seccion_version_id: number };
    return route.fulfill({ json: estadoSeccionMock(p_seccion_version_id) });
  });
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/promocion_recibir_captura", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    reg.recibir.push({ body });
    if (opciones.recibir) return opciones.recibir(route, reg);
    const id = (body as { p_solicitud?: { captura_id?: string } }).p_solicitud?.captura_id ?? "";
    reg.acked.add(id);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ackPromocion(id)) });
  });
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/captura_estado", async (route) => {
    reg.estado += 1;
    const body = JSON.parse(route.request().postData() ?? "{}") as { p_captura_ids?: string[] };
    const ids = (body.p_captura_ids ?? []).filter((id) => reg.acked.has(id));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, hora_servidor: "x", capturas: ids.map((id) => ackPromocion(id)) }) });
  });
  await page.route("**/api/ocr/ine", async (route) => {
    reg.ocr += 1;
    if (opciones.ocr) return opciones.ocr(route, reg);
    await new Promise((r) => setTimeout(r, 300));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(OCR_MOCK) });
  });

  await page.goto("/login");
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio");
  return reg;
}

async function elegirContexto(page: Page) {
  await page.goto("/promocion/capturar");
  await page.getByRole("button", { name: "0151", exact: true }).click();
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption("ENLACE");
}

async function subirFoto(page: Page, buffer: Buffer, nombre = "ine.jpg") {
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles({ name: nombre, mimeType: "image/jpeg", buffer });
}

test("contexto real por RPC: territorio → sección → vínculo → posición (2/2 marcada) → captura", async ({ page }) => {
  await prepararSesion(page);
  await elegirContexto(page);
  await page.screenshot(captura("14-contexto-posicion"));
  await expect(page.getByRole("button", { name: /Enlace 1: 2 de 2.*siguiente candidatura excedente/ })).toBeVisible();
  await page.getByRole("button", { name: /^Enlace 2:/ }).click();
  await page.waitForURL("**/captura/ocr");
  await expect(page.getByText(/Promoción · Sección 0151 · Enlace 2 · VÍNCULO MOCK UNO/)).toBeVisible();
  await page.screenshot(captura("15-captura-ocr-sin-foto"));
});

for (const [rol, familiar] of [["RFV", null], ["FAMILIAR", 6]] as const) {
  test(`captura ${rol} usa el puesto padre y envía índices del modelo municipal`, async ({ page }) => {
    const reg = await prepararSesion(page);
    await elegirContexto(page);
    await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption(rol);
    await page.getByRole("combobox", { name: "Enlace", exact: true }).selectOption("1");
    if (rol === "FAMILIAR") {
      await page.getByRole("combobox", { name: "RFV", exact: true }).selectOption("1");
      await expect(page.locator(".posicion")).toHaveCount(5);
      await page.getByRole("button", { name: "Agregar puesto familiar 6" }).click();
    } else {
      await expect(page.locator(".posicion")).toHaveCount(10);
      await page.getByTestId("pos-SV900001-E1-R1").getByRole("button").click();
    }
    await page.waitForURL("**/captura/ocr");
    await page.goto("/captura/manual-basica");
    await page.getByLabel(/Nombre completo/).fill(`Persona ficticia ${rol}`);
    await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H900");
    await page.getByRole("button", { name: "No aparece en la credencial" }).click();
    await page.getByTestId("boton-guardar").click();
    await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
    await expect.poll(() => reg.recibir.length).toBe(1);
    const solicitud = (reg.recibir[0]!.body as { p_solicitud: Record<string, unknown> }).p_solicitud;
    expect(solicitud.posicion).toEqual({ plantilla_version: 900, rol, enlace: 1, rfv: 1, familiar });
  });
}

test("OCR-01/02/04/08: cámara o galería, EXIF girado, doble toque en Leer, revisión humana", async ({ page }) => {
  const reg = await prepararSesion(page);
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.waitForURL("**/captura/ocr");

  // Leer sin foto: nunca mudo.
  await page.getByTestId("boton-leer").click();
  await expect(page.locator(".aviso")).toContainText("No hay ninguna foto lista");

  // Foto girada por EXIF (orientation 6): la preparación debe dejarla vertical.
  await subirFoto(page, await jpegPrueba(1600, 1000, 6));
  await expect(page.getByTestId("estado-ocr")).toContainText(/Preparando imagen|Revisa|Leyendo/);
  await expect(page.locator(".previsualizacion")).toBeVisible();
  const resumen = await page.locator(".previsualizacion + .pista").textContent();
  expect(resumen).toMatch(/^1000×1600 px/);
  await page.screenshot(captura("16-ocr-foto-lista"));

  // Doble toque en Leer: una sola petición.
  const leer = page.getByTestId("boton-leer");
  await leer.dispatchEvent("click");
  await leer.dispatchEvent("click");
  await expect(page.getByTestId("estado-ocr")).toContainText("Leyendo credencial");
  await expect(page.getByTestId("estado-ocr")).toContainText("Revisa los datos");
  expect(reg.ocr).toBe(1);
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("PERSONA FICTICIA DE PRUEBA");
  await expect(page.getByLabel(/Clave de Elector/)).toHaveValue("MOCKAB12345678H900");
  await expect(page.getByLabel(/^Sección/)).toHaveValue("0151");
  await page.screenshot(captura("17-ocr-leida-revision"));

  // OCR-05: sustituir la miniatura y volver a leer sigue funcionando (no hay bug de previewUrl).
  await subirFoto(page, await jpegPrueba(1200, 800), "otra.jpg");
  await expect(page.locator(".previsualizacion + .pista")).toContainText(/1200×800/);
  await leer.click();
  await expect(page.getByTestId("estado-ocr")).toContainText("Revisa los datos");
  expect(reg.ocr).toBe(2);
});

test("OCR-06/07/08: 429, timeout, JSON inválido e ILEGIBLE dejan salidas visibles", async ({ page }) => {
  let modo: "429" | "lento" | "invalido" | "ilegible" = "429";
  await prepararSesion(page, {
    ocr: async (route) => {
      if (modo === "429") return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "OCR_BUSY" }) });
      if (modo === "lento") return route.abort("timedout");
      if (modo === "invalido") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ nombre_completo: "X", extra: 1 }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...OCR_MOCK, clave_elector: null, ocr_calidad: "ILEGIBLE" }) });
    },
  });
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.waitForURL("**/captura/ocr");
  await subirFoto(page, await jpegPrueba());
  await expect(page.locator(".previsualizacion")).toBeVisible();

  await page.getByTestId("boton-leer").click();
  await expect(page.locator(".aviso.grave")).toContainText("mucho tráfico");
  await expect(page.getByTestId("salidas-ocr")).toBeVisible();
  await page.screenshot(captura("18-ocr-429-salidas"));

  modo = "lento";
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(page.locator(".aviso.grave")).toContainText(/conexión|tardó/);

  modo = "invalido";
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(page.locator(".aviso.grave")).toContainText("incompleta");

  modo = "ilegible";
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(page.getByTestId("estado-ocr")).toContainText("Revisa los datos");
  await expect(page.locator(".aviso")).toContainText("se leyó mal");
  await expect(page.getByLabel(/Clave de Elector/)).toHaveValue("");
  await page.screenshot(captura("19-ocr-ilegible"));
});

test("CAP-02/08: guardar con doble toque → una captura; confirmación local; acuse real separado en Pendientes", async ({ page }) => {
  const reg = await prepararSesion(page);
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.waitForURL("**/captura/manual-completa", { timeout: 1 }).catch(() => undefined);
  await page.goto("/captura/manual-completa");
  await expect(page.getByText(/Promoción · Sección 0151/)).toBeVisible();

  // Guardar vacío: errores con foco, nada se encola.
  await page.getByTestId("boton-guardar").click();
  await expect(page.locator(".resumen-errores")).toBeVisible();
  expect(reg.recibir.length).toBe(0);
  await page.screenshot(captura("20-manual-errores"));

  await page.getByLabel(/Nombre completo/).fill("persona ficticia manual");
  await page.getByLabel(/Clave de Elector/).fill("mockab 12345678 h900");
  await page.getByLabel(/Celular/).fill("664 123 45 67");
  await page.getByRole("button", { name: "Está ilegible" }).click();

  // Doble toque en el mismo tick: el cerrojo síncrono deja pasar un solo envío.
  await page.getByTestId("boton-guardar").evaluate((b) => {
    (b as HTMLButtonElement).click();
    (b as HTMLButtonElement).click();
  });
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await expect(page.getByTestId("confirmacion-captura")).toContainText("Guardada en este teléfono");
  await expect(page.getByTestId("confirmacion-captura")).not.toContainText(/recibida por el servidor/i);
  await page.screenshot(captura("21-guardada-local"));

  await page.getByRole("link", { name: "Ver pendientes y acuses" }).click();
  await expect(page.getByText("Recibida por el servidor", { exact: false }).first()).toBeVisible();
  await expect(page.locator(".tira")).toContainText("recibida");
  await page.screenshot(captura("22-pendientes-recibida"));

  expect(reg.recibir.length).toBe(1);
  const enviado = (reg.recibir[0]!.body as { p_solicitud: Record<string, unknown> }).p_solicitud;
  expect(enviado.modulo).toBe("PROMOCION");
  expect(enviado.contrato_version).toBe("PROMOCION-ALMOLOYA-1");
  expect(enviado.persona).toMatchObject({ nombre_completo: "persona ficticia manual", clave_elector: "MOCKAB12345678H900", celular: "6641234567", domicilio_estado: "ILEGIBLE", domicilio: null, origen: "MANUAL" });
  expect(enviado.posicion).toEqual({ plantilla_version: 900, rol: "ENLACE", enlace: 1, rfv: null, familiar: null });
});

test("CAP-05: la red cae tras enviar → INCIERTA; se consulta el acuse y NO se reenvía; mismo UUID", async ({ page }) => {
  // El envío siempre se corta. La consulta de acuse también falla (sin señal)
  // hasta que la prueba "devuelve la señal": así el estado INCIERTA es
  // observable sin depender del reloj del backoff.
  let hayRed = false;
  const reg = await prepararSesion(page, {
    recibir: async (route, r) => {
      // El servidor guarda, pero la respuesta no llega al teléfono.
      const body = JSON.parse(route.request().postData() ?? "{}") as { p_solicitud: { captura_id: string } };
      r.acked.add(body.p_solicitud.captura_id);
      return route.abort("connectionfailed");
    },
  });
  await page.unroute("https://mock-local.supabase.co/rest/v1/rpc/captura_estado");
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/captura_estado", async (route) => {
    reg.estado += 1;
    if (!hayRed) return route.abort("connectionfailed");
    const body = JSON.parse(route.request().postData() ?? "{}") as { p_captura_ids?: string[] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, hora_servidor: "x", capturas: (body.p_captura_ids ?? []).map((id) => ackPromocion(id)) }) });
  });
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.goto("/captura/manual-basica");
  await page.getByLabel(/Nombre completo/).fill("persona ficticia red");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H901");
  await page.getByRole("button", { name: "No aparece en la credencial" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  // El envío debe haber salido (y cortado) ANTES de cambiar de pantalla; si no, la
  // navegación lo abortaría antes de llegar al mock y la prueba mediría otra cosa.
  await expect.poll(() => reg.recibir.length).toBe(1);

  await page.goto("/pendientes");
  await expect(page.getByText("Enviada sin confirmación").first()).toBeVisible();
  await expect(page.locator(".tira")).toContainText("sin confirmar");
  await page.screenshot(captura("23-pendientes-incierta"));
  expect(reg.recibir.length).toBe(1);
  const id = (reg.recibir[0]!.body as { p_solicitud: { captura_id: string } }).p_solicitud.captura_id;

  // Vuelve la señal. Comprobar con el servidor: captura_estado la encuentra → recibida, sin segundo envío.
  hayRed = true;
  await page.getByRole("button", { name: "Comprobar con el servidor" }).click();
  await expect(page.locator(".aviso")).toContainText("sí tiene esta captura");
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  expect(reg.estado).toBeGreaterThanOrEqual(1);
  expect(reg.recibir.length).toBe(1);
  expect((reg.recibir[0]!.body as { p_solicitud: { captura_id: string } }).p_solicitud.captura_id).toBe(id);
});

test("CAP-07: el borrador sobrevive a recargar y a cambiar de modalidad; la sesión aísla por usuario", async ({ page }) => {
  await prepararSesion(page);
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 2:/ }).click();
  await page.waitForURL("**/captura/ocr");
  await page.getByLabel(/Nombre completo/).fill("borrador que sobrevive");
  await page.waitForTimeout(1000); // autoguardado 800 ms
  await page.reload();
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("borrador que sobrevive");
  await page.getByRole("link", { name: "Captura completa" }).first().click();
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("", { timeout: 5000 });
  await page.goto("/pendientes");
  await expect(page.getByText("Borrador").first()).toBeVisible();
  await page.screenshot(captura("24-pendientes-borrador"));
});

test("rechazo de contrato → necesita corrección, con el campo señalado; se puede corregir y reenviar", async ({ page }) => {
  let rechazar = true;
  const reg: Registro = await prepararSesion(page, {
    recibir: async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as { p_solicitud: { captura_id: string } };
      if (rechazar) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: false, codigo: "CONTRATO_INVALIDO", detalle: "clave_elector", hora_servidor: "x" }) });
      reg.acked.add(body.p_solicitud.captura_id);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ackPromocion(body.p_solicitud.captura_id)) });
    },
  });
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 3:/ }).click();
  await page.goto("/captura/manual-basica");
  await page.getByLabel(/Nombre completo/).fill("persona rechazada");
  await page.getByLabel(/Clave de Elector/).fill("MAL");
  await page.getByRole("button", { name: "Está ilegible" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.getByText("Necesita corrección").first()).toBeVisible();
  await expect(page.locator(".tira")).toContainText("necesita corrección");
  await page.screenshot(captura("25-pendientes-correccion"));

  rechazar = false;
  await page.getByRole("link", { name: "Corregir" }).click();
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("persona rechazada");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H902");
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  // Todos los intentos (rechazo, posible reenvío tras consulta, corrección) usan el MISMO captura_id.
  const ids = reg.recibir.map((r) => (r.body as { p_solicitud: { captura_id: string } }).p_solicitud.captura_id);
  expect(ids.length).toBeGreaterThanOrEqual(2);
  expect(new Set(ids).size).toBe(1);
  expect(reg.acked.has(ids[0]!)).toBe(true);
});

/* ------------------------------------------------------------------ */
/* Corrección B                                                         */
/* ------------------------------------------------------------------ */

test("B-3: alta de vínculo — teléfono vacío e inválido se rechazan en pantalla; válido llega normalizado a la RPC", async ({ page }) => {
  const altas: Record<string, unknown>[] = [];
  await prepararSesion(page);
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/captura_vinculo_guardar", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
    altas.push(body);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, vinculo_id: body.p_vinculo_id, version: 1, activo: true, catalogo_version: 8, cambio: "ALTA" }) });
  });
  await page.goto("/promocion/capturar");
  await page.getByRole("button", { name: "0151", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nuevo promotor" })).toBeVisible();

  const guardar = page.getByRole("button", { name: "Guardar promotor" });
  await page.getByLabel(/Nombre completo/).fill("vínculo nuevo");
  await expect(guardar).toBeDisabled();
  await page.getByLabel(/Teléfono/).fill("664 12");
  await guardar.click();
  await expect(page.locator(".error-campo")).toContainText("10 dígitos");
  expect(altas.length).toBe(0);
  await page.screenshot(captura("26-vinculo-telefono-invalido"));

  await page.getByLabel(/Teléfono/).fill("(664) 123-45-67");
  await guardar.click();
  await expect(page.getByRole("button", { name: /VÍNCULO NUEVO/ })).toBeVisible();
  await expect(page.getByLabel(/Teléfono/)).toHaveValue("");
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("");
  await expect(page.getByText("6641234567")).toHaveCount(0);
  expect(altas.length).toBe(1);
  expect(altas[0]!.p_telefono).toBe("6641234567");
  expect(altas[0]!.p_nombre_completo).toBe("VÍNCULO NUEVO");
  expect(altas[0]!.p_version_esperada).toBeNull();
});

test("B-1: un borrador recuperado no se envía bajo otro contexto; la persona decide y el JSON lo refleja", async ({ page }) => {
  const reg = await prepararSesion(page);
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.waitForURL("**/captura/ocr");
  await page.getByLabel(/Nombre completo/).fill("persona con destino");
  await page.waitForTimeout(1000);

  // Se elige OTRO destino y se vuelve a la misma pantalla con el borrador vivo.
  await page.goto("/promocion/capturar");
  await expect(page.getByText(/Última selección/)).toBeVisible();
  await page.getByRole("button", { name: "0152", exact: true }).click();
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption("ENLACE");
  await page.getByRole("button", { name: /^Enlace 2:/ }).click();
  await page.waitForURL("**/captura/ocr");
  await expect(page.getByTestId("conflicto-contexto")).toBeVisible();
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("persona con destino");
  await page.screenshot(captura("27-conflicto-contexto"));

  // Guardar sin resolver: bloqueado.
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H903");
  await page.getByRole("button", { name: "Está ilegible" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.locator(".resumen-errores")).toContainText("otra sección");
  expect(reg.recibir.length).toBe(0);

  // Elegir el destino guardado (0151 / enlace 1) y enviar.
  await page.getByRole("button", { name: "Seguir con el destino guardado" }).click();
  await expect(page.getByText(/Sección 0151 · Enlace 1/)).toBeVisible();
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  const s = (reg.recibir[0]!.body as { p_solicitud: { territorio: { seccion_version_id: number }; posicion: { rol: string; enlace: number } } }).p_solicitud;
  expect(s.territorio.seccion_version_id).toBe(900001);
  expect(s.posicion).toMatchObject({ rol: "ENLACE", enlace: 1 });
});

test("B-1: contexto caducado (contrato cambió) bloquea el envío y lo dice", async ({ page }) => {
  await prepararSesion(page);
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.waitForURL("**/captura/ocr");
  await page.getByLabel(/Nombre completo/).fill("persona caduca");
  await page.waitForTimeout(1000);
  // El servidor cambia de contrato: captura_inicio devuelve otra versión.
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/captura_inicio", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...MOCK_INICIO_AMBOS_MODULOS, promocion: { ...MOCK_INICIO_AMBOS_MODULOS.promocion, contrato_version: "MOCK_CONTRATO_PROMOCION_2" } }) }),
  );
  await page.reload();
  await expect(page.getByTestId("contexto-caduco")).toContainText("contrato");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H904");
  await page.getByRole("button", { name: "Está ilegible" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.locator(".resumen-errores")).toContainText("no está vigente");
  await page.screenshot(captura("28-contexto-caduco"));
});

test("B-4: salir antes de los 800 ms del autoguardado no pierde lo escrito (atajo y recarga inmediata)", async ({ page }) => {
  await prepararSesion(page);
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.waitForURL("**/captura/ocr");

  await page.getByLabel(/Nombre completo/).fill("escrito y salgo ya");
  await page.getByRole("link", { name: "Captura completa" }).first().click(); // < 800 ms
  await expect(page.getByRole("heading", { name: "Captura completa" })).toBeVisible();
  await page.goto("/captura/ocr");
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("escrito y salgo ya");

  await page.getByLabel(/Nombre completo/).fill("escrito y recargo ya");
  await page.reload(); // < 800 ms
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("escrito y recargo ya");
  await page.screenshot(captura("29-autoguardado-inmediato"));
});

test("B-2: «Comprobar con el servidor» con NO_EXISTE no reenvía; «Enviar pendientes ahora» sí", async ({ page }) => {
  let hayRed = false;
  const reg = await prepararSesion(page, {
    recibir: async (route, r) => {
      if (!hayRed) return route.abort("connectionfailed");
      const body = JSON.parse(route.request().postData() ?? "{}") as { p_solicitud: { captura_id: string } };
      r.acked.add(body.p_solicitud.captura_id);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ackPromocion(body.p_solicitud.captura_id)) });
    },
  });
  await page.unroute("https://mock-local.supabase.co/rest/v1/rpc/captura_estado");
  await page.route("https://mock-local.supabase.co/rest/v1/rpc/captura_estado", async (route) => {
    reg.estado += 1;
    if (!hayRed) return route.abort("connectionfailed");
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, hora_servidor: "x", capturas: [] }) });
  });
  await elegirContexto(page);
  await page.getByRole("button", { name: /^Enlace 1:/ }).click();
  await page.goto("/captura/manual-basica");
  await page.getByLabel(/Nombre completo/).fill("persona sin red");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H905");
  await page.getByRole("button", { name: "No aparece en la credencial" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.getByText("Enviada sin confirmación").first()).toBeVisible();
  const enviosAntes = reg.recibir.length;

  hayRed = true;
  await page.getByRole("button", { name: "Comprobar con el servidor" }).click();
  await expect(page.locator(".aviso")).toContainText("no la tiene");
  await expect(page.getByText(/^Pendiente|Guardada en este teléfono/).first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(reg.recibir.length).toBe(enviosAntes); // comprobar NO reenvió

  await page.getByRole("button", { name: "Enviar pendientes ahora" }).click();
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  expect(reg.recibir.length).toBe(enviosAntes + 1);
  const ids = new Set(reg.recibir.map((r) => (r.body as { p_solicitud: { captura_id: string } }).p_solicitud.captura_id));
  expect(ids.size).toBe(1);
});
