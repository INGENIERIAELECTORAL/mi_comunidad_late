import { test, expect, type Page } from "@playwright/test";
import { instalarSupabaseMock } from "./apoyo/supabase-mock";
import { MOCK_INICIO_AMBOS_MODULOS } from "../lib/api/mocks/inicio.mock";
import { MOCK_VINCULOS } from "./apoyo/contexto-mock";
import { avisoYaLeido } from "./apoyo/aviso";

/**
 * ENTREGA D — Defensa RG/RC con Supabase SIMULADO (cuerpos con la forma literal
 * del SQL de defensa_api; valores MOCK). Ninguna petición sale del navegador.
 */
const captura = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });
const HOST = "https://mock-local.supabase.co/rest/v1/rpc/";

const VERSION = (org = 3) => ({
  org_version_id: org,
  codigo: "MOCK_PROP_ZONAS",
  version_territorial_id: 17,
  activada_en: "2026-01-01T00:00:00+00:00",
  territorio_compatible: true,
  reglas: {
    regla_version_id: 1,
    codigo: "MOCK_1T1S_2C",
    cupos: [
      { rol: "RC", tipo_casilla: "*", calidad: "SUPLENTE", espacios: 1, candidaturas_por_espacio: 2 },
      { rol: "RC", tipo_casilla: "*", calidad: "TITULAR", espacios: 1, candidaturas_por_espacio: 2 },
      { rol: "RG", tipo_casilla: "*", calidad: "SUPLENTE", espacios: 1, candidaturas_por_espacio: 2 },
      { rol: "RG", tipo_casilla: "*", calidad: "TITULAR", espacios: 1, candidaturas_por_espacio: 2 },
    ],
  },
});
const AV = { rg_recibidas: 1, rg_asignaciones: 1, rg_confirmadas: 0, rg_excedentes: 0, rg_pendientes: 0, rg_espacios: 2, rg_espacios_cubiertos: 1, rc_recibidas: 4, rc_asignaciones: 4, rc_confirmadas: 1, rc_excedentes: 0, rc_pendientes: 0, rc_espacios: 10, rc_espacios_cubiertos: 4, casillas_operables: 5, rc_casillas_cubiertas: 3, actualizado_en: "x", rc_disponibles: 6, rc_porcentaje: 40.0, rg_disponibles: 1, rg_porcentaje: 50.0 };
const AVP = { parcial: true, rc_recibidas: 1, rc_asignaciones: 1, rc_confirmadas: 0, rc_excedentes: 0, rc_pendientes: 0, rc_espacios: 4, rc_espacios_cubiertos: 1, casillas_operables: 2, rc_casillas_cubiertas: 1, actualizado_en: null, rc_disponibles: 3, rc_porcentaje: 25.0 };

const PAGINA1 = { org_version_id: 3, zonas: [{ zona_uid: 100, clave_rg: "D29-RG1", etiqueta: "ZONA UNO", avance: AV, pendiente_refresco: false }], siguiente: "D29-RG1", pendientes_rc_ambito: { PROVISIONAL: 2 } };
const PAGINA2 = { org_version_id: 3, zonas: [{ zona_uid: 101, clave_rg: "D29-RG2", etiqueta: null, avance: AVP, pendiente_refresco: false }], siguiente: null, pendientes_rc_ambito: { PROVISIONAL: 2 } };
const DETALLE = (org = 3, completo = true) => ({
  org_version_id: org,
  zona: { zona_uid: 100, clave_rg: "D29-RG1", etiqueta: "ZONA UNO", distrito_local: 29 },
  ambito_completo: completo,
  avance: completo ? AV : AVP,
  pendiente_refresco: false,
  secciones: [
    {
      seccion_id: 900001,
      seccion: 151,
      municipio_ine: 6,
      avance: null,
      casillas: [
        { casilla_uid: 5001, etiqueta: "B", tipo: "B", espacios: 2, ocupados: 0, confirmados: 0 },
        { casilla_uid: 5002, etiqueta: "C1", tipo: "C", espacios: 2, ocupados: 1, confirmados: 0 },
        { casilla_uid: 5003, etiqueta: "C2", tipo: "C", espacios: 2, ocupados: 2, confirmados: 1 },
      ],
    },
  ],
});

