"use client";

import { MotorFotos, type FotoEvent } from "@/lib/fotos/motor";
import { storageSupabase } from "@/lib/fotos/storage-supabase";
import { fotoStore, fotosDeCaptura, guardarFotoLocal, limpiarFotosHuerfanas } from "@/lib/storage/fotos-idb";
import { draftStore } from "@/lib/storage/idb";
import { readSession } from "@/lib/queue/browser";
import { puertoSupabase } from "@/lib/api/transporte";
import { estadoCapturasPromocion } from "@/lib/api/public";
import { estadoCapturasDefensa } from "@/lib/api/defensa";
import { fotoDeAcuseDefensa, fotosDeAcusePromocion } from "@/lib/fotos/acuse-fotos";
import { sha256Hex, validarFotoEvidencia, type LimitesFoto, type RechazoFoto } from "@/lib/fotos/validar";
import { newCaptureId } from "@/lib/domain/capture-id";
import type { FotoEvidencia } from "@/lib/fotos/tipos";
import type { Modulo, TipoFoto } from "@/lib/api/tipos";

function dispatch(e: FotoEvent) {
  if (typeof window === "undefined") return;
  const { type, ...detail } = e;
  window.dispatchEvent(new CustomEvent(type, { detail }));
}

let motor: MotorFotos | undefined;
function getMotor(): MotorFotos {
  motor ??= new MotorFotos({
    fotos: fotoStore,
    drafts: draftStore,
    session: { current: () => readSession(false), refresh: () => readSession(true) },
    rpc: puertoSupabase,
    storage: storageSupabase,
    emit: dispatch,
    isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine !== false),
  });
  return motor;
}

/** Cierre de sesión o cambio de cuenta: las operaciones en vuelo dejan de escribir. */
export function invalidarMotorFotos() {
  motor?.invalidar();
}

export async function syncFotos(forzar = false): Promise<void> {
  // Una foto LOCAL cuya captura ya no está en el teléfono no tiene a dónde ir.
  try {
    const s = await readSession(false);
    if (s) await limpiarFotosHuerfanas(s.userId);
  } catch {
    /* sin almacén: el motor lo reportará */
  }
  return getMotor().sync(forzar);
}

export type ResultadoAdjuntar = { ok: true; foto: FotoEvidencia; yaExistia: boolean } | { ok: false; motivo: RechazoFoto | "SIN_WEBCRYPTO" | "ALMACEN"; detalle?: string };

/**
 * Registra la fotografía como evidencia LOCAL de una captura, con el
 * consentimiento informado marcado por la persona capturista. Se valida aquí
 * (JPEG real, tamaño, MIME) y se calcula el SHA-256 que viajará en
 * `p_sha256`. No toca la red: la sube el motor cuando la captura tenga acuse.
 *
 * El `foto_id` nace aquí y no cambia nunca: cada reintento usa el mismo.
 */
export async function adjuntarFotoEvidencia(input: { capturaId: string; ownerAuthId: string; modulo: Modulo; tipo: TipoFoto; archivo: Blob; limites: Partial<LimitesFoto> | null }): Promise<ResultadoAdjuntar> {
  const bytes = new Uint8Array(await input.archivo.arrayBuffer());
  const v = validarFotoEvidencia(bytes, input.limites);
  if (!v.ok) return { ok: false, motivo: v.motivo, detalle: v.detalle };
  let sha256: string;
  try {
    sha256 = await sha256Hex(bytes);
  } catch {
    return { ok: false, motivo: "SIN_WEBCRYPTO" };
  }
  const ahora = new Date().toISOString();
  const foto: FotoEvidencia = {
    foto_id: newCaptureId(),
    captura_id: input.capturaId,
    ownerAuthId: input.ownerAuthId,
    modulo: input.modulo,
    tipo: input.tipo,
    estado: "LOCAL",
    mime: v.mime,
    bytes: v.bytes,
    sha256,
    blob: new Blob([bytes], { type: v.mime }),
    verificacion: "DESCONOCIDA",
    consentimiento: { informada: true, en: ahora },
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: ahora,
    updatedAt: ahora,
  };
  try {
    const guardada = await guardarFotoLocal(foto);
    return { ok: true, foto: guardada, yaExistia: guardada.foto_id !== foto.foto_id };
  } catch (e) {
    return { ok: false, motivo: "ALMACEN", detalle: e instanceof Error ? e.message : undefined };
  }
}

