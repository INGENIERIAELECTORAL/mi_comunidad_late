import { test } from "node:test";
import assert from "node:assert/strict";
import type { Permiso } from "@/lib/api/tipos";
import { parseCatalogoVersion, parseZonaDetalle } from "@/lib/schemas/defensa";
import { capturaEnSeccion, capturaRcEnCasilla, capturaRgEnZona } from "@/lib/permisos/ambito-defensa";
import { leerPistaDefensa, mensajeObjetivo, verificarObjetivo } from "@/lib/defensa/preseleccion";
import { cargarVersionDefensa, limpiarVersionDefensa, SesionCambiadaError, versionDefensaActual } from "@/lib/defensa/version-store";
import { puertoMock } from "@/tests/apoyo/puerto-mock";
import { DETALLE, VERSION } from "@/tests/defensa-schemas.test";

/* ================================================================
 * D-1 · Consultar ≠ capturar. `get_zona_detalle` lista secciones con
 * CONSULTAR **o** CAPTURAR; `ambito_completo` no autoriza capturar.
 * ================================================================ */

const permiso = (accion: "CAPTURAR" | "CONSULTAR", alcance_tipo: Permiso["alcance_tipo"], alcance_ref: number | null, modulo: Permiso["modulo"] = "DEFENSA"): Permiso => ({ modulo, accion, alcance_tipo, alcance_ref, entidad: 15, ambito_legado_id: null });

/** Zona de Almoloya con un catálogo futuro de casillas, simulado. */
const DETALLE_ALMOLOYA = parseZonaDetalle({
  ...DETALLE,
  secciones: [
    DETALLE.secciones[0],
    { ...DETALLE.secciones[0], seccion_id: 900002, seccion: 155, municipio_ine: 6, casillas: [{ casilla_uid: 6001, etiqueta: "B", tipo: "B", espacios: 2, ocupados: 0, confirmados: 0 }] },
  ],
})!;
const DETALLE_CON_SECCION_AJENA = {
  ...DETALLE_ALMOLOYA,
  secciones: [DETALLE_ALMOLOYA.secciones[0]!, { ...DETALLE_ALMOLOYA.secciones[1]!, municipio_ine: 5 }],
};
const version = parseCatalogoVersion(VERSION)!;
const params = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

test("D-1: capturaEnSeccion reproduce comun.seccion_en_ambito sólo para CAPTURAR (entidad, municipio, distrito local)", () => {
  const s = { municipio_ine: 6, distrito_local: 29 };
  assert.equal(capturaEnSeccion([permiso("CAPTURAR", "ENTIDAD", null)], s), true);
  assert.equal(capturaEnSeccion([permiso("CAPTURAR", "MUNICIPIO", 6)], s), true);
  assert.equal(capturaEnSeccion([permiso("CAPTURAR", "DISTRITO_LOCAL", 29)], s), true);
  assert.equal(capturaEnSeccion([permiso("CAPTURAR", "MUNICIPIO", 5)], s), false);
  assert.equal(capturaEnSeccion([permiso("CAPTURAR", "DISTRITO_LOCAL", 3)], s), false);
  assert.equal(capturaEnSeccion([permiso("CONSULTAR", "ENTIDAD", null)], s), false, "consultar no es capturar");
  assert.equal(capturaEnSeccion([permiso("CAPTURAR", "ENTIDAD", null, "PROMOCION")], s), false, "otro módulo no cuenta");
  assert.equal(capturaEnSeccion([{ ...permiso("CAPTURAR", "MUNICIPIO", 6), entidad: 2 }], s), false, "misma clave municipal en otra entidad");
});

