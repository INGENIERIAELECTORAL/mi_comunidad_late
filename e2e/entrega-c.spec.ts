import { test, expect, type Page } from "@playwright/test";
import { avisoYaLeido } from "./apoyo/aviso";
import { instalarSupabaseMock } from "./apoyo/supabase-mock";
import { MOCK_INICIO_AMBOS_MODULOS } from "../lib/api/mocks/inicio.mock";
import { ID_VINCULO, MOCK_AVANCE, MOCK_CATALOGO_TERRITORIAL, MOCK_SECCION_ESTADO, MOCK_VINCULOS } from "./apoyo/contexto-mock";

const RPC = "https://mock-local.supabase.co/rest/v1/rpc/";
const json = (cuerpo: unknown) => ({ json: cuerpo });
const evidencia = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });
const SECCION_ESTADO = {
  ...MOCK_SECCION_ESTADO,
  resumen: {
    ...MOCK_SECCION_ESTADO.resumen,
    enlaces_cubiertos: 2,
    posiciones_cubiertas: 2,
    candidaturas_provisionales: 3,
    excedentes: 1,
    retenidas: 1,
    capturas_recibidas: 5,
  },
  ocupacion: [["SV900001-E1", 2, 1, 0], ["SV900001-E2", 1, 0, 1]],
};

async function entrar(page: Page) {
  await avisoYaLeido(page);
  const mock = await instalarSupabaseMock(page, {
    login: "ok",
    rpc: {
      captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS },
      captura_catalogo_territorial: { body: MOCK_CATALOGO_TERRITORIAL },
      captura_vinculos_snapshot: { body: MOCK_VINCULOS },
      promocion_seccion_estado: { body: SECCION_ESTADO },
    },
  });
  await page.goto("/login");
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio");
  return mock;
}

