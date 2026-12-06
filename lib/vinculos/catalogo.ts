import { ErrorApi } from "@/lib/api/errores";
import { vinculoGuardar, vinculosSnapshot } from "@/lib/api/public";
import type { PuertoRpc } from "@/lib/api/transporte";
import type { FilaVinculo, VinculoGuardado } from "@/lib/api/tipos";
import { validarVinculo } from "@/lib/vinculos/validacion";

/**
 * Catálogo de vínculos de la cuenta, en memoria y versionado con
 * `vinculos_version` del servidor.
 *
 * AISLAMIENTO DE SESIONES (corrección C-1): cada operación asíncrona captura la
 * generación vigente al empezar; `limpiarCatalogo()` (SIGNED_OUT, logout) y un
 * cambio de usuario avanzan la generación, y cualquier respuesta que llegue
 * con una generación vieja se descarta sin tocar el estado. Así una lectura o
 * escritura iniciada por la cuenta A nunca escribe en el catálogo de B.
 *
 * RESPUESTAS INVÁLIDAS (corrección C-3): los cuerpos pasan por los validadores
 * de `lib/schemas/vinculos.ts` dentro de la capa de API; un cuerpo malformado
 * llega aquí como `ErrorApi(RESPUESTA_INVALIDA)` y el catálogo no cambia.
 *
 * El teléfono se conserva en el contrato del servidor. El catálogo en
 * memoria conserva los datos que se necesitan para seleccionar un promotor.
 */
export type Vinculo = { id: string; nombre: string; activo: boolean; version: number };

export type EstadoCatalogo = { userId: string | null; version: number | null; vinculos: Vinculo[]; cargadoEn: number | null };

let estado: EstadoCatalogo = { userId: null, version: null, vinculos: [], cargadoEn: null };
let generacion = 0;
const oyentes = new Set<(e: EstadoCatalogo) => void>();
let enVuelo: { generacion: number; promesa: Promise<EstadoCatalogo> } | null = null;

function emitir(nuevo: EstadoCatalogo) {
  estado = nuevo;
  for (const o of oyentes) o(estado);
}

export function catalogoActual(): EstadoCatalogo {
  return estado;
}

export function generacionCatalogo(): number {
  return generacion;
}

export function suscribirCatalogo(o: (e: EstadoCatalogo) => void): () => void {
  oyentes.add(o);
  o(estado);
  return () => void oyentes.delete(o);
}

/** Invalida todo lo pendiente y vacía el catálogo. Se llama en SIGNED_OUT y al cambiar de usuario. */
export function limpiarCatalogo() {
  generacion += 1;
  enVuelo = null;
  emitir({ userId: null, version: null, vinculos: [], cargadoEn: null });
}

function asegurarUsuario(userId: string) {
  if (estado.userId !== userId) {
    generacion += 1;
    enVuelo = null;
    emitir({ userId, version: null, vinculos: [], cargadoEn: null });
  }
}

/** ¿Sigue vigente la operación iniciada en `gen` para `userId`? */
function vigente(gen: number, userId: string): boolean {
  return gen === generacion && estado.userId === userId;
}

export function filaAVinculo(f: FilaVinculo): Vinculo {
  return { id: f[0], nombre: f[1], activo: f[3], version: f[4] };
}

export class OperacionDescartadaError extends Error {
  override readonly name = "OperacionDescartadaError";
}

/** Pide el snapshot (incremental por versión). `force` ignora la versión local. */
export function refrescar(puerto: PuertoRpc, userId: string, force = false): Promise<EstadoCatalogo> {
  asegurarUsuario(userId);
  if (enVuelo && enVuelo.generacion === generacion && !force) return enVuelo.promesa;
  const gen = generacion;
  const versionLocal = force ? null : estado.version;
  const promesa = vinculosSnapshot(puerto, versionLocal)
    .then((r) => {
      if (!vigente(gen, userId)) throw new OperacionDescartadaError("sesion cambiada durante la lectura");
      if (estado.version !== null && r.version < estado.version) return estado;
      if (r.sin_cambios) emitir({ ...estado, version: r.version, cargadoEn: Date.now() });
      else emitir({ userId, version: r.version, vinculos: r.vinculos.map(filaAVinculo), cargadoEn: Date.now() });
      return estado;
    })
    .finally(() => {
      if (enVuelo?.generacion === gen) enVuelo = null;
    });
  enVuelo = { generacion: gen, promesa };
  return promesa;
}

