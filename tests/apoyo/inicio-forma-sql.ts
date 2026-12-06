/**
 * Cuerpo construido siguiendo LITERALMENTE el `jsonb_build_object` de
 * `public.captura_inicio()` instalado (MD5 789e6a5e042df824fcb179b37c3a6983),
 * con los tipos de columna del DDL y los valores semilla del instalador:
 *
 *   promocion.plantilla.plantilla_version  integer PK (semilla: 1, 37 posiciones
 *                                          CG, G1..G6, G1-P1..G6-P5)
 *   comun.configuracion.contrato_promocion "PROMOCION-1"
 *   comun.configuracion.foto_mime_permitidos ["image/jpeg"] (jsonb)
 *   foto_max_bytes 3145728 · max_bytes_solicitud 16384 · max_ids_estado 50
 *   comun.version_territorial: BC_BASE_2254_V1 (entidad 2), según snapshot V4
 *   comun.permiso_cuenta: modulo/accion/alcance_tipo con sus CHECK
 *
 * NO es un volcado de producción (no se ejecutó ninguna consulta): cuenta_id,
 * version_id y la hora son de ejemplo. Lo que sí es exacto es la FORMA y el
 * TIPO de cada campo. Si el validador deja de aceptar este cuerpo, cambió el
 * contrato o el validador, y hay que mirar antes de tocar nada.
 */

const posiciones = [
  { posicion_clave: "CG", rol: "COORDINADOR_GENERAL", grupo: null, ordinal: null },
  ...[1, 2, 3, 4, 5, 6].map((g) => ({ posicion_clave: `G${g}`, rol: "COORDINADOR_GRUPO", grupo: g, ordinal: null })),
  ...[1, 2, 3, 4, 5, 6].flatMap((g) =>
    [1, 2, 3, 4, 5].map((o) => ({ posicion_clave: `G${g}-P${o}`, rol: "PROMOVIDO", grupo: g, ordinal: o })),
  ),
];

export const INICIO_FORMA_SQL_INSTALADO = {
  ok: true,
  hora_servidor: "2026-10-11T03:12:45.123456+00:00",
  cuenta: { cuenta_id: "6f1c2a0e-5b7d-4c1e-9a3b-2d4e6f8a0b1c", nombre_visible: "Cuenta de prueba" },
  permisos: [
    { modulo: "DEFENSA", accion: "CAPTURAR", alcance_tipo: "DISTRITO_LOCAL", entidad: 2, alcance_ref: 9, ambito_legado_id: null },
    { modulo: "DEFENSA", accion: "CONSULTAR", alcance_tipo: "DISTRITO_LOCAL", entidad: 2, alcance_ref: 9, ambito_legado_id: null },
    { modulo: "PROMOCION", accion: "CAPTURAR", alcance_tipo: "DISTRITO_LOCAL", entidad: 2, alcance_ref: 9, ambito_legado_id: 1 },
    { modulo: "PROMOCION", accion: "CONSULTAR", alcance_tipo: "DISTRITO_LOCAL", entidad: 2, alcance_ref: 9, ambito_legado_id: 1 },
  ],
  territorio: {
    activa: { version_id: 1, codigo: "BC_BASE_2254_V1", entidad: 2 },
    aceptadas: [{ version_id: 1, codigo: "BC_BASE_2254_V1", estado: "ACTIVA" }],
  },
  promocion: {
    contrato_version: "PROMOCION-1",
    plantilla_activa: 1,
    plantillas_aceptadas: [1],
    posiciones,
  },
  vinculos_version: 0,
  limites: {
    max_bytes_solicitud: 16384,
    foto_max_bytes: 3145728,
    foto_mime_permitidos: ["image/jpeg"],
    max_ids_estado: 50,
  },
};

/** Lo que la Entrega A inicial aceptaba por error: versiones como texto. */
export const INICIO_PLANTILLA_COMO_TEXTO = {
  ...INICIO_FORMA_SQL_INSTALADO,
  promocion: { ...INICIO_FORMA_SQL_INSTALADO.promocion, plantilla_activa: "1", plantillas_aceptadas: ["1"] },
};