test("D-1: RG exige CAPTURAR en TODAS las secciones de la zona; ambito_completo con CONSULTAR no basta", () => {
  // Sólo consulta en todo el distrito: la zona está completa a la vista, pero no se captura.
  assert.equal(capturaRgEnZona([permiso("CONSULTAR", "DISTRITO_LOCAL", 29)], DETALLE_ALMOLOYA), false);
  const mixto = [permiso("CAPTURAR", "MUNICIPIO", 6), permiso("CONSULTAR", "MUNICIPIO", 5)];
  assert.equal(capturaRgEnZona(mixto, DETALLE_CON_SECCION_AJENA), false);
  assert.equal(capturaRgEnZona([permiso("CAPTURAR", "MUNICIPIO", 6)], DETALLE_ALMOLOYA), true);
  assert.equal(capturaRgEnZona([permiso("CAPTURAR", "DISTRITO_LOCAL", 29)], DETALLE_ALMOLOYA), true);
  assert.equal(capturaRgEnZona([permiso("CAPTURAR", "ENTIDAD", null)], DETALLE_ALMOLOYA), true);
  // Ámbito parcial: nunca RG aunque tenga CAPTURAR en lo visible.
  assert.equal(capturaRgEnZona([permiso("CAPTURAR", "ENTIDAD", null)], { ...DETALLE_ALMOLOYA, ambito_completo: false }), false);
  assert.equal(capturaRgEnZona([permiso("CAPTURAR", "ENTIDAD", null)], { ...DETALLE_ALMOLOYA, secciones: [] }), false, "sin secciones no hay zona que capturar");
});

test("D-1: RC exige CAPTURAR en la sección de ESA casilla", () => {
  const mixto = [permiso("CAPTURAR", "MUNICIPIO", 6), permiso("CONSULTAR", "MUNICIPIO", 5)];
  assert.equal(capturaRcEnCasilla(mixto, DETALLE_CON_SECCION_AJENA, 5001), true, "casilla de Almoloya: captura");
  assert.equal(capturaRcEnCasilla(mixto, DETALLE_CON_SECCION_AJENA, 6001), false, "casilla fuera de Almoloya");
  assert.equal(capturaRcEnCasilla(mixto, DETALLE_ALMOLOYA, 7777), false, "casilla que no está en el detalle");
  assert.equal(capturaRcEnCasilla([permiso("CONSULTAR", "DISTRITO_LOCAL", 29)], DETALLE_ALMOLOYA, 5001), false);
});

test("D-1: verificarObjetivo aplica el mismo control que los botones: SIN_CAPTURAR_RG / SIN_CAPTURAR_RC con mensajes que no afirman nada del servidor", () => {
  const mixto = [permiso("CAPTURAR", "MUNICIPIO", 5), permiso("CONSULTAR", "MUNICIPIO", 6)];
  const rg = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" }))!, DETALLE_ALMOLOYA, version, mixto);
  assert.ok(!rg.ok && rg.motivo === "SIN_CAPTURAR_RG");
  const rcOk = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "TITULAR", casilla: "5001" }))!, DETALLE_ALMOLOYA, version, [permiso("CAPTURAR", "MUNICIPIO", 6)]);
  assert.ok(rcOk.ok);
  const rcNo = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "SUPLENTE", casilla: "6001" }))!, DETALLE_ALMOLOYA, version, mixto);
  assert.ok(!rcNo.ok && rcNo.motivo === "SIN_CAPTURAR_RC");
  // Sólo consulta en todo: ni RG ni RC.
  const soloConsulta = [permiso("CONSULTAR", "DISTRITO_LOCAL", 29)];
  const rg2 = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" }))!, DETALLE_ALMOLOYA, version, soloConsulta);
  assert.ok(!rg2.ok && rg2.motivo === "SIN_CAPTURAR_RG");
  // El ámbito parcial se reporta antes que el permiso (orden: versión → zona → ámbito → permiso).
  const parcial = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" }))!, { ...DETALLE_ALMOLOYA, ambito_completo: false }, version, [permiso("CAPTURAR", "ENTIDAD", null)]);
  assert.ok(!parcial.ok && parcial.motivo === "AMBITO_PARCIAL_RG");
  for (const m of ["SIN_CAPTURAR_RG", "SIN_CAPTURAR_RC"] as const) {
    const t = mensajeObjetivo(m);
    assert.match(t, /permiso de captura/);
    assert.doesNotMatch(t, /guardad|recibid|acreditad/i);
  }
});

/* ================================================================
 * D-3 · Aislamiento de versiones entre cuentas sin SIGNED_OUT previo.
 * ================================================================ */