const RPC_ALTA = "public.captura_vinculo_guardar";

/** Aplica un alta confirmada y recarga el snapshot si quedaron cambios intermedios. */
async function aplicar(puerto: PuertoRpc, userId: string, gen: number, r: VinculoGuardado, nombre: string): Promise<void> {
  if (!vigente(gen, userId)) throw new OperacionDescartadaError("sesion cambiada durante la escritura");
  const versionLocal = estado.version ?? 0;
  if (r.catalogo_version > versionLocal + 1) {
    const snapshot = await refrescar(puerto, userId, true);
    if (snapshot.version === null || snapshot.version < r.catalogo_version || !snapshot.vinculos.some((v) => v.id === r.vinculo_id)) {
      throw new ErrorApi(RPC_ALTA, "RESPUESTA_INVALIDA", "el catálogo quedó atrás del alta", null, "escritura");
    }
    return;
  }
  if (r.catalogo_version < versionLocal) return;
  const existente = estado.vinculos.find((v) => v.id === r.vinculo_id);
  const actualizado: Vinculo = {
    id: r.vinculo_id,
    nombre,
    activo: r.activo,
    version: r.version,
  };
  const lista = existente ? estado.vinculos.map((v) => (v.id === r.vinculo_id ? actualizado : v)) : [actualizado, ...estado.vinculos];
  emitir({ ...estado, userId, vinculos: lista, version: r.catalogo_version, cargadoEn: Date.now() });
}

export type ResultadoEscritura =
  | { ok: true; cambio: "ALTA" | "SIN_CAMBIOS" }
  | { ok: false; errores: { nombre?: string; telefono?: string } }
  | { ok: false; conflicto: true; versionActual: number | null; mensaje: string }
  | { ok: false; descartada: true }
  | { ok: false; error: ErrorApi };

function versionDeConflicto(e: ErrorApi): number | null {
  const m = /version_actual=(\d+)/.exec(e.detalle ?? "");
  return m ? Number(m[1]) : null;
}

async function manejarFallo(puerto: PuertoRpc, userId: string, gen: number, error: unknown): Promise<ResultadoEscritura> {
  if (error instanceof OperacionDescartadaError || !vigente(gen, userId)) return { ok: false, descartada: true };
  if (error instanceof ErrorApi && error.codigo === "CONFLICTO_VERSION") {
    const versionActual = versionDeConflicto(error);
    await refrescar(puerto, userId, true).catch(() => undefined);
    return { ok: false, conflicto: true, versionActual, mensaje: "Hay un alta previa con este identificador y otros datos. Revisa la lista de promotores." };
  }
  if (error instanceof ErrorApi && error.codigo === "RESPUESTA_INVALIDA") {
    // El servidor respondió algo que no es el contrato: no se sabe si escribió.
    // El catálogo no se toca; se recarga para ver la verdad del servidor.
    await refrescar(puerto, userId, true).catch(() => undefined);
    return { ok: false, error };
  }
  return { ok: false, error: error instanceof ErrorApi ? error : new ErrorApi(RPC_ALTA, "DESCONOCIDO", null, null, "escritura") };
}

/** Alta de promotor. El llamador conserva el UUID hasta confirmar la operación. */
export async function guardar(puerto: PuertoRpc, userId: string, args: { id: string; nombre: string; telefono: string }): Promise<ResultadoEscritura> {
  const v = validarVinculo(args.nombre, args.telefono);
  if (!v.ok) return { ok: false, errores: v.errores };
  asegurarUsuario(userId);
  const gen = generacion;
  try {
    const r = await vinculoGuardar(puerto, { p_vinculo_id: args.id, p_nombre_completo: v.nombre, p_telefono: v.telefono, p_version_esperada: null });
    if (r.cambio === "EDICION" || r.vinculo_id !== args.id) {
      throw new ErrorApi(RPC_ALTA, "RESPUESTA_INVALIDA", "el acuse no corresponde al alta", null, "escritura");
    }
    await aplicar(puerto, userId, gen, r, v.nombre);
    return { ok: true, cambio: r.cambio };
  } catch (error) {
    return manejarFallo(puerto, userId, gen, error);
  }
}
