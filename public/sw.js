/*
  Service Worker mínimo: shell y estáticos, nada más.

  PROHIBIDO cachear: fotografías, respuestas con PII, /api/ocr/ine y /api/capturas.
  El modo offline real vive en IndexedDB (la cola), no aquí.

  ------------------------------------------------------------------
  CACHÉ VERSIONADA POR DESPLIEGUE — requisito de rollback
  ------------------------------------------------------------------
  Antes el nombre de la caché era una constante fija. Como `activate` sólo borra
  las cachés cuyo nombre NO coincide, esa caché sobrevivía a todos los
  despliegues: el HTML del shell guardado por un teléfono se quedaba ahí y sólo
  se refrescaba si el capturista navegaba con cobertura.

  Eso rompe el rollback. Al revertir un despliegue malo, el teléfono sin red
  sigue sirviendo el HTML viejo, y ese HTML apunta a chunks `/_next/static/...`
  que ya no existen en el despliegue restaurado.

  Ahora el Service Worker toma su versión de su PROPIA URL (`/sw.js?v=<id>`).
  Cada despliegue registra una URL distinta, lo que fuerza a los navegadores a
  reinstalarlo, y `activate` borra toda caché `lgq-shell-*` que no sea la suya.
*/
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const PREFIJO = "lgq-shell-";
const CACHE = `${PREFIJO}${VERSION}`;
/*
  Rutas reales de esta aplicación (antes quedaban las del donador). Son
  cascarones client-side: el HTML no contiene datos de ninguna cuenta; todo lo
  personal se lee después, desde IndexedDB o del servidor, y nunca pasa por aquí.
*/
const SHELL = ["/login", "/inicio", "/captura/ocr", "/captura/manual-basica", "/captura/manual-completa", "/pendientes", "/promocion", "/defensa", "/privacidad"];
/*
  Revisión de privacidad (Entrega E). En esta caché NUNCA entran:
   · respuestas de otro origen (Supabase: auth, RPC, Storage) — se descartan por origen;
   · /api/* (OCR) — ni lectura ni escritura;
   · imágenes y video — la credencial jamás se cachea;
   · peticiones no GET.
  El JWT lo guarda supabase-js en localStorage, no en esta caché; los borradores
  y fotos viven en IndexedDB, que este worker no abre.
*/

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      for (const route of SHELL) {
        try {
          const response = await fetch(route, { cache: "reload", credentials: "omit" });
          if (response.ok) await cache.put(route, response);
        } catch {
          /* la instalación no debe fallar por una ruta */
        }
      }
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Se borra TODA caché de esta aplicación que no sea la del despliegue
      // actual. Es lo que hace que un rollback llegue de verdad al teléfono.
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith(PREFIJO) && key !== CACHE).map((key) => caches.delete(key))),
      ),
  );
  self.clients.claim();
});

/*
  Interruptor de emergencia.

  Si un despliegue publicara un Service Worker defectuoso, revertir el código no
  basta: el navegador seguiría ejecutando el worker ya instalado. Con este
  mensaje se le puede ordenar retirarse y limpiar lo suyo desde la propia
  aplicación. Procedimiento completo en GUIA_ROLLBACK.md.

  No toca IndexedDB: las capturas pendientes NO son suyas y no se tocan nunca.
*/
self.addEventListener("message", (event) => {
  if (event.data !== "LGQ_UNREGISTER") return;
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.startsWith(PREFIJO)).map((key) => caches.delete(key)));
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: "window" });
      for (const client of clients) client.navigate(client.url);
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Nunca tocar la API: ni leer de caché, ni escribir en ella.
  if (url.pathname.startsWith("/api/")) return;
  // Ni nada que parezca almacenamiento de objetos o autenticación, aunque algún día se sirviera desde este origen.
  if (url.pathname.startsWith("/storage/") || url.pathname.startsWith("/auth/") || url.pathname.startsWith("/rest/")) return;
  // Nunca guardar imágenes.
  if (request.destination === "image" || request.destination === "video") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && SHELL.includes(url.pathname)) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(url.pathname, copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(url.pathname)) ?? (await caches.match("/inicio")) ?? Response.error()),
    );
    return;
  }

  if (!url.pathname.startsWith("/_next/static/")) return;

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ??
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
