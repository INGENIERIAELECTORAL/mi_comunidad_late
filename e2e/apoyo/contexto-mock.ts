import { METAS_MOCK, PLANTILLA_MOCK, VERSION_TERRITORIAL_MOCK } from "@/lib/api/mocks/inicio.mock";

export const ID_VINCULO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

export const MOCK_CATALOGO_TERRITORIAL = {
  ok: true,
  version_id: VERSION_TERRITORIAL_MOCK,
  municipio_clave: 6,
  distrito_local: 29,
  secciones: METAS_MOCK.map((m) => [m.seccion_version_id, m.seccion, 23]),
  columnas: ["seccion_version_id", "numero", "distrito_federal"],
};

export const MOCK_VINCULOS = {
  ok: true,
  version: 7,
  sin_cambios: false,
  vinculos: [[ID_VINCULO, "VÍNCULO MOCK UNO", "6640000000", true, 2]],
  columnas: ["vinculo_id", "nombre_completo", "telefono", "activo", "version"],
};

export function resumenMock(meta: (typeof METAS_MOCK)[number]) {
  return {
    metas: { enlaces: meta.enlaces, rfv: meta.rfv, familiares_minimos: meta.familiares_minimos },
    enlaces_cubiertos: 0,
    rfv_cubiertos: 0,
    familiares_cubiertos: 0,
    familiares_cobertura_minima: 0,
    rfv_con_minimo_familiares: 0,
    posiciones_previstas: meta.enlaces + meta.rfv + meta.familiares_minimos,
    posiciones_cubiertas: 0,
    candidaturas_provisionales: 0,
    excedentes: 0,
    retenidas: 0,
    bajas: 0,
    capturas_recibidas: 0,
  };
}

/** Respuesta sintética que conserva la forma de las RPC de Almoloya. */
export function estadoSeccionMock(id: number) {
  const meta = METAS_MOCK.find((m) => m.seccion_version_id === id) ?? METAS_MOCK[0]!;
  const primera = meta === METAS_MOCK[0];
  return {
    ok: true,
    modelo: "ALMOLOYA_V1",
    generado_en: "2026-01-01T00:00:00+00:00",
    fuente: "EN_VIVO",
    seccion: {
      seccion_version_id: meta.seccion_version_id,
      version_id: VERSION_TERRITORIAL_MOCK,
      numero: meta.seccion,
      municipio_clave: 6,
      distrito_local: 29,
    },
    plantilla_version: PLANTILLA_MOCK,
    resumen: {
      ...resumenMock(meta),
      ...(primera ? { enlaces_cubiertos: 1, posiciones_cubiertas: 1, candidaturas_provisionales: 2, capturas_recibidas: 2 } : {}),
    },
    ocupacion: primera ? [[`SV${meta.seccion_version_id}-E1`, 2, 0, 0]] : [],
    columnas_ocupacion: ["posicion_clave", "provisionales", "excedentes", "retenidas"],
  };
}

export const MOCK_SECCION_ESTADO = estadoSeccionMock(900001);

export const MOCK_AVANCE = {
  ok: true,
  modelo: "ALMOLOYA_V1",
  generado_en: "2026-01-01T00:00:00+00:00",
  fuente: "EN_VIVO",
  desglose: "TOTAL",
  plantilla_version: PLANTILLA_MOCK,
  secciones: METAS_MOCK.map((m) => ({
    numero: m.seccion,
    seccion_version_id: m.seccion_version_id,
    municipio_clave: 6,
    distrito_local: 29,
    resumen: resumenMock(m),
  })),
  total: {
    enlaces_meta: 45, rfv_meta: 450, familiares_meta: 2250,
    enlaces: 0, rfv: 0, familiares: 0, familiares_cobertura: 0, rfv_con_minimo: 0,
    previstas: 2745, cubiertas: 0, candidaturas: 0, excedentes: 0, retenidas: 0,
  },
  porcentaje: 0,
  zona_horaria: "America/Mexico_City",
};

export function ackPromocion(capturaId: string, estadoCand = "PROVISIONAL") {
  return {
    ok: true,
    codigo: "RECIBIDA",
    captura_id: capturaId,
    estado_recepcion: "RECIBIDA",
    recibida_en: "2026-01-01T00:00:00+00:00",
    hora_servidor: "2026-01-01T00:00:01+00:00",
    contrato_version: "PROMOCION-ALMOLOYA-1",
    recuperada: false,
    candidatura: { estado: estadoCand, slot: estadoCand === "PROVISIONAL" ? 1 : null, posicion_clave: "SV900001-E1", plantilla_version: PLANTILLA_MOCK },
    fotos: [],
  };
}

export const OCR_MOCK = {
  nombre_completo: "PERSONA FICTICIA DE PRUEBA",
  domicilio_ine_texto: "CALLE FICTICIA 12-A S/N COL MOCK",
  clave_elector: "MOCKAB12345678H900",
  seccion: "0151",
  ocr_calidad: "ACEPTABLE",
};
