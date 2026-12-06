"use client";

import { useEffect } from "react";
import { syncQueue } from "@/lib/queue/browser";
import { syncFotos } from "@/lib/fotos/browser";

/**
 * Único responsable de empujar la cola. Reacciona a volver online, a recuperar
 * visibilidad, a una captura nueva y a un latido lento de respaldo. No promete
 * nada con la aplicación cerrada: necesita estar montado.
 *
 * Entrega E: tras cada barrido de capturas se barre la cola de fotografías
 * (una foto sólo avanza cuando su captura ya tiene acuse), y un acuse recién
 * llegado (`capture:stored`) la despierta de inmediato.
 */
const HEARTBEAT_MS = 30_000;

export function QueueAgent() {
  useEffect(() => {
    let cancelled = false;
    const push = () => {
      if (cancelled) return;
      void syncQueue().then(() => (cancelled ? undefined : syncFotos()));
    };
    push();
    const timer = setInterval(push, HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") push();
    };
    window.addEventListener("online", push);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("capture:queued", push);
    window.addEventListener("capture:stored", push);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("online", push);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("capture:queued", push);
      window.removeEventListener("capture:stored", push);
    };
  }, []);
  return null;
}
