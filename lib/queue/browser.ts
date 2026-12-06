"use client";

import { QueueEngine } from "@/lib/queue/engine";
import { crearEnvio } from "@/lib/queue/envio";
import { draftStore, markDraftPending } from "@/lib/storage/idb";
import { capturaConFotoEnCurso } from "@/lib/storage/fotos-idb";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { puertoSupabase } from "@/lib/api/transporte";
import type { DraftMode, QueueEvent, RequestPayload, Session } from "@/lib/queue/types";
import type { ContextoCaptura } from "@/lib/captura/contexto";

export async function readSession(refresh: boolean): Promise<Session | null> {
  const supabase = getBrowserSupabase();
  const { data, error } = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
  if (error) return null;
  const session = data.session;
  if (!session?.access_token || !session.user?.id) return null;
  return { userId: session.user.id };
}

function dispatch(event: QueueEvent) {
  if (typeof window === "undefined") return;
  const { type, ...detail } = event;
  window.dispatchEvent(new CustomEvent(type, { detail }));
}

let engine: QueueEngine | undefined;

function getEngine(): QueueEngine {
  engine ??= new QueueEngine({
    store: draftStore,
    session: { current: () => readSession(false), refresh: () => readSession(true) },
    envio: crearEnvio(puertoSupabase),
    emit: dispatch,
    isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine !== false),
    // Un acuse con foto en curso se conserva: la foto lo necesita y la pantalla los muestra juntos.
    retenerAcuse: async (capturaId) => {
      const s = await readSession(false);
      return s ? capturaConFotoEnCurso(capturaId, s.userId) : true;
    },
  });
  return engine;
}

export function syncQueue(): Promise<void> {
  return getEngine().sync();
}

/**
 * Orden obligatorio: persistir el borrador ANTES de tocar la red. Si
 * IndexedDB falla, `markDraftPending` lanza y no se envía nada. Encolar NO
 * depende de la sesión: sin señal y con token vencido el trabajo se protege
 * igual; enviar sí exige JWT y eso lo comprueba el motor.
 */
export async function queueCapture(payload: RequestPayload, formData: unknown, ownerAuthId: string, mode: DraftMode, contexto: ContextoCaptura): Promise<void> {
  if (!ownerAuthId) throw new Error("NO_OWNER");
  await markDraftPending({
    captura_id: payload.solicitud.captura_id,
    ownerAuthId,
    modulo: payload.modulo,
    mode,
    formData,
    contexto,
    requestPayload: payload,
  });
  void syncQueue();
}

/**
 * Comprobación manual del acuse de UNA captura (botón «Comprobar con el
 * servidor»). SÓLO consulta. No reenvía ni arranca la cola: si el servidor no
 * la tiene, la deja lista (PENDIENTE) para que la envíe el ciclo automático o
 * el botón «Enviar pendientes ahora», que son acciones distintas y así se
 * muestran. Fuera de la ventana de acuses de Defensa el resultado es
 * «indeterminado» y no se reenvía.
 */
export type ResultadoComprobacion = "recibida" | "no-recibida" | "indeterminada" | "fallo" | "sin-payload";

export async function comprobarAcuse(capturaId: string, ownerAuthId: string): Promise<ResultadoComprobacion> {
  const draft = await draftStore.get(capturaId);
  if (!draft || draft.ownerAuthId !== ownerAuthId) return "fallo";
  if (draft.status === "GUARDADA") return "recibida";
  if (!draft.requestPayload) return "sin-payload";
  const r = await crearEnvio(puertoSupabase).consultar(draft.requestPayload, { primerEnvioEn: draft.primerEnvioEn ?? draft.createdAt });
  if (r.kind === "ENCONTRADA") {
    const ahora = new Date().toISOString();
    await draftStore.put({ ...draft, status: "GUARDADA", formData: null, requestPayload: undefined, storedAt: ahora, updatedAt: ahora, acuse: r.acuse, lastErrorCode: undefined, nextAttemptAt: 0 });
    dispatch({ type: "capture:stored", capturaId });
    return "recibida";
  }
  if (r.kind === "INDETERMINADA") {
    await draftStore.put({ ...draft, status: "INCIERTA", nextAttemptAt: Number.MAX_SAFE_INTEGER, lastErrorCode: `ACUSE_INDETERMINADO:${r.motivo}`, updatedAt: new Date().toISOString() });
    dispatch({ type: "capture:uncertain", capturaId, errorCode: "ACUSE_INDETERMINADO" });
    return "indeterminada";
  }
  if (r.kind === "NO_EXISTE") {
    if (draft.status === "INCIERTA") {
      // Queda lista para el ciclo automático; esta acción NO envía.
      await draftStore.put({ ...draft, status: "PENDIENTE", nextAttemptAt: 0, lastErrorCode: "NO_RECIBIDA", updatedAt: new Date().toISOString() });
      dispatch({ type: "capture:pending", capturaId, errorCode: "NO_RECIBIDA" });
    }
    return "no-recibida";
  }
  return "fallo";
}
