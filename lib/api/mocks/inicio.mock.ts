/**
 * ============================================================
 *  MOCK — NO ES DATO DE SUPABASE. Sólo para pruebas locales.
 * ============================================================
 *
 * Cuerpos con la FORMA exacta que construye `public.captura_inicio()` según el
 * SQL instalado, con identificadores sintéticos de pruebas.
 *
 * Sirven para probar la pantalla de inicio, los menús por permiso y el
 * validador sin tocar producción. Si se ve "MOCK" en una pantalla, esa pantalla
 * no está hablando con el backend.
 */

export const ETIQUETA_MOCK = "MOCK — NO ES DATO DE SUPABASE";
export const VERSION_TERRITORIAL_MOCK = 17;
export const PLANTILLA_MOCK = 900;
export const METAS_MOCK = [10, 5, 13, 10, 7].map((enlaces, i) => ({
  seccion_version_id: 900001 + i,
  seccion: 151 + i,
  enlaces,
  rfv: enlaces * 10,
  familiares_minimos: enlaces * 50,
}));

const base = {
  ok: true as const,
  hora_servidor: "2026-01-01T00:00:00+00:00",
  territorio: {
    activa: { version_id: VERSION_TERRITORIAL_MOCK, codigo: "MOCK_TERRITORIO_V1", entidad: 15 },
    aceptadas: [{ version_id: VERSION_TERRITORIAL_MOCK, codigo: "MOCK_TERRITORIO_V1", estado: "ACTIVA" }],
  },
  promocion: {
    contrato_version: "PROMOCION-ALMOLOYA-1",
    plantilla_activa: PLANTILLA_MOCK,
    plantillas_aceptadas: [PLANTILLA_MOCK],
    posiciones: [],
    modelo: "ALMOLOYA_V1",
    roles: ["ENLACE", "RFV", "FAMILIAR"],
    candidaturas_por_puesto: 2,
    metas: METAS_MOCK,
  },
  vinculos_version: 0,
  limites: {
    max_bytes_solicitud: 16384,
    foto_max_bytes: 3145728,
    foto_mime_permitidos: ["image/jpeg"],
    max_ids_estado: 100,
  },
};

/** Cuenta municipal que captura y consulta en los dos módulos. */
export const MOCK_INICIO_AMBOS_MODULOS = {
  ...base,
  cuenta: { cuenta_id: "00000000-0000-4000-8000-00000000a001", nombre_visible: `Cuenta ${ETIQUETA_MOCK}` },
  permisos: [
    { modulo: "PROMOCION", accion: "CAPTURAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
    { modulo: "PROMOCION", accion: "CONSULTAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
    { modulo: "DEFENSA", accion: "CAPTURAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
    { modulo: "DEFENSA", accion: "CONSULTAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
  ],
};

/** Cuenta que sólo consulta Promoción en un municipio. */
export const MOCK_INICIO_SOLO_CONSULTA_PROMOCION = {
  ...base,
  cuenta: { cuenta_id: "00000000-0000-4000-8000-00000000a002", nombre_visible: `Consulta ${ETIQUETA_MOCK}` },
  permisos: [
    { modulo: "PROMOCION", accion: "CONSULTAR", alcance_tipo: "MUNICIPIO", entidad: 15, alcance_ref: 6, ambito_legado_id: null },
  ],
};

/** Cuenta activa pero sin ningún permiso vigente. */
export const MOCK_INICIO_SIN_PERMISOS = {
  ...base,
  cuenta: { cuenta_id: "00000000-0000-4000-8000-00000000a003", nombre_visible: `Sin permisos ${ETIQUETA_MOCK}` },
  permisos: [],
};

/** Respuesta `comun.error('NO_AUTORIZADO')`: usuario Auth sin cuenta ligada. */
export const MOCK_INICIO_NO_AUTORIZADO = {
  ok: false as const,
  codigo: "NO_AUTORIZADO",
  hora_servidor: "2026-01-01T00:00:00+00:00",
};
