import { test, expect, type Page } from "@playwright/test";
import { instalarSupabaseMock } from "./apoyo/supabase-mock";
import { MOCK_INICIO_AMBOS_MODULOS } from "../lib/api/mocks/inicio.mock";
import { MOCK_VINCULOS } from "./apoyo/contexto-mock";

/**
 * CORRECCIÓN D — Supabase SIMULADO (cuerpos con la forma literal del SQL de
 * defensa_api; valores MOCK). Ninguna petición sale del navegador.
 *  D-1 consultar ≠ capturar (RG en toda la zona, RC por sección)
 *  D-2 navegación rápida entre zonas y casillas con respuestas fuera de orden
 *  D-4 fallo de vínculos visible y reintentable sin perder el objetivo
 * (D-3, aislamiento de versiones entre cuentas, va en pruebas unitarias.)
 */
const captura = (nombre: string) => ({ path: `test-results/evidencia/${nombre}.png`, fullPage: true });
const HOST = "https://mock-local.supabase.co/rest/v1/rpc/";
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const VERSION = {
  org_version_id: 3,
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
};
const AV = { rg_recibidas: 1, rg_asignaciones: 1, rg_confirmadas: 0, rg_excedentes: 0, rg_pendientes: 0, rg_espacios: 2, rg_espacios_cubiertos: 1, rc_recibidas: 4, rc_asignaciones: 4, rc_confirmadas: 1, rc_excedentes: 0, rc_pendientes: 0, rc_espacios: 10, rc_espacios_cubiertos: 4, casillas_operables: 5, rc_casillas_cubiertas: 3, actualizado_en: "x", rc_disponibles: 6, rc_porcentaje: 40.0, rg_disponibles: 1, rg_porcentaje: 50.0 };

const casillas = (base: number) => [
  { casilla_uid: base + 1, etiqueta: "B", tipo: "B", espacios: 2, ocupados: 0, confirmados: 0 },
  { casilla_uid: base + 2, etiqueta: "C1", tipo: "C", espacios: 2, ocupados: 1, confirmados: 0 },
];

/** Las casillas de este fixture son sintéticas y sirven para verificar un catálogo operable futuro. */
const DETALLES: Record<number, unknown> = {
  100: {
    org_version_id: 3,
    zona: { zona_uid: 100, clave_rg: "D29-RG1", etiqueta: "ZONA UNO", distrito_local: 29 },
    ambito_completo: true,
    avance: AV,
    pendiente_refresco: false,
    secciones: [
      { seccion_id: 900001, seccion: 151, municipio_ine: 6, avance: null, casillas: casillas(5000) },
      { seccion_id: 900002, seccion: 155, municipio_ine: 6, avance: null, casillas: casillas(6000) },
    ],
  },
  101: {
    org_version_id: 3,
    zona: { zona_uid: 101, clave_rg: "D29-RG2", etiqueta: "ZONA DOS", distrito_local: 29 },
    ambito_completo: true,
    avance: AV,
    pendiente_refresco: false,
    secciones: [{ seccion_id: 900003, seccion: 152, municipio_ine: 6, avance: null, casillas: casillas(7000) }],
  },
};
const ZONAS = { org_version_id: 3, zonas: [100, 101].map((uid) => ({ zona_uid: uid, clave_rg: uid === 100 ? "D29-RG1" : "D29-RG2", etiqueta: null, avance: AV, pendiente_refresco: false })), siguiente: null, pendientes_rc_ambito: null };

/** Consulta en Almoloya y captura en otro municipio. */
const INICIO_MIXTO = {
  ...MOCK_INICIO_AMBOS_MODULOS,
  permisos: [
    { modulo: "DEFENSA", accion: "CAPTURAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 7, ambito_legado_id: null },
    { modulo: "DEFENSA", accion: "CONSULTAR", alcance_tipo: "DISTRITO_LOCAL", entidad: 15, alcance_ref: 29, ambito_legado_id: null },
  ],
};

type Reg = { detalle: { uid: number; t: number }[]; snapshots: number; retrasoDetalle: (uid: number, n: number) => number; fallarSnapshot: number };

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function entrar(page: Page, o: { inicio?: unknown } = {}): Promise<Reg> {
  const reg: Reg = { detalle: [], snapshots: 0, retrasoDetalle: () => 0, fallarSnapshot: 0 };
  await instalarSupabaseMock(page, { login: "ok", rpc: { captura_inicio: { body: o.inicio ?? MOCK_INICIO_AMBOS_MODULOS }, captura_vinculos_snapshot: { body: MOCK_VINCULOS } } });
  await page.route(`${HOST}get_catalogo_version`, (r) => r.fulfill(json(VERSION)));
  await page.route(`${HOST}get_zonas`, (r) => r.fulfill(json(ZONAS)));
  await page.route(`${HOST}get_zona_detalle`, async (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_zona_uid: number };
    const n = reg.detalle.filter((d) => d.uid === b.p_zona_uid).length + 1;
    reg.detalle.push({ uid: b.p_zona_uid, t: Date.now() });
    const d = DETALLES[b.p_zona_uid];
    if (!d) return r.fulfill(json({ code: "42501", message: "NO_AUTORIZADO" }, 403));
    const ms = reg.retrasoDetalle(b.p_zona_uid, n);
    if (ms > 0) await espera(ms);
    return r.fulfill(json(d));
  });
  await page.route(`${HOST}captura_vinculos_snapshot`, (r) => {
    reg.snapshots += 1;
    if (reg.fallarSnapshot > 0) {
      reg.fallarSnapshot -= 1;
      return r.abort("connectionfailed");
    }
    return r.fulfill(json(MOCK_VINCULOS));
  });
  await page.goto("/login");
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio");
  return reg;
}

