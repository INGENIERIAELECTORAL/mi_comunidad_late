/**
 * Tipos del contrato RPC de Almoloya del Río, a partir de las respuestas SQL.
 *
 * Reglas de forma:
 *   · `public.*`      → objeto `{ ok: true, ... }` o `{ ok: false, codigo, detalle? }`.
 *   · `defensa_api.*` → objeto o ARREGLO jsonb; los errores llegan como
 *                       excepción SQL (SQLSTATE DF001/DF002/DF003/42501).
 */

// ------------------------------------------------------------------
// Errores de `public` (comun.error)
// ------------------------------------------------------------------

export type ErrorPublic = {
  ok: false;
  codigo: string;
  detalle?: string;
  hora_servidor: string;
};

export type RespuestaPublic<T> = ({ ok: true } & T) | ErrorPublic;

// ------------------------------------------------------------------
// 1) public.captura_inicio()
// ------------------------------------------------------------------

export type Modulo = "PROMOCION" | "DEFENSA";
export type Accion = "CAPTURAR" | "CONSULTAR";
export type AlcanceTipo = "ENTIDAD" | "MUNICIPIO" | "DISTRITO_LOCAL";

export type Permiso = {
  modulo: Modulo;
  accion: Accion;
  alcance_tipo: AlcanceTipo;
  /** Entidad federativa. */
  entidad: number;
  /** Clave de municipio o número de distrito local; `null` cuando alcance ENTIDAD. */
  alcance_ref: number | null;
  ambito_legado_id: number | null;
};

export type VersionTerritorialActiva = { version_id: number; codigo: string; entidad: number };
export type VersionTerritorialAceptada = { version_id: number; codigo: string; estado: string };

export type PosicionPlantilla = {
  posicion_clave: string;
  rol: string;
  grupo: number | null;
  ordinal: number | null;
};

export type RolPromocion = "ENLACE" | "RFV" | "FAMILIAR";

export type MetasPromocion = {
  enlaces_permitidos?: number[];
  enlaces: number;
  rfv: number;
  familiares_minimos: number;
};

export type MetaSeccionPromocion = MetasPromocion & { seccion_version_id: number; seccion: number };

type PlantillaPromocion = {
  contrato_version: string | null;
  plantilla_activa: number | null;
  plantillas_aceptadas: number[] | null;
  posiciones: PosicionPlantilla[] | null;
};

export type InicioPromocion = PlantillaPromocion & (
  | { modelo: "ALMOLOYA_V1"; roles: ["ENLACE", "RFV", "FAMILIAR"]; candidaturas_por_puesto: 2; metas: MetaSeccionPromocion[] }
  | { modelo?: undefined; roles?: undefined; candidaturas_por_puesto?: undefined; metas?: undefined }
);

export type Inicio = {
  hora_servidor: string;
  cuenta: { cuenta_id: string; nombre_visible: string };
  permisos: Permiso[];
  territorio: {
    activa: VersionTerritorialActiva | null;
    aceptadas: VersionTerritorialAceptada[];
  };
  promocion: InicioPromocion;
  vinculos_version: number;
  limites: {
    max_bytes_solicitud: number | null;
    foto_max_bytes: number | null;
    /** `comun.cfg('foto_mime_permitidos')`: arreglo jsonb de MIME, p. ej. ["image/jpeg"]. */
    foto_mime_permitidos: string[];
    max_ids_estado: number | null;
  };
};

// ------------------------------------------------------------------
// 2) public.captura_catalogo_territorial(text,bigint,smallint,smallint)
// ------------------------------------------------------------------

export type ArgsCatalogoTerritorial = {
  p_modulo: Modulo;
  p_version_id: number;
  p_municipio_clave: number;
  p_distrito_local: number;
};

/** Fila compacta: [seccion_version_id, numero, distrito_federal]. */
export type FilaSeccion = [number, number, number];

export type CatalogoTerritorial = {
  version_id: number;
  municipio_clave: number;
  distrito_local: number;
  secciones: FilaSeccion[];
  columnas: ["seccion_version_id", "numero", "distrito_federal"];
};

// ------------------------------------------------------------------
// 3) public.captura_vinculos_snapshot(bigint)
// ------------------------------------------------------------------

/** Fila compacta: [vinculo_id, nombre_completo, telefono, activo, version]. */
export type FilaVinculo = [string, string, string | null, boolean, number];

export type VinculosSnapshot =
  | { version: number; sin_cambios: true }
  | {
      version: number;
      sin_cambios: false;
      vinculos: FilaVinculo[];
      columnas: ["vinculo_id", "nombre_completo", "telefono", "activo", "version"];
    };

// ------------------------------------------------------------------
// 4) public.captura_vinculo_guardar(uuid,text,text,integer)
// 5) public.captura_vinculo_estado(uuid,boolean,integer)
// ------------------------------------------------------------------

export type ArgsVinculoGuardar = {
  p_vinculo_id: string;
  p_nombre_completo: string;
  p_telefono: string | null;
  p_version_esperada: number | null;
};