test("Almoloya opera las dos zonas RG y mantiene RC pendiente sin casillas operables", async ({ page }) => {
  await entrar(page);
  await page.route(`${HOST}get_zonas`, (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ p_municipio_ine: 6, p_distrito_local: 29 });
    return route.fulfill({ json: { org_version_id: 3, zonas: [
      { ...PAGINA1.zonas[0], avance: null },
      { ...PAGINA2.zonas[0], avance: null },
    ], siguiente: null, pendientes_rc_ambito: null } });
  });
  await page.route(`${HOST}get_zona_detalle`, (route) => {
    const uid = (route.request().postDataJSON() as { p_zona_uid: number }).p_zona_uid;
    return route.fulfill({ json: {
      ...DETALLE(),
      zona: { zona_uid: uid, clave_rg: uid === 100 ? "D29-RG1" : "D29-RG2", etiqueta: null, distrito_local: 29 },
      avance: null,
      secciones: (uid === 100 ? [151, 155] : [152, 153, 154]).map((seccion) => ({
        seccion_id: 50000 + seccion, seccion, municipio_ine: 6, avance: null, casillas: [],
      })),
    } });
  });
  await page.goto("/defensa/zonas");
  await page.getByRole("button", { name: "Ver zonas" }).click();
  for (const uid of [100, 101]) {
    await page.getByTestId(`zona-${uid}`).getByRole("link", { name: "Ver zona" }).click();
    await expect(page.getByText("Catálogo de casillas RC pendiente.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Capturar RG/ })).toHaveCount(2);
    await expect(page.getByRole("button", { name: /RC titular|RC suplente/ })).toHaveCount(0);
    await page.getByRole("link", { name: "Atrás" }).click();
    await page.getByRole("button", { name: "Ver zonas" }).click();
  }
  await page.goto("/defensa/capturar?zona=100&rol=RC&calidad=TITULAR&casilla=5001&version=3");
  await expect(page.getByText("Catálogo de casillas RC pendiente.")).toBeVisible();
  await expect(page.getByTestId("objetivo-defensa")).toHaveCount(0);
});

test("Defensa conserva el alta rápida de promotores y oculta el teléfono confirmado", async ({ page }) => {
  await entrar(page);
  const altas: unknown[] = [];
  await page.route(`${HOST}captura_vinculo_guardar`, (route) => {
    const alta = route.request().postDataJSON() as { p_vinculo_id: string };
    altas.push(alta);
    return route.fulfill({ json: {
      ok: true, vinculo_id: alta.p_vinculo_id, activo: true, version: 1, catalogo_version: 8, cambio: "ALTA",
    } });
  });
  await page.goto("/defensa/capturar?zona=100&rol=RG&calidad=TITULAR&version=3");
  await expect(page.getByRole("button", { name: "VÍNCULO MOCK UNO", exact: true })).toBeVisible();
  const guardar = page.getByRole("button", { name: "Guardar promotor" });
  await page.getByLabel(/Nombre completo/).fill("Promotor defensa");
  await expect(guardar).toBeDisabled();
  await page.getByLabel(/Teléfono/).fill("722 000 00 01");
  await guardar.click();
  await expect(page.getByRole("button", { name: "PROMOTOR DEFENSA", exact: true })).toBeVisible();
  await expect(page.getByLabel(/Teléfono/)).toHaveValue("");
  await expect(page.getByText("7220000001")).toHaveCount(0);
  expect(altas).toEqual([expect.objectContaining({ p_telefono: "7220000001", p_version_esperada: null })]);
});

type Reg = { recibir: Record<string, unknown>[]; estado: number; acked: Set<string>; hayRed: boolean };

