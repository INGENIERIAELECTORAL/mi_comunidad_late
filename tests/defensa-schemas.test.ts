import { test } from "node:test";
import assert from "node:assert/strict";
import { cupoDe, parseCatalogoSegmento, parseCatalogoVersion, parseZonaDetalle, parseZonasPagina } from "@/lib/schemas/defensa";
import { contextoDesdeObjetivo, leerPistaDefensa, verificarObjetivo } from "@/lib/defensa/preseleccion";
import { problemasDeVigencia, type ContextoDefensa } from "@/lib/captura/contexto";
import { parseInicio } from "@/lib/schemas/inicio";
import { INICIO_FORMA_SQL_INSTALADO } from "@/tests/apoyo/inicio-forma-sql";
import { construirSolicitudDefensa } from "@/lib/captura/adaptadores";
import type { Permiso } from "@/lib/api/tipos";

/** Forma literal de get_catalogo_version (regla genérica: tipo_casilla "*" en ALMOLOYA). */
export const VERSION = {
  org_version_id: 3,
  codigo: "ALMOLOYA_RG_V1",
  version_territorial_id: 1,
  activada_en: "2026-10-01T00:00:00+00:00",
  territorio_compatible: true,
  reglas: {
    regla_version_id: 1,
    codigo: "MOCK_ALMOLOYA_1T1S_2C",
    cupos: [
      { rol: "RC", tipo_casilla: "*", calidad: "SUPLENTE", espacios: 1, candidaturas_por_espacio: 2 },
      { rol: "RC", tipo_casilla: "*", calidad: "TITULAR", espacios: 1, candidaturas_por_espacio: 2 },
      { rol: "RG", tipo_casilla: "*", calidad: "SUPLENTE", espacios: 1, candidaturas_por_espacio: 2 },
      { rol: "RG", tipo_casilla: "*", calidad: "TITULAR", espacios: 1, candidaturas_por_espacio: 2 },
    ],
  },
};

const AVANCE_COMPLETO = { rg_recibidas: 1, rg_asignaciones: 1, rg_confirmadas: 0, rg_excedentes: 0, rg_pendientes: 0, rg_espacios: 2, rg_espacios_cubiertos: 1, rc_recibidas: 4, rc_asignaciones: 4, rc_confirmadas: 1, rc_excedentes: 0, rc_pendientes: 0, rc_espacios: 10, rc_espacios_cubiertos: 4, casillas_operables: 5, rc_casillas_cubiertas: 3, actualizado_en: "x", rc_disponibles: 6, rc_porcentaje: 40.0, rg_disponibles: 1, rg_porcentaje: 50.0 };
const AVANCE_PARCIAL = { parcial: true, rc_recibidas: 1, rc_asignaciones: 1, rc_confirmadas: 0, rc_excedentes: 0, rc_pendientes: 0, rc_espacios: 4, rc_espacios_cubiertos: 1, casillas_operables: 2, rc_casillas_cubiertas: 1, actualizado_en: null, rc_disponibles: 3, rc_porcentaje: 25.0 };

/** Forma literal de get_zonas. */
export const ZONAS = {
  org_version_id: 3,
  zonas: [
    { zona_uid: 101, clave_rg: "09-001", etiqueta: "ZONA UNO", avance: AVANCE_COMPLETO, pendiente_refresco: false },
    { zona_uid: 102, clave_rg: "09-002", etiqueta: null, avance: AVANCE_PARCIAL, pendiente_refresco: true },
    { zona_uid: 103, clave_rg: "09-003", etiqueta: "SIN AVANCE", avance: null, pendiente_refresco: false },
  ],
  siguiente: "09-003",
  pendientes_rc_ambito: { PROVISIONAL: 2, EXCEDENTE: 1 },
};

