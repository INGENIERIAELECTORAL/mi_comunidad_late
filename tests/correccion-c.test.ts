import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { catalogoActual, generacionCatalogo, guardar, limpiarCatalogo, refrescar, OperacionDescartadaError } from "@/lib/vinculos/catalogo";
import { puertoMock } from "@/tests/apoyo/puerto-mock";
import { parseEstado, parseGuardado, parseSnapshot } from "@/lib/schemas/vinculos";
import { vinculosSnapshot, vinculoGuardar, vinculoEstado } from "@/lib/api/public";
import { ErrorApi } from "@/lib/api/errores";
import { AVANCE_INICIAL, datosVisibles, reducirAvance, type EstadoAvance } from "@/lib/promocion/avance-estado";
import { leerPista, verificarPreseleccion } from "@/lib/promocion/preseleccion";
import { parseInicio } from "@/lib/schemas/inicio";
import { MOCK_INICIO_AMBOS_MODULOS } from "@/lib/api/mocks/inicio.mock";
import { MOCK_AVANCE } from "@/e2e/apoyo/contexto-mock";
import type { AvanceResumenPromocion } from "@/lib/api/tipos";

const UA = "11111111-1111-4111-8111-111111111111";
const UB = "22222222-2222-4222-8222-222222222222";
const V1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const snapshot = (version: number, filas: unknown[]) => ({ ok: true, version, sin_cambios: false, vinculos: filas, columnas: ["vinculo_id", "nombre_completo", "telefono", "activo", "version"] });

function diferido<T>() {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((r) => (resolver = r));
  return { promesa, resolver };
}

beforeEach(() => limpiarCatalogo());

/* ------------------------------------------------------------------ */
/* C-1. Aislamiento del catálogo entre sesiones                         */
/* ------------------------------------------------------------------ */

test("C-1: una lectura tardía de la cuenta A no entra al catálogo tras SIGNED_OUT", async () => {
  const tardia = diferido<{ data: unknown; error: null }>();
  const p = puertoMock({ "public.captura_vinculos_snapshot": () => tardia.promesa });
  const carga = refrescar(p, UA);
  limpiarCatalogo(); // SIGNED_OUT
  tardia.resolver({ data: snapshot(5, [[V1, "DE A", "6640000001", true, 1]]), error: null });
  await assert.rejects(carga, OperacionDescartadaError);
  assert.equal(catalogoActual().userId, null);
  assert.equal(catalogoActual().vinculos.length, 0);
});

test("C-1: cambio de usuario con lectura de A en vuelo: sólo se ve el catálogo de B", async () => {
  const tardiaA = diferido<{ data: unknown; error: null }>();
  let n = 0;
  const p = puertoMock({
    "public.captura_vinculos_snapshot": () => {
      n += 1;
      return n === 1 ? tardiaA.promesa : Promise.resolve({ data: snapshot(9, [[V1, "DE B", "6640000002", true, 1]]), error: null });
    },
  });
  const cargaA = refrescar(p, UA);
  const genA = generacionCatalogo();
  await refrescar(p, UB);
  assert.ok(generacionCatalogo() > genA);
  assert.equal(catalogoActual().userId, UB);
  tardiaA.resolver({ data: snapshot(5, [[V1, "DE A", "6640000001", true, 1]]), error: null });
  await assert.rejects(cargaA, OperacionDescartadaError);
  assert.equal(catalogoActual().userId, UB);
  assert.equal(catalogoActual().vinculos[0]!.nombre, "DE B");
  assert.equal(catalogoActual().version, 9);
});

test("C-1: una escritura tardía de A no modifica el catálogo de B y se reporta como descartada", async () => {
  const tardia = diferido<{ data: unknown; error: null }>();
  const p = puertoMock({
    "public.captura_vinculos_snapshot": { data: snapshot(1, []), error: null },
    "public.captura_vinculo_guardar": () => tardia.promesa,
  });
  await refrescar(p, UA);
  const escritura = guardar(p, UA, { id: V1, nombre: "PERSONA A", telefono: "6640000001" });
  await refrescar(p, UB); // reingreso con otra cuenta
  tardia.resolver({ data: { ok: true, vinculo_id: V1, version: 1, activo: true, catalogo_version: 2, cambio: "ALTA" }, error: null });
  const r = await escritura;
  assert.ok(!r.ok && "descartada" in r);
  assert.equal(catalogoActual().userId, UB);
  assert.equal(catalogoActual().vinculos.length, 0);
});

test("C-1: cierre de sesión y reingreso de la MISMA cuenta vuelve a pedir el snapshot completo", async () => {
  const p = puertoMock({ "public.captura_vinculos_snapshot": { data: snapshot(3, [[V1, "UNO", "6640000001", true, 1]]), error: null } });
  await refrescar(p, UA);
  limpiarCatalogo();
  assert.equal(catalogoActual().vinculos.length, 0);
  await refrescar(p, UA);
  assert.equal(p.llamadas[1]!.args.p_version_local, null, "tras SIGNED_OUT no hay versión local que ofrecer");
  assert.equal(catalogoActual().vinculos.length, 1);
});