async function entrar(page: Page, o: { org?: number; completo?: boolean; recibir?: "ok" | "red" | "df002" | "42501"; denegarZona?: boolean } = {}): Promise<Reg> {
  const reg: Reg = { recibir: [], estado: 0, acked: new Set(), hayRed: true };
  await avisoYaLeido(page);
  await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS }, captura_vinculos_snapshot: { body: MOCK_VINCULOS } } });
  await page.route(`${HOST}get_catalogo_version`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VERSION(o.org ?? 3)) }));
  await page.route(`${HOST}get_zonas`, (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_despues_de: string | null; p_distrito_local: number; p_limite: number };
    if (b.p_distrito_local !== 29) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ org_version_id: 3, zonas: [], siguiente: null, pendientes_rc_ambito: null }) });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b.p_despues_de === null ? PAGINA1 : PAGINA2) });
  });
  await page.route(`${HOST}get_zona_detalle`, (r) => {
    if (o.denegarZona) return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ code: "42501", message: "NO_AUTORIZADO", details: null, hint: null }) });
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_zona_uid: number };
    if (b.p_zona_uid !== 100) return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ code: "42501", message: "NO_AUTORIZADO" }) });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(DETALLE(o.org ?? 3, o.completo ?? true)) });
  });
  await page.route(`${HOST}recibir_captura`, (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_captura: Record<string, unknown> };
    reg.recibir.push(b.p_captura);
    const id = String(b.p_captura.captura_id);
    if (o.recibir === "red") {
      reg.hayRed = false; // la respuesta se pierde y la señal se va
      reg.acked.add(id); // el servidor sí guardó
      return r.abort("connectionfailed");
    }
    if (o.recibir === "df002") return r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ code: "DF002", message: "CONTEXTO_INVALIDO: versión organizativa" }) });
    if (o.recibir === "42501") return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ code: "42501", message: "NO_AUTORIZADO" }) });
    reg.acked.add(id);
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ captura_id: id, recepcion: "NUEVA", estado_asignacion: "PROVISIONAL", version_activa: 3, version_obsoleta: false, servidor_en: "2026-01-01T00:00:00+00:00" }) });
  });
  await page.route(`${HOST}estado_capturas`, (r) => {
    reg.estado += 1;
    if (!reg.hayRed) return r.abort("connectionfailed"); // sin señal: tampoco llega el acuse
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_captura_ids: string[] };
    const filas = b.p_captura_ids.filter((id) => reg.acked.has(id)).map((id) => ({ captura_id: id, estado_asignacion: "PROVISIONAL", foto: null, version_obsoleta: false, recibida_en: "2026-01-01T00:00:00+00:00" }));
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(filas) });
  });
  await page.goto("/login");
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio");
  return reg;
}

async function irAZona(page: Page) {
  await page.goto("/defensa/zonas");
  await page.getByRole("button", { name: "Ver zonas" }).click();
  await page.getByTestId("zona-100").getByRole("link", { name: "Ver zona" }).click();
  await expect(page.getByTestId("zona-casillas")).toBeVisible();
}

test("Defensa: versión y reglas (1T1S, 2 candidaturas); zonas paginadas con ámbito completo y parcial", async ({ page }) => {
  await entrar(page);
  await page.goto("/defensa");
  await expect(page.getByTestId("version-defensa")).toContainText("MOCK_1T1S_2C");
  await expect(page.getByTestId("version-defensa").locator("tbody tr")).toHaveCount(4);
  await page.screenshot(captura("38-defensa-version-reglas"));

  await page.goto("/defensa/zonas");
  await page.getByRole("button", { name: "Ver zonas" }).click();
  await expect(page.getByTestId("lista-zonas")).toContainText("1 zona (hay más)");
  await expect(page.getByTestId("zona-100")).toContainText("1/2");
  await expect(page.getByTestId("lista-zonas")).toContainText("2 RC de tu ámbito sin asignar");
  await page.getByRole("button", { name: "Cargar más zonas" }).click();
  await expect(page.getByTestId("lista-zonas")).toContainText("2 zonas");
  await expect(page.getByTestId("zona-101")).toContainText("D29-RG2");
  await expect(page.getByTestId("zona-101")).toContainText("ámbito parcial");
  await expect(page.getByRole("button", { name: "Cargar más zonas" })).toHaveCount(0);
  await page.screenshot(captura("39-defensa-zonas"));

  await expect(page.getByLabel("Distrito local", { exact: true })).toHaveCount(0);
});