/**
 * «Reintentar foto»: sólo para REQUIERE_ATENCION (p. ej. tras recuperar el
 * permiso o la sesión). Vuelve al paso que corresponde según lo que ya se
 * tenga (ruta concedida → subir; sin ruta → solicitar), con el MISMO foto_id.
 */
export async function reintentarFoto(fotoId: string, ownerAuthId: string): Promise<boolean> {
  const f = await fotoStore.get(fotoId);
  if (!f || f.ownerAuthId !== ownerAuthId || f.estado !== "REQUIERE_ATENCION") return false;
  if (!f.blob) return false;
  await fotoStore.put({ ...f, estado: f.bucket && f.object_path ? "AUTORIZADA" : "LOCAL", nextAttemptAt: 0, lastErrorCode: undefined, detalle: undefined, updatedAt: new Date().toISOString() });
  void syncFotos();
  return true;
}

export type ResultadoComprobacionFoto = { kind: "ACTUALIZADA"; verificacion: FotoEvidencia["verificacion"]; estadoServidor: string } | { kind: "SIN_DATO"; motivo: string } | { kind: "FALLO"; mensaje: string };

/**
 * «Comprobar foto»: consulta el ACUSE de la captura (no Storage, al que el
 * teléfono no puede leer) y actualiza lo que el acuse diga:
 *  · Promoción: `fotos[].estado` y `fotos[].contenido` (PENDIENTE/VERIFICADO);
 *  · Defensa: `foto` (PENDIENTE/CONFIRMADA/RECHAZADA/SIN_FOTO), sin verificación.
 * Nada más que lo que el servidor devuelve se escribe.
 */
export async function comprobarFotoConAcuse(fotoId: string, ownerAuthId: string): Promise<ResultadoComprobacionFoto> {
  const f = await fotoStore.get(fotoId);
  if (!f || f.ownerAuthId !== ownerAuthId) return { kind: "FALLO", mensaje: "La foto no está en este teléfono." };
  try {
    if (f.modulo === "PROMOCION") {
      const r = await estadoCapturasPromocion(puertoSupabase, [f.captura_id]);
      const acuse = r.capturas.find((c) => c.captura_id.toLowerCase() === f.captura_id.toLowerCase());
      if (!acuse) return { kind: "SIN_DATO", motivo: "El servidor no devolvió acuse de esta captura." };
      const fotos = fotosDeAcusePromocion(acuse) ?? [];
      const mia = fotos.find((x) => x.foto_id.toLowerCase() === f.foto_id.toLowerCase());
      if (!mia) return { kind: "SIN_DATO", motivo: "El acuse no menciona esta foto (aún no autorizada, o rechazada)." };
      const patch: Partial<FotoEvidencia> = { verificacion: mia.verificacion, updatedAt: new Date().toISOString() };
      if (mia.estado === "CONFIRMADA" && f.estado !== "CONFIRMADA") Object.assign(patch, { estado: "CONFIRMADA", blob: undefined, confirmadaEn: new Date().toISOString() } satisfies Partial<FotoEvidencia>);
      if (mia.estado === "REEMPLAZADA" && f.estado !== "REEMPLAZADA") Object.assign(patch, { estado: "REEMPLAZADA", blob: undefined } satisfies Partial<FotoEvidencia>);
      await fotoStore.put({ ...f, ...patch });
      dispatch({ type: "foto:cambio", fotoId: f.foto_id, capturaId: f.captura_id, estado: patch.estado ?? f.estado });
      return { kind: "ACTUALIZADA", verificacion: mia.verificacion, estadoServidor: mia.estado };
    }
    const filas = await estadoCapturasDefensa(puertoSupabase, [f.captura_id]);
    const acuse = filas.find((c) => String(c.captura_id).toLowerCase() === f.captura_id.toLowerCase());
    if (!acuse) return { kind: "SIN_DATO", motivo: "El servidor no devolvió acuse de esta captura (ventana de 30 días)." };
    const estado = fotoDeAcuseDefensa(acuse);
    if (!estado) return { kind: "SIN_DATO", motivo: "El acuse no trae estado de foto." };
    await fotoStore.put({ ...f, updatedAt: new Date().toISOString() });
    return { kind: "ACTUALIZADA", verificacion: "DESCONOCIDA", estadoServidor: estado };
  } catch (e) {
    return { kind: "FALLO", mensaje: e instanceof Error && "mensaje" in e ? String((e as { mensaje: unknown }).mensaje) : "No se pudo consultar el acuse." };
  }
}

export { fotosDeCaptura, limpiarFotosHuerfanas };