/** Fixture sintético de un futuro catálogo RC operable. Casillas: 0/2, 1/2, 2/2. */
export const DETALLE = {
  org_version_id: 3,
  zona: { zona_uid: 101, clave_rg: "D29-RG1", etiqueta: "RG 1", distrito_local: 29 },
  ambito_completo: true,
  avance: AVANCE_COMPLETO,
  pendiente_refresco: false,
  secciones: [
    {
      seccion_id: 900001,
      seccion: 151,
      municipio_ine: 6,
      avance: { rc_recibidas: 3, rc_asignaciones: 3, rc_confirmadas: 1, rc_excedentes: 0, rc_pendientes: 0, rc_espacios: 6, rc_espacios_cubiertos: 3, casillas_operables: 3, rc_casillas_cubiertas: 2, actualizado_en: "x", rc_disponibles: 3, rc_porcentaje: 50.0 },
      casillas: [
        { casilla_uid: 5001, etiqueta: "B", tipo: "B", espacios: 2, ocupados: 0, confirmados: 0 },
        { casilla_uid: 5002, etiqueta: "C1", tipo: "C", espacios: 2, ocupados: 1, confirmados: 0 },
        { casilla_uid: 5003, etiqueta: "C2", tipo: "C", espacios: 2, ocupados: 2, confirmados: 1 },
      ],
    },
  ],
};

test("get_catalogo_version: forma del SQL; cupoDe resuelve 1 espacio / 2 candidaturas para RG y RC", () => {
  const v = parseCatalogoVersion(VERSION);
  assert.ok(v);
  assert.deepEqual(cupoDe(v, "RG", "TITULAR", null), { espacios: 1, candidaturasPorEspacio: 2 });
  assert.deepEqual(cupoDe(v, "RC", "SUPLENTE", "C"), { espacios: 1, candidaturasPorEspacio: 2 }, "sin regla por tipo, usa la genérica");
  const normal = v.reglas!;
  const conEspecifica = { ...v, reglas: { ...normal, cupos: [...normal.cupos, { rol: "RC" as const, tipo_casilla: "C", calidad: "SUPLENTE" as const, espacios: 2, candidaturas_por_espacio: 3 }] } };
  assert.deepEqual(cupoDe(conEspecifica, "RC", "SUPLENTE", "C"), { espacios: 2, candidaturasPorEspacio: 3 }, "la regla específica tiene prioridad");
  assert.equal(cupoDe({ ...v, reglas: null }, "RG", "TITULAR", null), null);
  assert.equal(parseCatalogoVersion({ ...VERSION, reglas: { regla_version_id: 1, codigo: "x", cupos: [{ rol: "XX" }] } }), null);
});

test("get_zonas: avance completo, parcial y nulo; cursor; pendientes_rc_ambito como mapa o null", () => {
  const p = parseZonasPagina(ZONAS);
  assert.ok(p);
  assert.equal(p.zonas[1]!.avance?.parcial, true);
  assert.equal(p.zonas[1]!.avance?.rg_espacios, undefined, "parcial no trae RG");
  assert.equal(p.zonas[2]!.avance, null);
  assert.equal(p.siguiente, "09-003");
  assert.ok(parseZonasPagina({ ...ZONAS, pendientes_rc_ambito: null }));
  assert.equal(parseZonasPagina({ ...ZONAS, zonas: [{ zona_uid: "x" }] }), null);
  assert.equal(parseZonasPagina({ ...ZONAS, siguiente: 5 }), null);
});

test("get_zona_detalle: casillas con cupos 0/2, 1/2 y 2/2 y conteos anónimos; forma inválida se rechaza", () => {
  const d = parseZonaDetalle(DETALLE);
  assert.ok(d);
  const c = d.secciones[0]!.casillas;
  assert.deepEqual(c.map((x) => `${x.ocupados}/${x.espacios}`), ["0/2", "1/2", "2/2"]);
  assert.equal(d.ambito_completo, true);
  assert.equal(parseZonaDetalle({ ...DETALLE, secciones: [{ seccion_id: 1 }] }), null);
  assert.equal(parseZonaDetalle({ ...DETALLE, zona: { zona_uid: 101 } }), null);
  assert.ok(parseZonaDetalle({ ...DETALLE, avance: null, secciones: [{ ...DETALLE.secciones[0], avance: null, casillas: [{ casilla_uid: 1, etiqueta: "B", tipo: "B", espacios: null, ocupados: 0, confirmados: 0 }] }] }), "espacios null cuando falta regla");
});