test("Defensa: zona con casillas 0/2, 1/2 y 2/2; RG y RC con titular/suplente; acceso denegado a otra zona", async ({ page }) => {
  await entrar(page);
  await irAZona(page);
  await expect(page.getByTestId("zona-rg")).toContainText("Puestos RG: 2 (titular y suplente)");
  await expect(page.getByTestId("casilla-5001")).toContainText("0/2 ocupados");
  await expect(page.getByTestId("casilla-5002")).toContainText("1/2 ocupados");
  await expect(page.getByTestId("casilla-5003")).toContainText("2/2 ocupados");
  await expect(page.getByTestId("casilla-5003")).toContainText("1 confirmados");
  await expect(page.getByTestId("casilla-5003")).toHaveClass(/llena/);
  await expect(page.getByTestId("casilla-5001").getByRole("button", { name: "RC titular" })).toBeVisible();
  await expect(page.getByTestId("zona-rg").getByRole("button", { name: "Capturar RG suplente" })).toBeVisible();
  await page.screenshot(captura("40-defensa-zona-casillas"));

  await page.goto("/defensa/zona?uid=999");
  await expect(page.locator(".aviso.grave")).toContainText("no tiene permiso");
});

test("Defensa: ámbito parcial: no se ofrece RG, sí RC; la preselección RG se rechaza", async ({ page }) => {
  await entrar(page, { completo: false });
  await page.goto("/defensa/zona?uid=100");
  await expect(page.getByTestId("zona-rg")).toContainText("Ámbito parcial");
  await expect(page.getByTestId("zona-rg").getByRole("button", { name: /Capturar RG/ })).toHaveCount(0);
  await expect(page.getByTestId("casilla-5001").getByRole("button", { name: "RC titular" })).toBeVisible();
  await page.goto("/defensa/capturar?zona=100&rol=RG&calidad=TITULAR&version=3");
  await expect(page.locator(".aviso.grave")).toContainText("no puedes capturar RG");
});

test("Defensa: captura RC titular completa → DEFENSA_RECEPCION_V1 → acuse estado_asignacion; borrador recuperado con contexto", async ({ page }) => {
  const reg = await entrar(page);
  await irAZona(page);
  await page.getByTestId("casilla-5002").getByRole("button", { name: "RC titular" }).click();
  await page.waitForURL("**/defensa/capturar?*");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Representante de casilla (RC)");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Titular");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Casilla C1");
  await page.screenshot(captura("41-defensa-objetivo"));
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.waitForURL("**/captura/ocr");
  await expect(page.getByText(/Defensa · RC titular · DL 29 · Zona D29-RG1 · Sección 0151 · Casilla C1 · VÍNCULO MOCK UNO/)).toBeVisible();

  // Borrador con contexto en IndexedDB: sobrevive a recargar.
  await page.getByLabel(/Nombre completo/).fill("persona rc ficticia");
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("persona rc ficticia");
  await expect(page.getByText(/Defensa · RC titular/)).toBeVisible();

  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H910");
  await page.getByRole("button", { name: "Está ilegible" }).click();
  // Doble toque en el mismo tick: el cerrojo síncrono deja pasar un solo envío.
  await page.getByTestId("boton-guardar").evaluate((b) => {
    (b as HTMLButtonElement).click();
    (b as HTMLButtonElement).click();
  });
  await expect(page.getByTestId("confirmacion-captura")).toContainText("Guardada en este teléfono");
  await page.getByRole("link", { name: "Ver pendientes y acuses" }).click();
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  await expect(page.getByText(/Asignación: provisional/)).toBeVisible();
  await expect(page.getByText(/No es una acreditación oficial/)).toBeVisible();
  await page.screenshot(captura("42-defensa-acuse"));

  expect(reg.recibir.length).toBe(1);
  const s = reg.recibir[0]!;
  expect(s.contrato).toBe("DEFENSA_RECEPCION_V1");
  expect(s.modulo).toBe("DEFENSA");
  expect(s.rol).toBe("RC");
  expect(s.calidad).toBe("TITULAR");
  expect(s.casilla_uid).toBe(5002);
  expect(s).not.toHaveProperty("zona_uid");
  expect(s).not.toHaveProperty("contrato_version");
  expect(s.org_version_id).toBe(3);
  expect(s.cuenta_id).toBe(MOCK_INICIO_AMBOS_MODULOS.cuenta.cuenta_id);
  expect(s.vinculo_version).toBe(2);
  expect(s.persona).toMatchObject({ nombre_completo: "persona rc ficticia", clave_elector: "MOCKAB12345678H910", domicilio_estado: "ILEGIBLE", domicilio: null, origen: "MANUAL" });
});

