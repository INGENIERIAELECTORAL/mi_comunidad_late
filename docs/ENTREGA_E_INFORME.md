# ENTREGA E — Fotografía privada de evidencia, consentimiento y protección local

Base: `LA_DEFENSA_PERRONA_ENTREGA_D_CORREGIDA.zip`. Supabase intacto (17 RPC, bucket, políticas, worker `bc_verificar_fotos`: nada se reinstala ni se invoca). OCR del donador intacto (8 SHA-256 iguales). A–D conservadas; todas sus pruebas siguen en verde.

## 1 · Fotografía privada de evidencia

Flujo real del backend, en el orden que exige el SQL instalado, con un motor propio (`lib/fotos/motor.ts`) separado de la cola de capturas:

| Paso | Dónde | Qué hace |
|---|---|---|
| Preparar y validar | `lib/fotos/validar.ts` | Bytes mágicos JPEG (no la extensión), 1..`foto_max_bytes` de `captura_inicio.limites` (fallback 3 145 728), MIME ∈ `foto_mime_permitidos`, dimensiones legibles, SHA-256 hex (WebCrypto) |
| Captura recibida y autorizada | `motor.pasoSolicitar` | Si el borrador local no es `GUARDADA`, la foto espera sin gastar red. `captura_foto_solicitar` exige además `captura_cubierta_por_permiso(CAPTURAR)`: su `NO_AUTORIZADO` deja la foto en «requiere atención» con los bytes conservados |
| Solicitar | `lib/api/fotos.ts` → `public.captura_foto_solicitar(p_captura_id, p_foto_id, p_tipo, p_mime, p_bytes, p_sha256, p_reemplazar=false)` | `ok:true` → **bucket y `object_path` del servidor** se guardan tal cual; `recuperada` con `CONFIRMADA/REEMPLAZADA` → confirmada; `FOTO_EN_CURSO`/`FOTO_YA_CONFIRMADA` → `DUPLICADA` (no se pide reemplazo automático) |
| Subir | `lib/fotos/storage-supabase.ts` | `supabase.storage.from(bucket).upload(object_path, blob, {upsert:false})` con la sesión del usuario (clave publicable + JWT). 409 = ya existe = subida. Tiempo límite 60 s por carrera → `SUBIDA_INCIERTA` |
| Confirmar | `public.captura_foto_confirmar(p_foto_id)` | `CONFIRMADA` + `verificacion_contenido:'PENDIENTE'`; `FOTO_PENDIENTE` (objeto ausente) → vuelve a `AUTORIZADA` y resube a la **misma ruta**; `FOTO_RECHAZADA(motivo)` → final |
| Verificación posterior | `lib/fotos/acuse-fotos.ts` | Sólo el acuse de Promoción (`captura_estado` → `fotos[].contenido`) puede decir `VERIFICADO`; el de Defensa (`estado_capturas.foto`) sólo PENDIENTE/CONFIRMADA/RECHAZADA/SIN_FOTO. La UI dice «verificada» únicamente con ese dato («Comprobar foto con el acuse») |

Estados locales (`lib/fotos/tipos.ts`): `LOCAL → AUTORIZADA → SUBIDA | SUBIDA_INCIERTA → CONFIRMADA`, más `RECHAZADA`, `DUPLICADA`, `REQUIERE_ATENCION`. Mismo `foto_id` en todos los reintentos; las dos RPC son idempotentes por `foto_id`. Ninguna ruta se compone en la aplicación; el bucket nunca se hace público; la app no lee objetos (la política de Storage no lo permite y no se intenta).

## 2 · OCR conservado; imagen temporal ≠ evidencia