/** Cambia los parámetros de la URL sin desmontar la pantalla (como un enlace interno). */
const irSinRecargar = (page: Page, url: string) => page.evaluate((u) => window.history.pushState(null, "", u), url);

test("D-1: consultar Almoloya y capturar en otro municipio no da acceso a RG ni a RC", async ({ page }) => {
  await entrar(page, { inicio: INICIO_MIXTO });
  await page.goto("/defensa/zona?uid=100");
  await expect(page.getByTestId("zona-casillas")).toBeVisible();
  await expect(page.getByTestId("zona-rg").getByRole("button", { name: /Capturar RG/ })).toHaveCount(0);
  await expect(page.getByTestId("casilla-5001")).toContainText("Casilla B");
  await expect(page.getByTestId("casilla-5001").getByRole("button", { name: /RC/ })).toHaveCount(0);
  await page.screenshot(captura("45-defensa-permisos-captura"));
  for (const destino of ["RG&calidad=TITULAR", "RC&calidad=TITULAR&casilla=5001"]) {
    await page.goto("/defensa/capturar?zona=100&rol=" + destino + "&version=3");
    await expect(page.locator(".aviso.grave")).toContainText("sólo puede consultar");
    await expect(page.getByTestId("objetivo-defensa")).toHaveCount(0);
  }
});

test("D-1: con CAPTURAR en Almoloya se ofrecen RG y las casillas del fixture operable", async ({ page }) => {
  await entrar(page);
  await page.goto("/defensa/zona?uid=100");
  await expect(page.getByTestId("zona-rg").getByRole("button", { name: "Capturar RG titular" })).toBeVisible();
  await expect(page.getByTestId("casilla-6001").getByRole("button", { name: "RC suplente" })).toBeVisible();
  await expect(page.getByTestId("rg-solo-consulta")).toHaveCount(0);
});

test("D-2: cambiar de zona mientras la anterior sigue cargando: la respuesta tardía de la zona 100 no pisa a la 101", async ({ page }) => {
  const reg = await entrar(page);
  reg.retrasoDetalle = (uid) => (uid === 100 ? 2500 : 0);
  await page.goto("/defensa/zona?uid=100");
  await expect(page.getByRole("status")).toContainText("Consultando la zona");
  await irSinRecargar(page, "/defensa/zona?uid=101");
  await expect(page.getByRole("heading", { name: "Zona D29-RG2" })).toBeVisible();
  await expect(page.getByTestId("seccion-152")).toBeVisible();
  await expect(page.getByTestId("casilla-7001")).toBeVisible();
  // Llega (tarde) la respuesta de la zona 100: la pantalla sigue en la 101.
  await page.waitForTimeout(3000);
  expect(reg.detalle.map((d) => d.uid)).toEqual([100, 101]);
  await expect(page.getByRole("heading", { name: "Zona D29-RG2" })).toBeVisible();
  await expect(page.getByTestId("seccion-151")).toHaveCount(0);
  await expect(page.getByTestId("casilla-5001")).toHaveCount(0);
  await page.screenshot(captura("46-defensa-navegacion-zonas"));

  // Y al revés: volver a la 100 (ya sin retraso) consulta de nuevo y pinta la 100, aunque hubiera habido una consulta anterior en vuelo.
  reg.retrasoDetalle = () => 0;
  await irSinRecargar(page, "/defensa/zona?uid=100");
  await expect(page.getByRole("heading", { name: "Zona D29-RG1" })).toBeVisible();
  await expect(page.getByTestId("seccion-155")).toBeVisible();
  expect(reg.detalle.map((d) => d.uid)).toEqual([100, 101, 100]);
});