test("get_catalogo_segmento: forma del SQL (secciones puede ser null por el jsonb_agg sin coalesce)", () => {
  assert.ok(parseCatalogoSegmento({ org_version_id: 3, distrito_local: 9, zonas: [{ zona_uid: 1, clave_rg: "a", etiqueta: null, secciones: null, casillas: [] }] }));
  assert.equal(parseCatalogoSegmento({ org_version_id: 3, zonas: [] }), null);
});

/* ---------------- preselección segura ---------------- */

const detalle = parseZonaDetalle(DETALLE)!;
const version = parseCatalogoVersion(VERSION)!;
const PERMISOS: Permiso[] = [
  { modulo: "DEFENSA", accion: "CAPTURAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
  { modulo: "DEFENSA", accion: "CONSULTAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
];
const params = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

test("preselección Defensa: pista válida/ inválida (RC sin casilla, RG con casilla, rol raro)", () => {
  assert.ok(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" })));
  assert.ok(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "SUPLENTE", casilla: "5001", version: "3" })));
  assert.equal(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "TITULAR" })), null, "RC exige casilla");
  assert.equal(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR", casilla: "5001" })), null, "RG no lleva casilla");
  assert.equal(leerPistaDefensa(params({ zona: "101", rol: "XX", calidad: "TITULAR" })), null);
  assert.equal(leerPistaDefensa(params({ zona: "0", rol: "RG", calidad: "TITULAR" })), null);
});

test("preselección Defensa: el objetivo se arma desde get_zona_detalle; versión obsoleta, zona distinta, casilla inexistente y RG en ámbito parcial se rechazan", () => {
  const rg = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "SUPLENTE", version: "3" }))!, detalle, version, PERMISOS);
  assert.ok(rg.ok && rg.objetivo.zona_uid === 101 && rg.objetivo.casilla_uid === null && rg.objetivo.calidad === "SUPLENTE");
  const rc = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "TITULAR", casilla: "5003" }))!, detalle, version, PERMISOS);
  assert.ok(rc.ok && rc.objetivo.casilla_uid === 5003 && /Casilla C2/.test(rc.objetivo.etiqueta));
  const obs = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR", version: "2" }))!, detalle, version, PERMISOS);
  assert.ok(!obs.ok && obs.motivo === "VERSION_OBSOLETA");
  const obs2 = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" }))!, { ...detalle, org_version_id: 2 }, version, PERMISOS);
  assert.ok(!obs2.ok && obs2.motivo === "VERSION_OBSOLETA");
  const zd = verificarObjetivo(leerPistaDefensa(params({ zona: "999", rol: "RG", calidad: "TITULAR" }))!, detalle, version, PERMISOS);
  assert.ok(!zd.ok && zd.motivo === "ZONA_DISTINTA");
  const ci = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "TITULAR", casilla: "7777" }))!, detalle, version, PERMISOS);
  assert.ok(!ci.ok && ci.motivo === "CASILLA_INEXISTENTE");
  const parcial = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" }))!, { ...detalle, ambito_completo: false }, version, PERMISOS);
  assert.ok(!parcial.ok && parcial.motivo === "AMBITO_PARCIAL_RG");
  const rcParcial = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "TITULAR", casilla: "5001" }))!, { ...detalle, ambito_completo: false }, version, PERMISOS);
  assert.ok(rcParcial.ok, "RC sí se puede en ámbito parcial");
});

