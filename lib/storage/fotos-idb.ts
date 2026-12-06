"use client";

import { FOTOS, toPromise, withStoreDurable, draftStore } from "@/lib/storage/idb";
import { ESTADOS_FINALES_FOTO, type FotoEvidencia, type FotoStore } from "@/lib/fotos/tipos";

/**
 * Almacén IndexedDB de fotografías de evidencia (base `defensa-perrona` v2,
 * almacén `fotos`). Los bytes viajan como Blob y se borran del registro en
 * cuanto el servidor confirma o rechaza; el registro técnico (sin bytes ni
 * ruta útil para terceros) se conserva un tiempo para mostrar el estado.
 *
 * Aislamiento por usuario: igual que los borradores, cada fila lleva
 * `ownerAuthId` y toda lectura de pantalla filtra por él.
 */
export const fotoStore: FotoStore = {
  async list() {
    return withStoreDurable(FOTOS, "readonly", async (s) => (await toPromise(s.getAll())) as FotoEvidencia[]);
  },
  async get(id) {
    return withStoreDurable(FOTOS, "readonly", async (s) => (await toPromise(s.get(id))) as FotoEvidencia | undefined);
  },
  async put(f) {
    await withStoreDurable(FOTOS, "readwrite", (s) => {
      s.put(f);
    });
  },
  async remove(id) {
    await withStoreDurable(FOTOS, "readwrite", (s) => {
      s.delete(id);
    });
  },
};

export async function listOwnerFotos(ownerAuthId: string): Promise<FotoEvidencia[]> {
  const todas = await fotoStore.list();
  return todas.filter((f) => f.ownerAuthId === ownerAuthId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function fotosDeCaptura(capturaId: string, ownerAuthId: string): Promise<FotoEvidencia[]> {
  return (await listOwnerFotos(ownerAuthId)).filter((f) => f.captura_id === capturaId);
}

/** ¿La captura tiene alguna foto que todavía no terminó (ni confirmada, ni rechazada, ni duplicada)? */
export async function capturaConFotoEnCurso(capturaId: string, ownerAuthId: string): Promise<boolean> {
  return (await fotosDeCaptura(capturaId, ownerAuthId)).some((f) => !ESTADOS_FINALES_FOTO.has(f.estado));
}

/**
 * Alta de una foto LOCAL ligada a una captura del mismo usuario. Idempotente
 * por `foto_id`; si ya hay una foto del mismo tipo para la captura, no se crea
 * otra (devuelve la existente).
 */
export async function guardarFotoLocal(f: FotoEvidencia): Promise<FotoEvidencia> {
  return withStoreDurable(FOTOS, "readwrite", async (s) => {
    const existentes = (await toPromise(s.index("captura").getAll(f.captura_id))) as FotoEvidencia[];
    const previa = existentes.find((x) => x.ownerAuthId === f.ownerAuthId && x.tipo === f.tipo);
    if (previa) return previa;
    s.put(f);
    return f;
  });
}

/**
 * POLÍTICA DE CONSERVACIÓN LOCAL (docs/POLITICA_DATOS_LOCALES.md):
 *  · bytes de una foto: sólo mientras no haya confirmación/rechazo;
 *  · registro final: 24 h (lo retira el motor);
 *  · foto LOCAL cuya captura ya no existe en este teléfono (borrador
 *    descartado): se retira, una foto nunca viaja sin su captura;
 *  · nunca se retira una foto con bytes cuya captura siga pendiente o incierta.
 */
export async function limpiarFotosHuerfanas(ownerAuthId: string): Promise<number> {
  const fotos = await listOwnerFotos(ownerAuthId);
  let n = 0;
  for (const f of fotos) {
    if (f.estado !== "LOCAL") continue;
    const draft = await draftStore.get(f.captura_id);
    if (!draft) {
      await fotoStore.remove(f.foto_id);
      n += 1;
    }
  }
  return n;
}

/** Retira los registros finales (sin bytes) del usuario. Acción explícita de la persona. */
export async function purgeFotosFinales(ownerAuthId: string): Promise<number> {
  const fotos = await listOwnerFotos(ownerAuthId);
  const finales = fotos.filter((f) => ESTADOS_FINALES_FOTO.has(f.estado));
  for (const f of finales) await fotoStore.remove(f.foto_id);
  return finales.length;
}

/** Borra TODO lo del usuario, incluidos bytes de fotos no enviadas. Sólo bajo confirmación explícita. */
export async function purgeFotosOwner(ownerAuthId: string): Promise<number> {
  const fotos = await listOwnerFotos(ownerAuthId);
  for (const f of fotos) await fotoStore.remove(f.foto_id);
  return fotos.length;
}

/** Al descartar un borrador se descartan sus fotos locales (todavía no subidas). */
export async function removeFotosDeBorrador(capturaId: string, ownerAuthId: string): Promise<void> {
  for (const f of await fotosDeCaptura(capturaId, ownerAuthId)) {
    if (f.estado === "LOCAL") await fotoStore.remove(f.foto_id);
  }
}
