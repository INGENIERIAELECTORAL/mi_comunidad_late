"use client";

import { useEffect } from "react";

/**
 * Registro del Service Worker, atado al identificador del despliegue.
 *
 * La URL lleva `?v=<id>` por dos razones:
 *
 *  1. cambia en cada despliegue, así que el navegador vuelve a descargar y
 *     reinstalar el worker en lugar de quedarse con el que ya tenía;
 *  2. el propio worker lee ese valor para nombrar su caché, de modo que al
 *     activarse borra las de despliegues anteriores.
 *
 * Sin esto un rollback no llega al teléfono: el worker viejo sigue sirviendo el
 * shell viejo. Ver `public/sw.js` y `GUIA_ROLLBACK.md`.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (window.location.protocol !== "https:" && window.location.hostname !== "localhost") return;

    const version = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
    const timer = setTimeout(() => {
      void navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(version)}`).catch(() => undefined);
    }, 1_500);
    return () => clearTimeout(timer);
  }, []);

  return null;
}
