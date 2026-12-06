import { ErrorApi } from "@/lib/api/errores";
import { estadoCapturasPromocion, recibirCapturaPromocion } from "@/lib/api/public";
import { estadoCapturasDefensa, recibirCapturaDefensa } from "@/lib/api/defensa";
import type { PuertoRpc } from "@/lib/api/transporte";
import { buscarAcusePromocion, parseAcusePromocion } from "@/lib/queue/ack-promocion";
import { buscarAcuseDefensa, parseRecepcionDefensa } from "@/lib/queue/ack-defensa";
import type { ConsultaOutcome, EnvioOutcome, EnvioPort, MetaConsulta, RequestPayload } from "@/lib/queue/types";

/** `defensa_api.estado_capturas` sólo devuelve acuses recibidos en los últimos 30 días. */
export const VENTANA_ACUSES_DEFENSA_MS = 30 * 24 * 60 * 60_000;
/** Margen para no decidir "no existe" al filo de la ventana. */
const MARGEN_VENTANA_MS = 24 * 60 * 60_000;

export function fueraDeVentanaDefensa(meta: MetaConsulta): boolean {
  const inicio = Date.parse(meta.primerEnvioEn);
  if (Number.isNaN(inicio)) return true; // sin fecha fiable no se puede afirmar ausencia
  return (meta.ahora ?? Date.now()) - inicio > VENTANA_ACUSES_DEFENSA_MS - MARGEN_VENTANA_MS;
}

/**
 * Puerto de envío real: UNA función por módulo y por operación, cada una
 * contra su RPC. Clasifica el resultado para el motor de cola:
 *
 *   CONFIRMADO  acuse estricto verificado (captura_id igual y forma del SQL);
 *   INCIERTO    red / timeout / transitorio / respuesta inválida al escribir;
 *   RECHAZADO   contrato, contexto, conflicto: alguien debe corregir;
 *   AUTH        sin sesión o no autorizado: refrescar/entrar.
 *
 * Nunca mezcla parsers: el acuse de Promoción es un objeto con `ok`; el de
 * Defensa es `recepcion` en recepción y un ARREGLO en consulta.
 */
function clasificar(error: unknown): EnvioOutcome {
  const e = error instanceof ErrorApi ? error : new ErrorApi("envio", "DESCONOCIDO", null, null, "escritura");
  switch (e.clase) {
    case "autenticacion":
      return { kind: "AUTH", error: e };
    case "recepcion_incierta":
    case "consulta":
      return { kind: "INCIERTO", error: e };
    case "contrato":
    case "conflicto":
    case "configuracion":
      return { kind: "RECHAZADO", error: e };
  }
}

function clasificarConsulta(error: unknown): ConsultaOutcome {
  const e = error instanceof ErrorApi ? error : new ErrorApi("acuse", "DESCONOCIDO");
  if (e.clase === "autenticacion") return { kind: "AUTH", error: e };
  return { kind: "FALLO", error: e };
}

export function crearEnvio(puerto: PuertoRpc): EnvioPort {
  return {
    async enviar(payload: RequestPayload): Promise<EnvioOutcome> {
      const capturaId = payload.solicitud.captura_id;
      try {
        if (payload.modulo === "PROMOCION") {
          const cuerpo = await recibirCapturaPromocion(puerto, payload.solicitud);
          const v = parseAcusePromocion({ ok: true, ...cuerpo }, capturaId);
          if (v.outcome === "CONFIRMADO") return { kind: "CONFIRMADO", acuse: v.acuse };
          return { kind: "INCIERTO", error: new ErrorApi("public.promocion_recibir_captura", "RESPUESTA_INVALIDA", v.reason, null, "escritura") };
        }
        const cuerpo = await recibirCapturaDefensa(puerto, payload.solicitud);
        const v = parseRecepcionDefensa(cuerpo, capturaId);
        if (v.outcome === "CONFIRMADO") return { kind: "CONFIRMADO", acuse: v.acuse };
        return { kind: "INCIERTO", error: new ErrorApi("defensa_api.recibir_captura", "RESPUESTA_INVALIDA", v.reason, null, "escritura") };
      } catch (error) {
        return clasificar(error);
      }
    },

    async consultar(payload: RequestPayload, meta: MetaConsulta): Promise<ConsultaOutcome> {
      const capturaId = payload.solicitud.captura_id;
      try {
        if (payload.modulo === "PROMOCION") {
          const r = await estadoCapturasPromocion(puerto, [capturaId]);
          const v = buscarAcusePromocion(r.capturas, capturaId);
          if (v === null) return { kind: "NO_EXISTE" };
          if (v.outcome === "CONFIRMADO") return { kind: "ENCONTRADA", acuse: v.acuse };
          return { kind: "FALLO", error: new ErrorApi("public.captura_estado", "RESPUESTA_INVALIDA", v.reason) };
        }
        const arreglo = await estadoCapturasDefensa(puerto, [capturaId]);
        const v = buscarAcuseDefensa(arreglo, capturaId);
        // Dentro de la ventana de 30 días una ausencia sí significa NO_EXISTE.
        // Fuera de ella la lista vacía no prueba nada: INDETERMINADA.
        if (v === null) return fueraDeVentanaDefensa(meta) ? { kind: "INDETERMINADA", motivo: "FUERA_DE_VENTANA_30_DIAS" } : { kind: "NO_EXISTE" };
        if (v.outcome === "CONFIRMADO") return { kind: "ENCONTRADA", acuse: v.acuse };
        return { kind: "FALLO", error: new ErrorApi("defensa_api.estado_capturas", "RESPUESTA_INVALIDA", v.reason) };
      } catch (error) {
        return clasificarConsulta(error);
      }
    },
  };
}
