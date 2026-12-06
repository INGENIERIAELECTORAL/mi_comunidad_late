import type { AvanceResumenPromocion, DesgloseAvance } from "@/lib/api/tipos";

/**
 * Estado de la pantalla de avance (corrección C-2). Cada respuesta se guarda
 * CON el desglose que la originó y con el número de solicitud. Sólo se pinta
 * si coincide con el desglose seleccionado; una respuesta tardía de otra
 * solicitud se descarta; un error nunca deja a la vista datos de otro desglose.
 */
export type EstadoAvance = {
  seleccionado: DesgloseAvance;
  /** Número de la solicitud más reciente; las respuestas con otro número se ignoran. */
  solicitud: number;
  cargando: boolean;
  /** Último cuerpo válido recibido, con su desglose. */
  datos: { desglose: DesgloseAvance; cuerpo: AvanceResumenPromocion } | null;
  /** Error de la solicitud vigente, si la hubo. */
  error: string | null;
};

export const AVANCE_INICIAL: EstadoAvance = { seleccionado: "TOTAL", solicitud: 0, cargando: false, datos: null, error: null };

export type AccionAvance =
  | { tipo: "pedir"; desglose: DesgloseAvance }
  | { tipo: "respuesta"; solicitud: number; desglose: DesgloseAvance; cuerpo: AvanceResumenPromocion }
  | { tipo: "error"; solicitud: number; mensaje: string };

export function reducirAvance(estado: EstadoAvance, accion: AccionAvance): EstadoAvance {
  switch (accion.tipo) {
    case "pedir":
      return { ...estado, seleccionado: accion.desglose, solicitud: estado.solicitud + 1, cargando: true, error: null };
    case "respuesta":
      if (accion.solicitud !== estado.solicitud) return estado; // tardía: se descarta
      // El cuerpo trae `desglose`; si el servidor devolviera otro, no se acepta como el pedido.
      if (accion.cuerpo.desglose !== accion.desglose || accion.desglose !== estado.seleccionado) {
        return { ...estado, cargando: false, error: "El servidor respondió con un desglose distinto al pedido." };
      }
      return { ...estado, cargando: false, error: null, datos: { desglose: accion.desglose, cuerpo: accion.cuerpo } };
    case "error":
      if (accion.solicitud !== estado.solicitud) return estado;
      return { ...estado, cargando: false, error: accion.mensaje };
  }
}

/** Datos que la pantalla puede mostrar: sólo si pertenecen al desglose seleccionado. */
export function datosVisibles(estado: EstadoAvance): AvanceResumenPromocion | null {
  return estado.datos && estado.datos.desglose === estado.seleccionado ? estado.datos.cuerpo : null;
}