`PantallaCaptura` mantiene cámara/galería, EXIF, compresión, Gemini en servidor, JSON estructurado, revisión humana, loaders y cerrojos `useRef`. La imagen preparada sigue viviendo sólo en memoria. Novedad: tras leer, aparece «Fotografía de evidencia (opcional)» con una casilla de consentimiento informado (`consentimiento-foto`). Sólo si está marcada al guardar, `adjuntarFotoEvidencia()` liga esa misma JPEG a la captura en IndexedDB (`fotos`). Sin casilla, leer no guarda nada (prueba E-3). La confirmación distingue «foto ligada» de «captura sin evidencia» y por qué. No se registran bytes ni rutas en logs.

Limitación: la evidencia sólo se ofrece en la modalidad OCR (la manual no toma foto); tipo fijo `INE_FRENTE`.

## 3 · Privacidad y consentimiento

- `/privacidad`: aviso **borrador sujeto a revisión jurídica** (`docs/AVISO_PRIVACIDAD_BORRADOR.md`). Describe con exactitud lo que la app hace (datos, OCR, Supabase, bucket privado, borradores locales) y marca «por definir» responsable, domicilio, contacto, plazos, transferencias, fundamento y medio ARCO. Declara que no está afiliada ni acreditada por el INE. No afirma que no se guardan datos personales.
- Reconocimiento por persona capturista, por usuario y teléfono (`lib/privacidad/reconocimiento.ts`, `ldp:aviso:<user>` con versión y fecha): hasta aceptarlo, Guardar queda deshabilitado (`ReconocimientoAviso`). Cambiar `VERSION_AVISO` obliga a releer.
- Consentimiento por captura con foto: marca `{informada:true, en}` **registrada localmente junto con la foto**. Las RPC actuales no reciben un registro de consentimiento independiente; en Supabase queda la fotografía y su captura, no una constancia separada (corregido en `CORRECCION_E_INFORME.md`).

## 4 · Protección de información local

Revisión completa en `docs/POLITICA_DATOS_LOCALES.md`. Cambios:
- **IndexedDB v2**: almacén `fotos` con `ownerAuthId`; toda lectura filtra por usuario; el motor sólo procesa fotos del usuario con sesión (prueba de cambio de usuario).
- **Acuses**: `retenerAcuse` evita retirar un acuse `GUARDADA` mientras su foto esté en curso; «Retirar lo que ya tiene acuse» respeta lo mismo.
- **Redundancias**: bytes borrados al confirmar/rechazar; registro final 24 h; foto `LOCAL` huérfana (borrador descartado) retirada; descartar borrador descarta sus fotos.
- **sessionStorage**: `espejoBorrarUsuario` al cerrar sesión y al detectar cambio de cuenta sin `SIGNED_OUT` (`Sesion.tsx`), sólo del usuario saliente.
- **Catálogo de vínculos y versión de Defensa**: ya en memoria por generación (C/D); ahora también se vacían al cambiar de cuenta.
- **Service Worker**: rutas reales (antes las del donador), exclusión explícita de `/api/*`, `/storage/*`, `/auth/*`, `/rest/*`, imágenes, no-GET y otros orígenes. Nunca JWT, imágenes ni PII en caché.
- **Cerrar sesión**: no borra borradores ni fotos; si hay elementos sin acuse lo dice y pide confirmar («Salir de todos modos» / «Quedarme»).
- **Tu cuenta → Datos de esta cuenta en este teléfono**: conteos y dos acciones separadas: retirar lo seguro vs. borrar todo con confirmación y cifra de lo que se perdería.

## 5 · Experiencia

Pendientes muestra, por captura: «Guardada en este teléfono» / «Recibida por el servidor» y, debajo, la foto con su estado literal: «Foto guardada en este teléfono» · «Foto autorizada · subiendo» · «Foto subida a Storage · sin confirmar» · «Subida sin confirmación» · «Foto confirmada por el servidor» (+ «Verificación de contenido pendiente» o «Verificada por el sistema interno» sólo con acuse; en Defensa «no se puede consultar») · «Foto rechazada» · «La captura ya tiene foto» · «Foto detenida · requiere atención» con «Reintentar foto». Doble toque: una captura admite una foto por tipo (`guardarFotoLocal` idempotente); el motor serializa; las RPC son idempotentes.