test("D-2: cambiar de casilla antes de que termine la verificación: no se puede continuar a OCR hasta que la nueva selección esté verificada; la respuesta vieja no habilita nada", async ({ page }) => {
  const reg = await entrar(page);
  reg.retrasoDetalle = (_uid, n) => (n === 1 ? 2500 : 0); // la primera verificación tarda; la segunda, no
  await page.goto("/defensa/capturar?zona=100&rol=RC&calidad=TITULAR&casilla=5001&version=3");
  await expect(page.getByRole("status")).toContainText("Verificando");
  await expect(page.getByTestId("objetivo-defensa")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /VÍNCULO MOCK UNO/ })).toHaveCount(0, { timeout: 500 });

  await irSinRecargar(page, "/defensa/capturar?zona=100&rol=RC&calidad=SUPLENTE&casilla=5002&version=3");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Casilla C1");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Suplente");
  await expect(page.getByRole("button", { name: /VÍNCULO MOCK UNO/ })).toBeVisible();
  // Llega tarde la respuesta de la primera verificación (casilla 5001 titular): no cambia el objetivo.
  await page.waitForTimeout(3000);
  expect(reg.detalle.length).toBe(2);
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Casilla C1");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Suplente");
  await expect(page.getByTestId("objetivo-defensa")).not.toContainText("Casilla B");

  // Continuar lleva el contexto verificado: C1 suplente, no B titular.
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.waitForURL("**/captura/ocr");
  await expect(page.getByText(/Defensa · RC suplente · DL 29 · Zona D29-RG1 · Sección 0151 · Casilla C1/)).toBeVisible();
  await page.screenshot(captura("47-defensa-navegacion-casillas"));
});

test("D-2: cambiar de zona en Capturar vuelve a verificar; una zona ajena (42501) bloquea la continuación aunque la anterior estuviera verificada", async ({ page }) => {
  const reg = await entrar(page);
  await page.goto("/defensa/capturar?zona=100&rol=RG&calidad=TITULAR&version=3");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Zona D29-RG1");
  await irSinRecargar(page, "/defensa/capturar?zona=999&rol=RG&calidad=TITULAR&version=3");
  await expect(page.locator(".aviso.grave")).toContainText("no tiene permiso");
  await expect(page.getByTestId("objetivo-defensa")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /VÍNCULO MOCK UNO/ })).toHaveCount(0);
  expect(reg.detalle.map((d) => d.uid)).toEqual([100, 999]);
  // De vuelta a una zona válida: se verifica otra vez (no se reutiliza la verificación anterior).
  await irSinRecargar(page, "/defensa/capturar?zona=101&rol=RG&calidad=SUPLENTE&version=3");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Zona D29-RG2");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Suplente");
  expect(reg.detalle.map((d) => d.uid)).toEqual([100, 999, 101]);
});

test("D-4: si la consulta de vínculos falla, se dice y se puede reintentar sin perder la casilla verificada", async ({ page }) => {
  const reg = await entrar(page);
  reg.fallarSnapshot = 2; // las dos primeras consultas se cortan
  await page.goto("/defensa/capturar?zona=100&rol=RC&calidad=TITULAR&casilla=5002&version=3");
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Casilla C1");
  await expect(page.getByTestId("error-vinculos")).toContainText("No se pudieron consultar tus promotores");
  await expect(page.getByRole("button", { name: /VÍNCULO MOCK UNO/ })).toHaveCount(0);
  await page.screenshot(captura("48-defensa-vinculos-error"));

  // Primer reintento también falla: sigue el aviso y sigue el objetivo.
  await page.getByRole("button", { name: "Reintentar promotores" }).click();
  await expect(page.getByTestId("error-vinculos")).toBeVisible();
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Casilla C1");
  expect(reg.snapshots).toBe(2);
  expect(reg.detalle.length, "reintentar vínculos no vuelve a pedir la zona").toBe(1);

  // Segundo reintento: llega la lista; el objetivo no cambió y se puede continuar.
  await page.getByRole("button", { name: "Reintentar promotores" }).click();
  await expect(page.getByTestId("error-vinculos")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /VÍNCULO MOCK UNO/ })).toBeVisible();
  await expect(page.getByTestId("objetivo-defensa")).toContainText("Casilla C1");
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.waitForURL("**/captura/ocr");
  await expect(page.getByText(/Defensa · RC titular · DL 29 · Zona D29-RG1 · Sección 0151 · Casilla C1/)).toBeVisible();
});