test("la sección usa IDs del catálogo y muestra puestos, candidaturas, excedentes y retenidas por separado", async ({ page }) => {
  const mock = await entrar(page);
  await page.goto("/promocion/seccion");
  for (const numero of ["0151", "0152", "0153", "0154", "0155"]) {
    await expect(page.getByRole("button", { name: numero, exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "0151", exact: true }).click();
  const resumen = page.getByTestId("resumen-seccion");
  await expect(resumen).toContainText(/2\s*\/\s*610/);
  await expect(page.locator(".posicion")).toHaveCount(10);
  await expect(page.locator(".posicion.cubierta")).toHaveCount(2);
  await expect(page.getByTestId("pos-SV900001-E1")).toContainText("2/2 · cubierta");
  await expect(page.getByTestId("pos-SV900001-E1")).toContainText("1 excedente");
  await expect(page.getByTestId("pos-SV900001-E2")).toContainText("1 retenida");
  await expect(page.getByTestId("pos-SV900001-E3")).toContainText("0/2 · libre");
  expect(mock.rpcs.find((r) => r.nombre === "captura_catalogo_territorial")?.body).toEqual({
    p_modulo: "PROMOCION", p_version_id: 17, p_municipio_clave: 6, p_distrito_local: 29,
  });
  expect(mock.rpcs.find((r) => r.nombre === "promocion_seccion_estado")?.body).toEqual({ p_seccion_version_id: 900001 });
  await page.screenshot(evidencia("promocion-seccion"));

  await page.getByTestId("pos-SV900001-E3").getByRole("button").click();
  await page.waitForURL("**/promocion/capturar?*");
  await page.getByRole("button", { name: "VÍNCULO MOCK UNO", exact: true }).click();
  await page.getByRole("button", { name: "Capturar en ese puesto" }).click();
  await page.waitForURL("**/captura/ocr");
  await expect(page.getByText(/Sección 0151 · Enlace 3 · VÍNCULO MOCK UNO/)).toBeVisible();
});

test("avance en vivo: cinco secciones desde cero y cobertura familiar separada de registros extra", async ({ page }) => {
  await entrar(page);
  const llamadas: unknown[] = [];
  let respuesta: Record<string, unknown> = MOCK_AVANCE;
  await page.route(RPC + "promocion_avance_resumen", (route) => {
    llamadas.push(route.request().postDataJSON());
    return route.fulfill(json(respuesta));
  });
  await page.goto("/promocion/avance");
  const total = page.getByTestId("avance-total");
  await expect(total).toContainText(/0\s*\/\s*2[\s,]?745/);
  await expect(total).not.toContainText("2254");
  const secciones = page.getByTestId("avance-secciones");
  for (const numero of ["0151", "0152", "0153", "0154", "0155"]) await expect(secciones).toContainText(numero);
  expect(llamadas).toEqual([{ p_desglose: "TOTAL" }]);
  await page.screenshot(evidencia("promocion-avance"));

  respuesta = {
    ...MOCK_AVANCE,
    total: { ...MOCK_AVANCE.total, enlaces: 1, rfv: 1, familiares: 7, familiares_cobertura: 5, cubiertas: 7, candidaturas: 10 },
    porcentaje: 0.3,
    secciones: MOCK_AVANCE.secciones.map((s) => s.numero === 151 ? {
      ...s,
      resumen: { ...s.resumen, enlaces_cubiertos: 1, rfv_cubiertos: 1, familiares_cubiertos: 7, familiares_cobertura_minima: 5, posiciones_cubiertas: 7, candidaturas_provisionales: 10 },
    } : s),
  };
  await page.getByRole("button", { name: "Actualizar" }).click();
  await expect(total).toContainText(/7\s*\/\s*2[\s,]?745/);
  await expect(total).toContainText(/5\s*\/\s*2[\s,]?250/);
});

test("promotores: alta incierta conserva el UUID y el teléfono desaparece tras confirmar", async ({ page }) => {
  await entrar(page);
  const altas: Record<string, unknown>[] = [];
  const filas = [[ID_VINCULO, "VÍNCULO MOCK UNO", "6640000000", true, 2]];
  let version = 7;
  await page.route(RPC + "captura_vinculos_snapshot", (route) => route.fulfill(json({ ...MOCK_VINCULOS, version, vinculos: filas })));
  await page.route(RPC + "captura_vinculo_guardar", (route) => {
    const alta = route.request().postDataJSON() as { p_vinculo_id: string; p_nombre_completo: string; p_telefono: string };
    altas.push(alta);
    if (altas.length === 1) {
      filas.push([alta.p_vinculo_id, alta.p_nombre_completo, alta.p_telefono, true, 1]);
      version += 1;
      return route.abort("connectionfailed");
    }
    return route.fulfill(json({ ok: true, vinculo_id: alta.p_vinculo_id, version: 1, activo: true, catalogo_version: version, cambio: "SIN_CAMBIOS" }));
  });
  await page.goto("/vinculos");
  const lista = page.getByTestId("lista-vinculos");
  await expect(lista).toContainText("VÍNCULO MOCK UNO");
  await expect(lista).not.toContainText("6640000000");
  const alta = page.getByTestId("alta-vinculo");
  const guardar = alta.getByRole("button", { name: /Guardar promotor|Dar de alta/ });
  await alta.getByLabel(/Nombre completo/).fill("Promotor dos");
  await alta.getByLabel(/Teléfono/).fill("664 000 00 02");
  await guardar.click();
  await expect(page.locator(".aviso.grave")).toBeVisible();
  await expect(alta.getByLabel(/Teléfono/)).toHaveValue("6640000002");
  await guardar.click();
  await expect(alta.getByLabel(/Nombre completo/)).toHaveValue("");
  await expect(alta.getByLabel(/Teléfono/)).toHaveValue("");
  await expect(lista.getByText("PROMOTOR DOS", { exact: true })).toHaveCount(1);
  await expect(lista).not.toContainText("6640000002");
  await expect(page.getByRole("button", { name: /Editar|guardar cambios|desactivar|reactivar|eliminar/i })).toHaveCount(0);
  expect(altas).toHaveLength(2);
  expect(altas[0]).toMatchObject({ p_telefono: "6640000002", p_version_esperada: null });
  expect(altas[1]).toEqual(altas[0]);
});

test("un alta en el catálogo no pierde el borrador ni cambia su promotor", async ({ page }) => {
  await entrar(page);
  await page.goto("/promocion/capturar");
  await page.getByRole("button", { name: "0151", exact: true }).click();
  await page.getByRole("button", { name: "VÍNCULO MOCK UNO", exact: true }).click();
  await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption("ENLACE");
  await page.getByTestId("pos-SV900001-E2").getByRole("button").click();
  await page.waitForURL("**/captura/ocr");
  await page.getByLabel(/Nombre completo/).fill("borrador antes del alta");
  await page.waitForTimeout(1000);
  await page.route(RPC + "captura_vinculos_snapshot", (route) => route.fulfill(json({
    ...MOCK_VINCULOS, version: 9,
    vinculos: [...MOCK_VINCULOS.vinculos, ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "PROMOTOR NUEVO", "6640000002", true, 1]],
  })));
  await page.goto("/vinculos");
  await expect(page.getByTestId("lista-vinculos")).toContainText("PROMOTOR NUEVO");
  await page.goto("/captura/ocr");
  await expect(page.getByLabel(/Nombre completo/)).toHaveValue("borrador antes del alta");
  await expect(page.getByText(/Enlace 2 · VÍNCULO MOCK UNO/)).toBeVisible();
});

test("el avance rechaza el desglose ajeno y permite recuperar la consulta", async ({ page }) => {
  await entrar(page);
  let intentos = 0;
  await page.route(RPC + "promocion_avance_resumen", (route) => {
    intentos += 1;
    if (intentos === 1) return route.fulfill(json({ ...MOCK_AVANCE, desglose: "MUNICIPIO" }));
    if (intentos === 2) return route.abort("connectionfailed");
    return route.fulfill(json(MOCK_AVANCE));
  });
  await page.goto("/promocion/avance");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByTestId("avance-total")).toHaveCount(0);
  await page.getByRole("button", { name: /Actualizar|Reintentar/ }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByTestId("avance-total")).toHaveCount(0);
  await page.getByRole("button", { name: /Actualizar|Reintentar/ }).click();
  await expect(page.getByTestId("avance-total")).toBeVisible();
});