test("preselección Defensa: catálogo de Almoloya sin casillas permite RG y rechaza un enlace directo a RC", () => {
  const sinCasillas = { ...detalle, secciones: detalle.secciones.map((s) => ({ ...s, casillas: [] })) };
  const rg = verificarObjetivo({ zona: 101, rol: "RG", calidad: "SUPLENTE", casilla: null, version: 3 }, sinCasillas, version, PERMISOS);
  const rc = verificarObjetivo({ zona: 101, rol: "RC", calidad: "TITULAR", casilla: 5001, version: 3 }, sinCasillas, version, PERMISOS);
  assert.ok(rg.ok);
  assert.deepEqual(rc, { ok: false, motivo: "CATALOGO_RC_PENDIENTE" });
});

test("contexto Defensa: RG lleva zona y no casilla; RC lleva casilla y no zona; cuenta_id fija; JSON DEFENSA_RECEPCION_V1", () => {
  const inicio = parseInicio(INICIO_FORMA_SQL_INSTALADO)!;
  const vinculo = { id: "11111111-1111-4111-8111-111111111111", version: 2, nombre: "V" };
  const rg = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RG", calidad: "TITULAR" }))!, detalle, version, PERMISOS);
  assert.ok(rg.ok);
  const ctxRg = contextoDesdeObjetivo(rg.objetivo, inicio.cuenta.cuenta_id, vinculo);
  assert.equal(ctxRg.zona_uid, 101);
  assert.equal(ctxRg.casilla_uid, null);
  assert.equal(ctxRg.cuenta_id, inicio.cuenta.cuenta_id);
  const persona = { nombre_completo: "PERSONA FICTICIA", clave_elector: "X", domicilio_estado: "NO_PRESENTE" as const, domicilio: null, origen: "MANUAL" as const };
  const sRg = construirSolicitudDefensa(ctxRg, persona, "3f2504e0-4f89-41d3-9a0c-0305e82c3301");
  assert.equal(sRg.contrato, "DEFENSA_RECEPCION_V1");
  assert.equal(sRg.zona_uid, 101);
  assert.ok(!("casilla_uid" in sRg));
  assert.ok(!("contrato_version" in sRg), "nunca el contrato de Promoción");
  const rc = verificarObjetivo(leerPistaDefensa(params({ zona: "101", rol: "RC", calidad: "SUPLENTE", casilla: "5002" }))!, detalle, version, PERMISOS);
  assert.ok(rc.ok);
  const sRc = construirSolicitudDefensa(contextoDesdeObjetivo(rc.objetivo, inicio.cuenta.cuenta_id, vinculo), persona, "3f2504e0-4f89-41d3-9a0c-0305e82c3301");
  assert.equal(sRc.casilla_uid, 5002);
  assert.ok(!("zona_uid" in sRc));
  assert.equal(sRc.calidad, "SUPLENTE");
});

test("vigencia Defensa: cambio de versión organizativa o pérdida de permiso bloquean; sin versión conocida no bloquea", () => {
  const inicio = parseInicio(INICIO_FORMA_SQL_INSTALADO)!;
  const ctx: ContextoDefensa = { modulo: "DEFENSA", org_version_id: 3, cuenta_id: inicio.cuenta.cuenta_id, rol: "RG", calidad: "TITULAR", zona_uid: 101, casilla_uid: null, etiqueta: "Z", vinculo: { id: "11111111-1111-4111-8111-111111111111", version: 1, nombre: "V" } };
  assert.deepEqual(problemasDeVigencia(ctx, inicio, { orgVersionActiva: 3 }), []);
  assert.deepEqual(problemasDeVigencia(ctx, inicio, { orgVersionActiva: null }), [], "sin señal: decide el servidor");
  assert.equal(problemasDeVigencia(ctx, inicio, { orgVersionActiva: 4 }).length, 1);
  assert.equal(problemasDeVigencia(ctx, { ...inicio, permisos: inicio.permisos.filter((p) => p.modulo !== "DEFENSA") }, { orgVersionActiva: 3 }).length, 1);
});
