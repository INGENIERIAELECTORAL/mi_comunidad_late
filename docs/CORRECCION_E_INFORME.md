# CORRECCIÓN E — Fotografía privada, sesión y privacidad

Base: `LA_DEFENSA_PERRONA_ENTREGA_E.zip`. Supabase intacto (RPC, bucket, políticas, worker `bc_verificar_fotos`). OCR intacto (8 SHA-256 iguales). A–D y el flujo privado de fotos conservados; todas sus pruebas siguen en verde. Sólo los cuatro puntos pedidos.

## 1 · Limpieza de contexto al cerrar sesión
`borrarContexto(userId)` (`ldp:contexto:<usuario>` en sessionStorage: destino territorial y nombre del vínculo) se llama en `LogoutButton` y en `Sesion.tsx` tanto en `SIGNED_OUT` como al detectar un cambio de cuenta sin `SIGNED_OUT`, junto con el espejo del borrador. IndexedDB (borradores, pendientes, inciertas, fotos con bytes) no se toca. Prueba CE-1: la cuenta A elige sección/vínculo y escribe un borrador; sale; la cuenta B en la misma pestaña ve «Falta elegir dónde va esta captura», sin «VÍNCULO MOCK UNO» ni «Sección 1194», formulario vacío y 0 borradores; A vuelve y recupera su borrador con su contexto (que vive en el propio borrador de IndexedDB, no en sessionStorage).

## 2 · Protección de fotografías ante cambios de sesión
`MotorFotos` lleva una **generación** (`invalidar()`, llamada desde `LogoutButton` y `Sesion.tsx` en `SIGNED_OUT` y en cambio de cuenta) y comprueba, **después de cada operación asíncrona** (solicitar, subir, confirmar) y entre pasos, `sigueVigente(foto, gen)`: misma generación y sesión actual = dueña de la foto. Si falla, la respuesta de red se descarta sin escribir: la foto se queda en el estado que ya tenía persistido, con su `foto_id`, bytes y ruta concedida, para que la cuenta dueña la retome (solicitud idempotente, resubida a la misma ruta con 409 = ya existe, confirmación recuperada). El barrido se detiene en cuanto detecta el cambio.

Pruebas unitarias (`fotos-motor`, +4): cambio a B con la solicitud en vuelo (la autorización que llega no se guarda; A vuelve y termina); `SIGNED_OUT` con la subida en vuelo (Storage responde OK y no se registra ni se confirma; A resube a la misma ruta → 409 → confirma); cambio a B con la confirmación en vuelo (no se aplica; B no toca fotos de A; A la recupera como `recuperada:true` sin inventar verificación); `invalidar()` con la misma cuenta. Playwright CE-2: subida con Storage retrasado 6 s, salida de A y entrada de B por navegación interna (el `fetch` sigue vivo): con B no hay confirmación ni foto visible; A vuelve y la foto, mismo identificador, queda confirmada.

## 3 · Fotografías reemplazadas
`lib/api/fotos.ts` separa los estados que devuelven las RPC: `captura_foto_solicitar` recuperada → `YA_CONFIRMADA_MISMA` (sólo `CONFIRMADA`), `REEMPLAZADA_MISMA`, `RECHAZADA_MISMA`; `captura_foto_confirmar` recuperada → `YA_CONFIRMADA` (sólo `CONFIRMADA`), `REEMPLAZADA`, `RECHAZADA`; cualquier otro estado recuperado es `RESPUESTA_INVALIDA`, nunca éxito. Nuevo estado local `REEMPLAZADA` (final, sin bytes): «Foto reemplazada en el servidor · ya no es la foto vigente». `comprobarFotoConAcuse` también lo aplica si el acuse de Promoción lo trae. Pruebas: `fotos-validar` (cuerpos CONFIRMADA/REEMPLAZADA/RECHAZADA/AUTORIZADA en ambas RPC), `fotos-motor` (+2: confirmar y solicitar recuperadas en los tres estados, sin subir nada), CE-3 en pantalla (REEMPLAZADA no muestra «confirmada» ni verificación; RECHAZADA recuperada muestra el motivo).

## 4 · Precisión sobre privacidad y consentimiento
- Pantalla de captura (`alcance-consentimiento`), `/privacidad`, `AVISO_PRIVACIDAD_BORRADOR.md`, `POLITICA_DATOS_LOCALES.md` y `ENTREGA_E_INFORME.md`: la marca de consentimiento **se registra en el teléfono junto con la foto; las RPC actuales no reciben un registro de consentimiento independiente**; en Supabase queda la fotografía y su captura, no una constancia separada. Se retiró la frase «esa marca viaja con la captura».
- Se declara que IndexedDB/sessionStorage/localStorage guardan datos e imágenes **sin cifrado adicional de la aplicación** (aislamiento del navegador y bloqueo del dispositivo); se mantienen la separación por cuenta y la limpieza.
- Nuevo `docs/DECISIONES_PENDIENTES_OPERACION.md`: decisiones jurídicas (responsable, fundamento, plazos, forma del consentimiento y si debe constar en el servidor, ARCO, encargados, textos) y de seguridad (cifrado en cliente, política de dispositivos, límites de pendientes, verificador de fotos en producción, claves/Data API, observabilidad, pruebas multiusuario reales, rollback) que deben resolverse antes de operar con personas reales, con lo que la app sí garantiza hoy. Prueba CE-4 verifica los textos.

## Pruebas
```
typecheck 0 · lint 0 · npm test 309/309 (+6) · build OK (20 rutas)
playwright: entrega-a 8/8 · entrega-b 12/12 · entrega-c 7/7 · entrega-d 7/7 · correccion-d 6/6 · entrega-e 7/7 · correccion-e 4/4
```
Capturas: 58 segunda cuenta sin contexto · 59 cambio de cuenta con subida en vuelo · 60 foto reemplazada · 61 alcance del consentimiento.

Ajustes sólo en pruebas: los mocks de E se movieron a `e2e/apoyo/fotos-mock.ts` (compartidos con la corrección) con guiones de retraso de Storage y de estado recuperado; E-4 afirma «un solo `foto_id`» en lugar de «una sola solicitud» (la solicitud es idempotente y puede repetirse si la respuesta se perdió al cambiar de pantalla).

### Simulado vs. real
Todo simulado (puertos en memoria, `fake-indexeddb`, interceptores de auth/RPC/Storage/OCR en el navegador). Ninguna escritura en el Supabase productivo ni en el bucket; sin credenciales reales. La integración real queda para la Entrega F con autorización expresa, y la operación con personas reales, condicionada a `DECISIONES_PENDIENTES_OPERACION.md`.