test("preselección legítima, manipulada y obsoleta se verifican contra el catálogo", async ({ page }) => {
  await entrar(page);
  const url = (sv: string, numero: string, version = 17) =>
    `/promocion/capturar?sv=${sv}&numero=${numero}&municipio=6&distrito=29&version=${version}&posicion=SV900001-E2`;
  await page.goto(url("900001", "151"));
  await expect(page.getByRole("button", { name: "VÍNCULO MOCK UNO", exact: true })).toBeVisible();
  await page.goto(url("123456", "151"));
  await expect(page.locator(".aviso.grave")).toContainText("no existe en el catálogo");
  await expect(page.getByRole("button", { name: "0151", exact: true })).toBeVisible();
  await page.goto(url("900001", "152"));
  await expect(page.locator(".aviso.grave")).toContainText("no coincide");
  await page.goto(url("900001", "151", 7));
  await expect(page.locator(".aviso.grave")).toContainText("versión del territorio cambió");
  await page.goto("/promocion/capturar?sv=abc&numero=x");
  await expect(page.getByRole("button", { name: "0151", exact: true })).toBeVisible();
});

test("cerrar sesión descarta el catálogo de promotores de memoria", async ({ page }) => {
  await entrar(page);
  let segundaCuenta = false;
  const llamadas: (number | null)[] = [];
  await page.route(RPC + "captura_vinculos_snapshot", (route) => {
    const b = route.request().postDataJSON() as { p_version_local: number | null };
    llamadas.push(b.p_version_local);
    return route.fulfill(json({ ...MOCK_VINCULOS, version: segundaCuenta ? 1 : 7, vinculos: segundaCuenta ? [] : MOCK_VINCULOS.vinculos }));
  });
  await page.goto("/vinculos");
  await expect(page.getByTestId("lista-vinculos")).toContainText("VÍNCULO MOCK UNO");
  await page.getByRole("link", { name: "Atrás" }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL("**/login");
  segundaCuenta = true;
  await page.getByLabel("Usuario").fill("otra.cuenta");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio");
  await page.getByRole("link", { name: /Promotores/ }).click();
  await expect(page.getByTestId("lista-vinculos")).toHaveCount(0);
  expect(llamadas.at(-1)).toBeNull();
});
