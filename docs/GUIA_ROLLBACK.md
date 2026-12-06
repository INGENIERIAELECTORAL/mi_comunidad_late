# Guía de rollback

1. **Vercel**: *Deployments → (deployment anterior) → Promote to Production* (o re-desplegar el commit anterior en Preview). Cada deployment tiene un `VERCEL_DEPLOYMENT_ID` distinto, así que el HTML nuevo registra `/sw.js?v=<id-anterior>` y el Service Worker reinstalado borra las cachés `lgq-shell-*` del despliegue malo (`public/sw.js`, fase `activate`).
2. **Teléfonos sin red** siguen con el shell cacheado hasta recuperar señal; al abrir con cobertura reciben el `sw.js` nuevo (se sirve con `no-store`). IndexedDB (borradores, pendientes, fotos) **no se toca** en ningún rollback.
3. **Emergencia (SW defectuoso)**: desde la consola de la app o un botón de soporte, `navigator.serviceWorker.controller.postMessage("LGQ_UNREGISTER")` borra las cachés propias, desregistra el worker y recarga las pestañas. Tampoco toca IndexedDB.
4. **Backend**: esta aplicación no despliega nada en Supabase; un rollback del frontend nunca exige cambios en el backend. Si una RPC cambiara de contrato, los validadores zod lo convierten en `RESPUESTA_INVALIDA` (nunca en éxito) y hay que ajustar el frontend.
