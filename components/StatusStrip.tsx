"use client";

import { useEffect, useState } from "react";
import { listOwnerDrafts, storageMode, type StorageMode } from "@/lib/storage/idb";

export type EstadoEnvio = {
  enLinea: boolean;
  /** Guardadas en el teléfono, esperando turno o reintento. */
  pendientes: number;
  /** Viajando ahora mismo. */
  enviando: number;
  /** Enviadas sin acuse: se consultará antes de reenviar. */
  inciertas: number;
  /** Ya intentadas al menos una vez. */
  reintentando: boolean;
  /** Rechazadas por el servidor: alguien debe corregir. */
  correccion: number;
  /** Con acuse del servidor en los últimos minutos. */
  recibidas: number;
  modo: StorageMode;
  /** Falso hasta leer IndexedDB por primera vez: evita mostrar "al día" antes de saber. */
  cargado: boolean;
};

const EVENTOS = ["capture:stored", "capture:pending", "capture:uncertain", "capture:correction", "capture:queued"] as const;

/** Estado de envío, leído de IndexedDB. Ninguna llamada de red. */
export function useEstadoEnvio(userId: string): EstadoEnvio {
  const [estado, setEstado] = useState<EstadoEnvio>({
    enLinea: true,
    pendientes: 0,
    enviando: 0,
    inciertas: 0,
    reintentando: false,
    correccion: 0,
    recibidas: 0,
    modo: "indexeddb",
    cargado: false,
  });

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const drafts = await listOwnerDrafts(userId);
        if (!active) return;
        setEstado((p) => ({
          ...p,
          pendientes: drafts.filter((d) => d.status === "PENDIENTE").length,
          enviando: drafts.filter((d) => d.status === "SINCRONIZANDO").length,
          inciertas: drafts.filter((d) => d.status === "INCIERTA").length,
          reintentando: drafts.some((d) => d.status === "PENDIENTE" && d.attempts > 0),
          correccion: drafts.filter((d) => d.status === "REQUIERE_CORRECCION").length,
          recibidas: drafts.filter((d) => d.status === "GUARDADA").length,
          modo: storageMode(),
          cargado: true,
        }));
      } catch {
        if (!active) return;
        setEstado((p) => ({ ...p, modo: "unavailable", cargado: true }));
      }
    };
    const onNetwork = () => setEstado((p) => ({ ...p, enLinea: typeof navigator === "undefined" || navigator.onLine !== false }));
    const onStorageUnavailable = () => setEstado((p) => ({ ...p, modo: "unavailable" }));
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    onNetwork();
    const timer = setInterval(() => void refresh(), 30_000);
    for (const e of EVENTOS) window.addEventListener(e, refresh);
    window.addEventListener("storage:unavailable", onStorageUnavailable);
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      for (const e of EVENTOS) window.removeEventListener(e, refresh);
      window.removeEventListener("storage:unavailable", onStorageUnavailable);
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);

  return estado;
}

/**
 * Una frase, sin términos técnicos. Tres cosas: si el trabajo está a salvo,
 * si está saliendo del teléfono y si hay que hacer algo. Nunca "Enviado" si
 * hay algo sin acuse, y nunca antes de haber leído el teléfono.
 */
export function fraseEstadoEnvio(e: EstadoEnvio): { texto: string; tono: "ok" | "espera" | "corte" } {
  if (!e.cargado) return { texto: "Revisando este teléfono…", tono: "espera" };
  const enCola = e.pendientes + e.enviando + e.inciertas;
  const n = (k: number, s: string, p: string) => `${k} ${k === 1 ? s : p}`;
  if (!e.enLinea) {
    return enCola > 0 ? { texto: `Sin señal · ${n(enCola, "pendiente", "pendientes")} en este teléfono`, tono: "corte" } : { texto: "Sin señal", tono: "corte" };
  }
  if (e.enviando > 0) return { texto: "Enviando…", tono: "espera" };
  if (e.inciertas > 0) return { texto: `${n(e.inciertas, "envío sin confirmar", "envíos sin confirmar")} · comprobando acuse`, tono: "espera" };
  if (e.reintentando) return { texto: "Reintentando automáticamente…", tono: "espera" };
  if (e.pendientes > 0) return { texto: `${n(e.pendientes, "pendiente", "pendientes")} por enviar`, tono: "espera" };
  if (e.recibidas > 0) return { texto: `Al día · ${n(e.recibidas, "recibida", "recibidas")} por el servidor`, tono: "ok" };
  return { texto: "Al día", tono: "ok" };
}

export function StatusStrip({ userId }: { userId: string }) {
  const estado = useEstadoEnvio(userId);
  const frase = fraseEstadoEnvio(estado);
  return (
    <div className="tira" role="status" aria-live="polite">
      <span className={`marca ${frase.tono}`}>{frase.texto}</span>
      {estado.correccion > 0 ? (
        <span className="marca corte">{estado.correccion === 1 ? "1 captura necesita corrección" : `${estado.correccion} capturas necesitan corrección`}</span>
      ) : null}
      {estado.modo === "unavailable" ? <span className="marca corte">Este teléfono no puede guardar: revisa el espacio antes de capturar</span> : null}
    </div>
  );
}