/* ------------------------------------------------------------------ */
/* C-3. Validadores estrictos de vínculos                               */
/* ------------------------------------------------------------------ */

test("C-3: snapshot válido en sus dos variantes; inválido si faltan columnas, fila corta, uuid malo o version texto", () => {
  assert.ok(parseSnapshot({ ok: true, version: 3, sin_cambios: true }));
  assert.ok(parseSnapshot(snapshot(3, [[V1, "UNO", null, true, 2]])));
  assert.equal(parseSnapshot({ ok: true, version: 3, sin_cambios: false, vinculos: [] }), null, "sin columnas");
  assert.equal(parseSnapshot(snapshot(3, [[V1, "UNO", null, true]])), null, "fila corta");
  assert.equal(parseSnapshot(snapshot(3, [["no-uuid", "UNO", null, true, 1]])), null);
  assert.equal(parseSnapshot({ ...snapshot(3, []), version: "3" }), null);
  assert.equal(parseSnapshot({ ok: true, sin_cambios: true }), null, "sin version");
  assert.equal(parseSnapshot(snapshot(3, [[V1, "UNO", null, "si", 1]])), null, "activo no booleano");
});

test("C-3: guardado/estado válidos sólo con sus variantes de `cambio` y campos obligatorios", () => {
  const base = { ok: true, vinculo_id: V1, version: 1, activo: true, catalogo_version: 4 };
  assert.ok(parseGuardado({ ...base, cambio: "ALTA" }));
  assert.ok(parseGuardado({ ...base, cambio: "EDICION" }));
  assert.equal(parseGuardado({ ...base, cambio: "REACTIVACION" }), null, "cambio de otra RPC");
  assert.equal(parseGuardado({ ...base, cambio: "ALTA", version: 0 }), null);
  assert.equal(parseGuardado({ ok: true, vinculo_id: V1, cambio: "ALTA" }), null, "faltan version/activo/catalogo_version");
  assert.ok(parseEstado({ ...base, cambio: "DESACTIVACION" }));
  assert.ok(parseEstado({ ...base, cambio: "SIN_CAMBIOS" }));
  assert.equal(parseEstado({ ...base, cambio: "ALTA" }), null);
  assert.equal(parseEstado({ ...base, activo: "false", cambio: "DESACTIVACION" }), null);
});