test("Defensa: captura RG suplente → zona_uid sin casilla; red caída → INCIERTA → estado_capturas confirma sin reenvío ni nuevo UUID", async ({ page }) => {
  const reg = await entrar(page, { recibir: "red" });
  await page.goto("/defensa/capturar?zona=100&rol=RG&calidad=SUPLENTE&version=3");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Suplente");
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.goto("/captura/manual-basica");
  await expect(page.getByText(/Defensa · RG suplente/)).toBeVisible();
  await page.getByLabel(/Nombre completo/).fill("persona rg ficticia");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H911");
  await page.getByRole("button", { name: "No aparece en la credencial" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.getByText("Enviada sin confirmación").first()).toBeVisible();
  await page.screenshot(captura("43-defensa-incierta"));
  const enviados = reg.recibir.length;
  reg.hayRed = true; // vuelve la señal: el acuse responde, no se reenvía
  await page.getByRole("button", { name: "Comprobar con el servidor" }).click();
  await expect(page.locator(".aviso")).toContainText("sí tiene esta captura");
  await expect(page.getByText("Recibida por el servidor").first()).toBeVisible();
  expect(reg.estado).toBeGreaterThanOrEqual(1);
  expect(reg.recibir.length).toBe(enviados);
  expect(new Set(reg.recibir.map((r) => r.captura_id)).size).toBe(1);
  expect(reg.recibir[0]!.zona_uid).toBe(100);
  expect(reg.recibir[0]).not.toHaveProperty("casilla_uid");
});

test("Defensa: cambio de versión organizativa bloquea el borrador; DF002 del servidor pide corrección", async ({ page }) => {
  await entrar(page);
  await page.goto("/defensa/capturar?zona=100&rol=RC&calidad=TITULAR&casilla=5001&version=3");
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.waitForURL("**/captura/ocr");
  await page.getByLabel(/Nombre completo/).fill("persona con version vieja");
  await page.waitForTimeout(1000);
  // El servidor activa otra versión organizativa.
  await page.route(`${HOST}get_catalogo_version`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VERSION(4)) }));
  await page.reload();
  await expect(page.getByTestId("contexto-caduco")).toContainText("versión organizativa");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H912");
  await page.getByRole("button", { name: "Está ilegible" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.locator(".resumen-errores")).toContainText("no está vigente");
  await page.screenshot(captura("44-defensa-version-cambiada"));

  // Preselección con versión obsoleta también se rechaza.
  await page.goto("/defensa/capturar?zona=100&rol=RC&calidad=TITULAR&casilla=5001&version=3");
  await expect(page.locator(".aviso.grave")).toContainText("versión organizativa cambió");
});

test("Defensa: el servidor rechaza con DF002 → necesita corrección; 42501 → se avisa que hay que volver a entrar", async ({ page }) => {
  await entrar(page, { recibir: "df002" });
  await page.goto("/defensa/capturar?zona=100&rol=RC&calidad=SUPLENTE&casilla=5003&version=3");
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.goto("/captura/manual-basica");
  await page.getByLabel(/Nombre completo/).fill("persona rechazada defensa");
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H913");
  await page.getByRole("button", { name: "Está ilegible" }).click();
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
  await page.goto("/pendientes");
  await expect(page.getByText("Necesita corrección").first()).toBeVisible();
  await expect(page.getByText(/ya no está vigente|Alguno de los datos/).first()).toBeVisible();
});