export type VinculoGuardado = {
  cambio: "ALTA" | "EDICION" | "SIN_CAMBIOS";
  vinculo_id: string;
  version: number;
  activo: boolean;
  catalogo_version: number;
};

export type ArgsVinculoEstado = {
  p_vinculo_id: string;
  p_activo: boolean;
  p_version_esperada: number | null;
};

export type VinculoEstado = {
  /** SQL instalado: REACTIVACION | DESACTIVACION | SIN_CAMBIOS. */
  cambio: "REACTIVACION" | "DESACTIVACION" | "SIN_CAMBIOS";
  vinculo_id: string;
  version: number;
  activo: boolean;
  catalogo_version: number;
};

// ------------------------------------------------------------------
// 6) public.captura_estado(uuid[])  — acuses de PROMOCIÓN
// ------------------------------------------------------------------

/**
 * El cuerpo de cada acuse lo arma `promocion.ack(captura_id, true)`, función
 * interna no incluida en las 17 exportadas. Se tipa como objeto abierto con
 * `captura_id` garantizado; el resto se lee con cuidado en el adaptador.
 */
export type AcusePromocion = { captura_id: string } & Record<string, unknown>;

export type EstadoCapturasPromocion = {
  hora_servidor: string;
  capturas: AcusePromocion[];
};

// ------------------------------------------------------------------
// 7) public.promocion_seccion_estado(bigint)
// 8) public.promocion_avance_resumen(text)
// ------------------------------------------------------------------

export type DesgloseAvance = "TOTAL" | "MUNICIPIO" | "DISTRITO_LOCAL";

/** Fila compacta: [posicion_clave, provisionales, excedentes, retenidas]. */
export type FilaOcupacion = [string, number, number, number];

export type ResumenSeccionPromocion = {
  metas: MetasPromocion;
  enlaces_cubiertos: number;
  rfv_cubiertos: number;
  familiares_cubiertos: number;
  familiares_cobertura_minima: number;
  rfv_con_minimo_familiares: number;
  posiciones_previstas: number;
  /** La cobertura familiar se limita al mínimo por puesto RFV. */
  posiciones_cubiertas: number;
  candidaturas_provisionales: number;
  excedentes: number;
  retenidas: number;
  bajas: number;
  capturas_recibidas: number;
};

/** Cuerpo de `promocion_seccion_estado` (después de quitar `ok`). */
export type SeccionEstadoPromocion = {
  modelo: "ALMOLOYA_V1";
  generado_en: string;
  fuente: "EN_VIVO";
  seccion: { seccion_version_id: number; version_id: number; numero: number; municipio_clave: number; distrito_local: number };
  plantilla_version: number;
  resumen: ResumenSeccionPromocion;
  /** Sólo posiciones con actividad: [clave, provisionales 0-2, excedentes, retenidas]. */
  ocupacion: FilaOcupacion[];
  columnas_ocupacion: ["posicion_clave", "provisionales", "excedentes", "retenidas"];
};

export type TotalAvancePromocion = {
  enlaces_meta: number;
  rfv_meta: number;
  familiares_meta: number;
  enlaces: number;
  rfv: number;
  familiares: number;
  familiares_cobertura: number;
  rfv_con_minimo: number;
  previstas: number;
  cubiertas: number;
  candidaturas: number;
  excedentes: number;
  retenidas: number;
};

/** Cuerpo de `promocion_avance_resumen` (después de quitar `ok`). */
export type AvanceResumenPromocion = {
  modelo: "ALMOLOYA_V1";
  generado_en: string;
  fuente: "EN_VIVO";
  plantilla_version: number | null;
  desglose: DesgloseAvance;
  secciones: { numero: number; seccion_version_id: number; municipio_clave: number; distrito_local: number; resumen: ResumenSeccionPromocion }[];
  total: TotalAvancePromocion;
  porcentaje: number | null;
  zona_horaria: string;
};

// ------------------------------------------------------------------
// 9) public.promocion_recibir_captura(jsonb)
// ------------------------------------------------------------------

export type DomicilioEstado = "PRESENTE" | "ILEGIBLE" | "NO_PRESENTE";
export type OrigenCaptura = "OCR" | "OCR_REVISADO" | "MANUAL";

export type PosicionPromocion = { enlace: number } & (
  | { rol: "ENLACE"; rfv: null; familiar: null }
  | { rol: "RFV"; rfv: number; familiar: null }
  | { rol: "FAMILIAR"; rfv: number; familiar: number }
);

export type SolicitudPromocion = {
  contrato_version: string;
  captura_id: string;
  modulo: "PROMOCION";
  vinculo: { id: string; version: number };
  territorio: { seccion_version_id: number };
  posicion: { plantilla_version: number } & (
    PosicionPromocion | Pick<PosicionPlantilla, "rol" | "grupo" | "ordinal">
  );
  persona: {
    nombre_completo: string;
    clave_elector: string;
    celular?: string | null;
    seccion_ine?: string | null;
    domicilio_estado: DomicilioEstado;
    domicilio: string | null;
    origen: OrigenCaptura;
  };
  extras?: Record<string, unknown>;
  cliente_creado_en?: string;
  transporte?: { dispositivo: string } & Record<string, unknown>;
};