## 6 · Pruebas

```
typecheck 0 · lint 0 · npm test 303/303 (+26: fotos-validar 7, fotos-motor 12, fotos-local 7) · build OK (20 rutas)
playwright: entrega-a 8/8 · entrega-b 12/12 · entrega-c 7/7 · entrega-d 7/7 · correccion-d 6/6 · entrega-e 7/7
```

Cobertura pedida → prueba:
- imágenes inválidas: `fotos-validar` (PNG, texto, JPEG truncado) y E-3 (sin consentimiento no hay foto)
- tamaño excesivo: `fotos-validar` (límite del servidor y acordado); mock de `captura_foto_solicitar` rechaza `bytes`/`mime`
- permisos denegados: `fotos-motor` (NO_AUTORIZADO, CONTRATO_INVALIDO, Storage 403/413) y E-5
- timeout de subida: `fotos-motor` (INCIERTA → PENDIENTE → resubida misma ruta; INCIERTA → CONFIRMADA sin resubir); clasificación de `storage-js` en `fotos-validar`
- pérdida de conexión: `fotos-motor` (solicitar y confirmar con red caída, backoff, mismo `foto_id`) y E-4 (corte en la subida, 409)
- confirmación incierta: `fotos-motor` (red al confirmar → se vuelve a preguntar, nunca se resube)
- sesión cerrada: `fotos-motor` (sin sesión no se envía ni se borra; SIN_SESION → `auth:required`)
- cambio de usuario: `fotos-motor` (fotos de A intactas con sesión de B), `fotos-local` (espejo sólo del usuario saliente), E-6 (otra cuenta no ve nada; la original recupera y termina)
- limpieza segura: `fotos-local` (huérfanas, descartar borrador, retirar seguro vs. borrar todo, `retenerAcuse`), E-7

Capturas (`evidencia/`): 49 aviso antes de capturar · 50 aviso de privacidad · 51 consentimiento de foto · 52 foto confirmada (verificación pendiente) · 53 verificada por acuse · 54 subida incierta · 55 requiere atención · 56 salir con pendientes · 57 datos locales.

Ajuste en pruebas anteriores (sólo pruebas): B y D arrancan con el aviso ya reconocido (`e2e/apoyo/aviso.ts`), porque la puerta del aviso se prueba en E-1.

### Simulado vs. real
- **Simulado (todo lo anterior):** `puertoMock`/puertos en memoria en unitarias; en Playwright se interceptan `auth/v1`, `rest/v1/rpc/*`, **`storage/v1/object/*`** y `/api/ocr/ine` con cuerpos de la forma literal del SQL y de storage-js. Los JPEG son sintéticos (texto «NO ES UNA CREDENCIAL REAL»).
- **Real:** ninguna. No se escribió en el Supabase productivo ni en el bucket `bc-capturas-privadas`; no se usaron credenciales reales; el worker `bc_verificar_fotos` no se invocó. La verificación «de extremo a extremo» contra servicios reales corresponde a la Entrega F con autorización expresa.

## 7 · Limitaciones y pendientes
- `captura_foto_solicitar` también admite `INE_REVERSO`/`OTRA` y `p_reemplazar=true`; la UI sólo usa `INE_FRENTE` sin reemplazo. Reemplazar una foto rechazada requiere una decisión de producto.
- La verificación de contenido sólo es observable para Promoción; para Defensa la UI lo dice en vez de presumirla.
- El tiempo límite de subida (60 s) se resuelve por carrera porque storage-js no admite cancelar; la subida puede completarse en segundo plano y la confirmación lo detecta.
- El aviso de privacidad y los textos de consentimiento son borradores; los «por definir» deben fijarse antes del uso público.