test("C-3: la capa de API convierte cuerpos incompletos en RESPUESTA_INVALIDA", async () => {
  const p = puertoMock({
    "public.captura_vinculos_snapshot": { data: { ok: true, version: 2, sin_cambios: false, vinculos: [[V1, "UNO"]] }, error: null },
    "public.captura_vinculo_guardar": { data: { ok: true, vinculo_id: V1 }, error: null },
    "public.captura_vinculo_estado": { data: { ok: true, vinculo_id: V1, version: 2, activo: false, catalogo_version: 3, cambio: "ALTA" }, error: null },
  });
  await assert.rejects(vinculosSnapshot(p, null), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA");
  await assert.rejects(vinculoGuardar(p, { p_vinculo_id: V1, p_nombre_completo: "UNO", p_telefono: "6640000001", p_version_esperada: null }), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA" && e.contexto === "escritura");
  await assert.rejects(vinculoEstado(p, { p_vinculo_id: V1, p_activo: false, p_version_esperada: 1 }), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA");
});

test("C-3: una respuesta inválida no corrompe el catálogo; se recarga desde el servidor y se reporta", async () => {
  let snapshots = 0;
  const p = puertoMock({
    "public.captura_vinculos_snapshot": () => {
      snapshots += 1;
      return Promise.resolve({ data: snapshot(4, [[V1, "UNO", "6640000001", true, 1]]), error: null });
    },
    "public.captura_vinculo_guardar": { data: { ok: true, vinculo_id: V1, cambio: "ALTA" }, error: null },
  });
  await refrescar(p, UA);
  const r = await guardar(p, UA, { id: V1, nombre: "UNO", telefono: "6640000001" });
  assert.ok(!r.ok && "error" in r && r.error.codigo === "RESPUESTA_INVALIDA");
  assert.equal(catalogoActual().vinculos[0]!.activo, true, "el catálogo conserva lo que el servidor confirmó");
  assert.equal(snapshots, 2, "se recargó para ver la verdad del servidor");
});

/* ------------------------------------------------------------------ */
/* C-2. Coherencia de los avances                                       */
/* ------------------------------------------------------------------ */

function cuerpo(desglose: AvanceResumenPromocion["desglose"]): AvanceResumenPromocion {
  return {
    ...MOCK_AVANCE,
    modelo: "ALMOLOYA_V1",
    fuente: "EN_VIVO",
    desglose,
  };
}

test("C-2: cambiar de desglose durante una solicitud descarta la respuesta tardía del desglose anterior", () => {
  let e: EstadoAvance = reducirAvance(AVANCE_INICIAL, { tipo: "pedir", desglose: "TOTAL" }); // solicitud 1
  e = reducirAvance(e, { tipo: "pedir", desglose: "MUNICIPIO" }); // solicitud 2
  e = reducirAvance(e, { tipo: "respuesta", solicitud: 1, desglose: "TOTAL", cuerpo: cuerpo("TOTAL") }); // tardía
  assert.equal(datosVisibles(e), null, "nada de TOTAL se muestra bajo MUNICIPIO");
  assert.equal(e.cargando, true);
  e = reducirAvance(e, { tipo: "respuesta", solicitud: 2, desglose: "MUNICIPIO", cuerpo: cuerpo("MUNICIPIO") });
  assert.equal(datosVisibles(e)?.desglose, "MUNICIPIO");
});

test("C-2: un error en la consulta nueva no deja a la vista los datos del desglose anterior", () => {
  let e: EstadoAvance = reducirAvance(AVANCE_INICIAL, { tipo: "pedir", desglose: "TOTAL" });
  e = reducirAvance(e, { tipo: "respuesta", solicitud: 1, desglose: "TOTAL", cuerpo: cuerpo("TOTAL") });
  assert.ok(datosVisibles(e));
  e = reducirAvance(e, { tipo: "pedir", desglose: "DISTRITO_LOCAL" });
  e = reducirAvance(e, { tipo: "error", solicitud: 2, mensaje: "sin red" });
  assert.equal(datosVisibles(e), null);
  assert.equal(e.error, "sin red");
  assert.ok(e.datos && e.datos.desglose === "TOTAL", "los datos de TOTAL siguen guardados con su etiqueta, pero no se muestran");
  // Volver a TOTAL los vuelve visibles sólo tras una respuesta propia.
  e = reducirAvance(e, { tipo: "pedir", desglose: "TOTAL" });
  assert.equal(datosVisibles(e)?.desglose, "TOTAL", "mismo desglose: los datos previos sí corresponden");
});

test("C-2: si el servidor contesta con un desglose distinto al pedido, no se acepta", () => {
  let e: EstadoAvance = reducirAvance(AVANCE_INICIAL, { tipo: "pedir", desglose: "MUNICIPIO" });
  e = reducirAvance(e, { tipo: "respuesta", solicitud: 1, desglose: "MUNICIPIO", cuerpo: cuerpo("TOTAL") });
  assert.equal(datosVisibles(e), null);
  assert.match(e.error ?? "", /distinto/);
});

/* ------------------------------------------------------------------ */
/* C-4. Preselección territorial segura                                 */
/* ------------------------------------------------------------------ */

const inicio = parseInicio(MOCK_INICIO_AMBOS_MODULOS)!;
const catalogo = { municipio: 6, distrito: 29, versionId: 17, secciones: [[900001, 151, 23], [900002, 152, 23]] as [number, number, number][] };
const params = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

test("C-4: preselección legítima: la sección definitiva es la fila del catálogo, no la URL", () => {
  const pista = leerPista(params({ sv: "900001", numero: "151", municipio: "6", distrito: "29", version: "17" }))!;
  const r = verificarPreseleccion(pista, inicio, catalogo);
  assert.ok(r.ok);
  assert.deepEqual(r.seccion.fila, [900001, 151, 23]);
  assert.equal(r.seccion.versionId, 17);
});

test("C-4: preselección alterada (sv inexistente, número cambiado, municipio ajeno) se rechaza", () => {
  assert.equal(verificarPreseleccion(leerPista(params({ sv: "777777", numero: "151", municipio: "6", distrito: "29" }))!, inicio, catalogo).ok, false);
  const num = verificarPreseleccion(leerPista(params({ sv: "900001", numero: "9999", municipio: "6", distrito: "29" }))!, inicio, catalogo);
  assert.ok(!num.ok && num.motivo === "NUMERO_NO_COINCIDE");
  const amb = verificarPreseleccion(leerPista(params({ sv: "900001", numero: "151", municipio: "2", distrito: "29" }))!, inicio, catalogo);
  assert.ok(!amb.ok && amb.motivo === "FUERA_DE_AMBITO");
});

test("C-4: preselección obsoleta (otra versión territorial) se rechaza; parámetros basura no producen pista", () => {
  const obs = verificarPreseleccion(leerPista(params({ sv: "900001", numero: "151", municipio: "6", distrito: "29", version: "1" }))!, inicio, catalogo);
  assert.ok(!obs.ok && obs.motivo === "VERSION_OBSOLETA");
  const catalogoViejo = { ...catalogo, versionId: 99 };
  const obs2 = verificarPreseleccion(leerPista(params({ sv: "900001", numero: "151", municipio: "6", distrito: "29" }))!, inicio, catalogoViejo);
  assert.ok(!obs2.ok && obs2.motivo === "VERSION_OBSOLETA");
  assert.equal(leerPista(params({ sv: "abc", numero: "151", municipio: "6", distrito: "29" })), null);
  assert.equal(leerPista(params({ sv: "-1", numero: "151", municipio: "6", distrito: "29" })), null);
  assert.equal(leerPista(params({})), null);
});
