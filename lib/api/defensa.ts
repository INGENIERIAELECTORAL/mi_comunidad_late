import { esObjeto, llamarDefensa } from "@/lib/api/llamar";
import { parseCatalogoSegmento, parseCatalogoVersion, parseZonaDetalle, parseZonasPagina } from "@/lib/schemas/defensa";
import { TIMEOUT_ESCRITURA_MS, TIMEOUT_LECTURA_MS, type PuertoRpc } from "@/lib/api/transporte";
import type {
  AcuseDefensa,
  ArgsCatalogoSegmento,
  ArgsZonaDetalle,
  ArgsZonas,
  CatalogoSegmento,
  CatalogoVersionDefensa,
  RecepcionDefensa,
  SolicitudDefensa,
  ZonaDetalle,
  ZonasPagina,
} from "@/lib/api/tipos";

/**
 * Las 6 RPC de `defensa_api`. Requisito operativo: el esquema `defensa_api`
 * debe estar en «Exposed schemas» de la Data API del proyecto; si no lo está,
 * PostgREST responde PGRST106 y aquí se traduce a `ESQUEMA_NO_EXPUESTO`.
 *
 * Los límites de contrato (máx. 100 ids, 1..200 por página, cuerpo ≤ 32 KiB)
 * se comprueban también aquí para no gastar una petición que el servidor va a
 * rechazar; la autoridad sigue siendo el servidor.
 */

const objetoCon =
  <T>(...claves: string[]) =>
  (c: unknown): T | null =>
    esObjeto(c) && claves.every((k) => k in c) ? (c as T) : null;

export const MAX_IDS_ESTADO_DEFENSA = 100;
export const LIMITE_ZONAS_MIN = 1;
export const LIMITE_ZONAS_MAX = 200;
export const MAX_BYTES_SOLICITUD_DEFENSA = 32 * 1024;

// 12 --------------------------------------------------------------
export function catalogoVersion(puerto: PuertoRpc): Promise<CatalogoVersionDefensa> {
  return llamarDefensa(
    puerto,
    "get_catalogo_version",
    {},
    TIMEOUT_LECTURA_MS,
    (c) => parseCatalogoVersion(c) as CatalogoVersionDefensa | null,
  );
}

// 13 --------------------------------------------------------------
export function catalogoSegmento(puerto: PuertoRpc, args: ArgsCatalogoSegmento): Promise<CatalogoSegmento> {
  return llamarDefensa(
    puerto,
    "get_catalogo_segmento",
    args,
    TIMEOUT_LECTURA_MS,
    (c) => parseCatalogoSegmento(c) as CatalogoSegmento | null,
  );
}

// 14 --------------------------------------------------------------
export function zonas(puerto: PuertoRpc, args: ArgsZonas): Promise<ZonasPagina> {
  const limite = Math.min(Math.max(Math.trunc(args.p_limite), LIMITE_ZONAS_MIN), LIMITE_ZONAS_MAX);
  return llamarDefensa(
    puerto,
    "get_zonas",
    { ...args, p_limite: limite },
    TIMEOUT_LECTURA_MS,
    (c) => parseZonasPagina(c) as ZonasPagina | null,
  );
}

// 15 --------------------------------------------------------------
export function zonaDetalle(puerto: PuertoRpc, args: ArgsZonaDetalle): Promise<ZonaDetalle> {
  return llamarDefensa(
    puerto,
    "get_zona_detalle",
    args,
    TIMEOUT_LECTURA_MS,
    (c) => parseZonaDetalle(c) as ZonaDetalle | null,
  );
}

// 16 --------------------------------------------------------------
/** Devuelve ARREGLO directo; sólo acuses de los últimos 30 días; máx. 100 ids. */
export async function estadoCapturasDefensa(puerto: PuertoRpc, capturaIds: string[]): Promise<AcuseDefensa[]> {
  if (capturaIds.length === 0) return [];
  const lote = capturaIds.slice(0, MAX_IDS_ESTADO_DEFENSA);
  return llamarDefensa(puerto, "estado_capturas", { p_captura_ids: lote }, TIMEOUT_LECTURA_MS, (c) =>
    Array.isArray(c) && c.every((a) => esObjeto(a) && typeof a.captura_id === "string") ? (c as AcuseDefensa[]) : null,
  );
}

// 17 --------------------------------------------------------------
export function recibirCapturaDefensa(puerto: PuertoRpc, solicitud: SolicitudDefensa): Promise<RecepcionDefensa> {
  return llamarDefensa(
    puerto,
    "recibir_captura",
    { p_captura: solicitud },
    TIMEOUT_ESCRITURA_MS,
    objetoCon<RecepcionDefensa>("recepcion", "captura_id"),
    "escritura",
  );
}