type Diferida<T> = { promesa: Promise<T>; resolver: (v: T) => void; rechazar: (e: unknown) => void };
function diferida<T>(): Diferida<T> {
  let resolver!: (v: T) => void;
  let rechazar!: (e: unknown) => void;
  const promesa = new Promise<T>((res, rej) => {
    resolver = res;
    rechazar = rej;
  });
  return { promesa, resolver, rechazar };
}
const VERSION_B = { ...VERSION, org_version_id: 7, codigo: "OTRA_CUENTA" };
/** El puerto registra la llamada tras comprobar sesión (asíncrono): se espera un ciclo. */
const tick = () => new Promise<void>((r) => setImmediate(r));

test("D-3: la lectura pendiente de la cuenta A se invalida al pedir la versión para la cuenta B, sin SIGNED_OUT; la respuesta tardía de A no se guarda ni se entrega", async () => {
  limpiarVersionDefensa();
  const dA = diferida<{ data: unknown; error: null }>();
  const dB = diferida<{ data: unknown; error: null }>();
  let n = 0;
  const puerto = puertoMock({
    "defensa_api.get_catalogo_version": () => (++n === 1 ? dA.promesa : dB.promesa),
  });
  const pA = cargarVersionDefensa(puerto, "usuario-A", 0);
  const pB = cargarVersionDefensa(puerto, "usuario-B", 0); // cambia la cuenta con A en vuelo
  await tick();
  assert.equal(puerto.llamadas.length, 2, "B no reutiliza la promesa en vuelo de A");

  // Llega primero la respuesta de B; después, tarde, la de A.
  dB.resolver({ data: VERSION_B, error: null });
  const vB = await pB;
  assert.equal(vB.org_version_id, 7);
  dA.resolver({ data: VERSION, error: null });
  await assert.rejects(pA, (e: unknown) => e instanceof SesionCambiadaError);
  assert.equal(versionDefensaActual("usuario-A"), null, "A no dejó rastro");
  assert.equal(versionDefensaActual("usuario-B")?.org_version_id, 7, "la versión de B sigue intacta");
});

test("D-3: lo guardado para A no se sirve a B; un error tardío de A tampoco se cuela", async () => {
  limpiarVersionDefensa();
  const dA = diferida<{ data: unknown; error: null }>();
  let n = 0;
  const puerto = puertoMock({
    "defensa_api.get_catalogo_version": () => (++n === 1 ? dA.promesa : Promise.resolve({ data: VERSION_B, error: null })),
  });
  const pA = cargarVersionDefensa(puerto, "usuario-A", 0);
  const vB = await cargarVersionDefensa(puerto, "usuario-B", 60_000);
  assert.equal(vB.org_version_id, 7);
  // Caché fresca de B: una segunda lectura de B no llama al servidor…
  assert.equal((await cargarVersionDefensa(puerto, "usuario-B", 60_000)).org_version_id, 7);
  assert.equal(puerto.llamadas.length, 2);
  // …pero A no la hereda: pedir para A limpia e invoca de nuevo.
  const pA2 = cargarVersionDefensa(puerto, "usuario-A", 60_000);
  await tick();
  assert.equal(puerto.llamadas.length, 3);
  assert.equal(versionDefensaActual("usuario-B"), null, "al cambiar de cuenta se limpia lo de B");
  dA.rechazar(new Error("red"));
  await assert.rejects(pA, (e: unknown) => e instanceof SesionCambiadaError, "el fallo tardío de la primera lectura de A es de otra generación");
  assert.equal((await pA2).org_version_id, 7);
});

test("D-3: la misma cuenta sí comparte la lectura en vuelo y limpiarVersionDefensa descarta lo pendiente", async () => {
  limpiarVersionDefensa();
  const d = diferida<{ data: unknown; error: null }>();
  const puerto = puertoMock({ "defensa_api.get_catalogo_version": () => d.promesa });
  const p1 = cargarVersionDefensa(puerto, "usuario-A", 0);
  const p2 = cargarVersionDefensa(puerto, "usuario-A", 0);
  assert.equal(p1, p2);
  await tick();
  assert.equal(puerto.llamadas.length, 1);
  limpiarVersionDefensa(); // SIGNED_OUT
  d.resolver({ data: VERSION, error: null });
  await assert.rejects(p1, (e: unknown) => e instanceof SesionCambiadaError);
  assert.equal(versionDefensaActual("usuario-A"), null);
});
