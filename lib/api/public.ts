import { esObjeto, llamarPublic } from "@/lib/api/llamar";
import { TIMEOUT_ESCRITURA_MS, TIMEOUT_LECTURA_MS, type PuertoRpc } from "@/lib/api/transporte";
import { parseInicio } from "@/lib/schemas/inicio";
import { parseAvanceResumen, parseSeccionEstado } from "@/lib/schemas/promocion";
import { parseEstado, parseGuardado, parseSnapshot } from "@/lib/schemas/vinculos";
import type {
  ArgsCatalogoTerritorial,
  ArgsFotoSolicitar,
  ArgsVinculoEstado,
  ArgsVinculoGuardar,
  AvanceResumenPromocion,
  CatalogoTerritorial,
  DesgloseAvance,
  EstadoCapturasPromocion,
  FotoAutorizada,
  FotoConfirmada,
  Inicio,
  SeccionEstadoPromocion,
  SolicitudPromocion,
  VinculoEstado,
  VinculoGuardado,
  VinculosSnapshot,
} from "@/lib/api/tipos";

/**
 * Las 11 RPC de `public`, una función por RPC, con el nombre y los argumentos
 * EXACTOS de la firma instalada. Ningún otro camino hacia el backend existe en
 * esta aplicación.
 *
 * Entrega A usa `inicio`. Las demás quedan tipadas y listas para B–E; sus
 * validadores son estructurales (forma mínima que la UI necesita) y se
 * endurecen en la entrega que los consume.
 */

const quitarOk = <T>(c: Record<string, unknown>): T => {
  const { ok: _ok, ...resto } = c;
  void _ok;
  return resto as T;
};

const objetoCon =
  <T>(...claves: string[]) =>
  (c: unknown): T | null =>
    esObjeto(c) && claves.every((k) => k in c) ? quitarOk<T>(c) : null;

// 1 ---------------------------------------------------------------
export function inicio(puerto: PuertoRpc): Promise<Inicio> {
  return llamarPublic(puerto, "captura_inicio", {}, TIMEOUT_LECTURA_MS, parseInicio);
}

// 2 ---------------------------------------------------------------
export function catalogoTerritorial(puerto: PuertoRpc, args: ArgsCatalogoTerritorial): Promise<CatalogoTerritorial> {
  return llamarPublic(
    puerto,
    "captura_catalogo_territorial",
    args,
    TIMEOUT_LECTURA_MS,
    objetoCon<CatalogoTerritorial>("version_id", "secciones", "columnas"),
  );
}

// 3 ---------------------------------------------------------------
export function vinculosSnapshot(puerto: PuertoRpc, versionLocal: number | null): Promise<VinculosSnapshot> {
  return llamarPublic(
    puerto,
    "captura_vinculos_snapshot",
    { p_version_local: versionLocal },
    TIMEOUT_LECTURA_MS,
    parseSnapshot,
  );
}

// 4 ---------------------------------------------------------------
export function vinculoGuardar(puerto: PuertoRpc, args: ArgsVinculoGuardar): Promise<VinculoGuardado> {
  return llamarPublic(
    puerto,
    "captura_vinculo_guardar",
    args,
    TIMEOUT_ESCRITURA_MS,
    parseGuardado,
    "escritura",
  );
}

// 5 ---------------------------------------------------------------
export function vinculoEstado(puerto: PuertoRpc, args: ArgsVinculoEstado): Promise<VinculoEstado> {
  return llamarPublic(
    puerto,
    "captura_vinculo_estado",
    args,
    TIMEOUT_ESCRITURA_MS,
    parseEstado,
    "escritura",
  );
}

// 6 ---------------------------------------------------------------
export function estadoCapturasPromocion(puerto: PuertoRpc, capturaIds: string[]): Promise<EstadoCapturasPromocion> {
  return llamarPublic(
    puerto,
    "captura_estado",
    { p_captura_ids: capturaIds },
    TIMEOUT_LECTURA_MS,
    (c) => (esObjeto(c) && Array.isArray(c.capturas) ? quitarOk<EstadoCapturasPromocion>(c) : null),
  );
}

// 7 ---------------------------------------------------------------
export function seccionEstadoPromocion(puerto: PuertoRpc, seccionVersionId: number): Promise<SeccionEstadoPromocion> {
  return llamarPublic(
    puerto,
    "promocion_seccion_estado",
    { p_seccion_version_id: seccionVersionId },
    TIMEOUT_LECTURA_MS,
    parseSeccionEstado,
  );
}

// 8 ---------------------------------------------------------------
export function avanceResumenPromocion(puerto: PuertoRpc, desglose: DesgloseAvance): Promise<AvanceResumenPromocion> {
  return llamarPublic(
    puerto,
    "promocion_avance_resumen",
    { p_desglose: desglose },
    TIMEOUT_LECTURA_MS,
    parseAvanceResumen,
  );
}

// 9 ---------------------------------------------------------------
export function recibirCapturaPromocion(puerto: PuertoRpc, solicitud: SolicitudPromocion): Promise<Record<string, unknown>> {
  return llamarPublic(
    puerto,
    "promocion_recibir_captura",
    { p_solicitud: solicitud },
    TIMEOUT_ESCRITURA_MS,
    (c) => (esObjeto(c) ? quitarOk<Record<string, unknown>>(c) : null),
    "escritura",
  );
}

// 10 --------------------------------------------------------------
export function fotoSolicitar(puerto: PuertoRpc, args: ArgsFotoSolicitar): Promise<FotoAutorizada> {
  return llamarPublic(
    puerto,
    "captura_foto_solicitar",
    args,
    TIMEOUT_ESCRITURA_MS,
    objetoCon<FotoAutorizada>("bucket", "object_path", "foto_id"),
    "escritura",
  );
}

// 11 --------------------------------------------------------------
export function fotoConfirmar(puerto: PuertoRpc, fotoId: string): Promise<FotoConfirmada> {
  return llamarPublic(
    puerto,
    "captura_foto_confirmar",
    { p_foto_id: fotoId },
    TIMEOUT_ESCRITURA_MS,
    objetoCon<FotoConfirmada>("foto_id", "estado"),
    "escritura",
  );
}