// ------------------------------------------------------------------
// 10) public.captura_foto_solicitar(uuid,uuid,text,text,integer,text,boolean)
// 11) public.captura_foto_confirmar(uuid)
// ------------------------------------------------------------------

export type TipoFoto = "INE_FRENTE" | "INE_REVERSO" | "OTRA";

export type ArgsFotoSolicitar = {
  p_captura_id: string;
  p_foto_id: string;
  p_tipo: TipoFoto;
  p_mime: string;
  p_bytes: number;
  p_sha256: string | null;
  p_reemplazar: boolean;
};

export type FotoAutorizada = {
  bucket: string;
  object_path: string;
  foto_id: string;
  estado: string;
  version: number;
  max_bytes: number;
  upsert: boolean;
};

export type FotoConfirmada = {
  foto_id: string;
  estado: "CONFIRMADA" | string;
  verificacion_contenido: "PENDIENTE" | "VERIFICADO" | string;
} & Record<string, unknown>;

// ------------------------------------------------------------------
// 12) defensa_api.get_catalogo_version()
// ------------------------------------------------------------------

export type RolDefensa = "RG" | "RC";
export type CalidadDefensa = "TITULAR" | "SUPLENTE";

export type CupoRegla = {
  rol: RolDefensa;
  tipo_casilla: string | null;
  calidad: CalidadDefensa;
  espacios: number;
  candidaturas_por_espacio: number;
};

export type CatalogoVersionDefensa = {
  org_version_id: number;
  codigo: string;
  version_territorial_id: number;
  activada_en: string;
  territorio_compatible: boolean;
  reglas: { regla_version_id: number; codigo: string; cupos: CupoRegla[] } | null;
};

// ------------------------------------------------------------------
// 13) defensa_api.get_catalogo_segmento(uuid,integer,integer)
// 14) defensa_api.get_zonas(uuid,integer,integer,text,integer)
// 15) defensa_api.get_zona_detalle(uuid,bigint)
// 16) defensa_api.estado_capturas(uuid[])
// 17) defensa_api.recibir_captura(jsonb)
// ------------------------------------------------------------------

export type ArgsCatalogoSegmento = {
  p_cuenta_id: string | null;
  p_distrito_local: number;
  p_municipio_ine: number | null;
};

export type ZonaSegmento = {
  zona_uid: number;
  clave_rg: string;
  etiqueta: string | null;
  secciones: { seccion_id: number; seccion: number; municipio_ine: number }[] | null;
  casillas: { casilla_uid: number; seccion_id: number; etiqueta: string; tipo: string }[];
};

export type CatalogoSegmento = { org_version_id: number; distrito_local: number; zonas: ZonaSegmento[] };

export type ArgsZonas = {
  p_cuenta_id: string | null;
  p_distrito_local: number | null;
  p_municipio_ine: number | null;
  p_despues_de: string | null;
  /** 1..200 */
  p_limite: number;
};

export type { ZonasPagina } from "@/lib/schemas/defensa";

/** `p_zona_uid` es bigint en la firma instalada. */
export type ArgsZonaDetalle = { p_cuenta_id: string | null; p_zona_uid: number };

export type { ZonaDetalle } from "@/lib/schemas/defensa";

/** `defensa._acuse_minimo` es interna: objeto abierto con `captura_id`. */
export type AcuseDefensa = { captura_id: string } & Record<string, unknown>;

export type SolicitudDefensa = {
  contrato: "DEFENSA_RECEPCION_V1";
  modulo?: "DEFENSA";
  captura_id: string;
  cuenta_id?: string;
  rol: RolDefensa;
  calidad: CalidadDefensa;
  org_version_id: number;
  zona_uid?: number;
  casilla_uid?: number;
  vinculo_id: string;
  vinculo_version: number;
  persona: Record<string, unknown>;
  contexto?: Record<string, unknown>;
};

export type RecepcionDefensa = {
  recepcion: "NUEVA" | "REPETIDA";
  captura_id: string;
  version_activa?: number;
  /** SQL instalado: `v_version IS DISTINCT FROM v_activa` → booleano. */
  version_obsoleta?: boolean;
  servidor_en?: string;
} & Record<string, unknown>;

// ------------------------------------------------------------------
// Inventario, para pruebas y documentación en pantalla
// ------------------------------------------------------------------

export const RPC_PUBLIC = [
  "captura_inicio",
  "captura_catalogo_territorial",
  "captura_vinculos_snapshot",
  "captura_vinculo_guardar",
  "captura_vinculo_estado",
  "captura_estado",
  "promocion_seccion_estado",
  "promocion_avance_resumen",
  "promocion_recibir_captura",
  "captura_foto_solicitar",
  "captura_foto_confirmar",
] as const;

export const RPC_DEFENSA_API = [
  "get_catalogo_version",
  "get_catalogo_segmento",
  "get_zonas",
  "get_zona_detalle",
  "estado_capturas",
  "recibir_captura",
] as const;

export type NombreRpcPublic = (typeof RPC_PUBLIC)[number];
export type NombreRpcDefensa = (typeof RPC_DEFENSA_API)[number];
