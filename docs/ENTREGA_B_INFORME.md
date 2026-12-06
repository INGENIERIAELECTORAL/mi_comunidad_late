# ENTREGA B — OCR, preparación de imagen, IndexedDB, cola y acuses

Base: `LA_DEFENSA_PERRONA_ENTREGA_A_CORREGIDA.zip` (sin reinicio). Backend intacto: ninguna RPC, tabla, grant ni SQL tocado. Motor OCR del donador intacto: `lib/image/*`, `lib/ocr/gemini.ts`, `lib/schemas/ocr.ts`, `components/SelectorFoto.tsx` conservan el SHA-256 de `docs/SHA256_MODULOS_DONADOR_COPIADOS.txt`.

## Qué se recuperó del donador y qué se adaptó

| Pieza | Origen | Cambio |
|---|---|---|
| Cámara/galería (`<input type=file capture=environment>`), EXIF, reducción, JPEG ≤ 3 MB, presupuesto de memoria | `SelectorFoto.tsx`, `lib/image/*` | **Sin cambios** |
| Gemini (`interactions.create`, `store:false`, JSON estricto de 5 claves) | `lib/ocr/gemini.ts`, `lib/schemas/ocr.ts` | **Sin cambios** |
| Endpoint `POST /api/ocr/ine` (multipart endurecido, límite de tasa, timeout 25 s, sin guardar la foto) | `app/api/ocr/ine/route.ts` | + comprobación de **cuenta activa con CAPTURAR** vía `captura_inicio` con el JWT de la persona (`lib/auth/cuenta.ts`, caché 5 min). Gemini y su clave sólo en servidor |
| Verificación de JWT en servidor | `lib/auth/{claims,server}.ts` | Se quita la exigencia `app_metadata.rol = CAPTURISTA` (en este backend la autorización vive en `comun.cuenta`); se conservan `sub/exp/iss/aud` |
| Configuración de servidor | `lib/env.ts` | **Se elimina `SUPABASE_SECRET_KEY`**: ninguna ruta la necesita. Sólo clave publicable + `GEMINI_API_KEY` |
| Pantalla OCR: máquina `sin-foto → preparando → lista → leyendo → leida/fallo`, doble cerrojo (`disabled` + `leyendo.current`), limpieza sólo de desmontaje (`[]`), salidas visibles en cada fallo | `app/captura/ocr/page.tsx` | Trasladada a `components/PantallaCaptura.tsx`, compartida por OCR / manual completa / manual básica. Los campos del donador (CURP, vigencia, catálogos, domicilio actual) se sustituyen por los 7 de `persona` del contrato |
| Formulario: `captura_id` estable, autoguardado 800 ms, `pagehide`, foco al primer error | `useCaptureForm.ts` | + **`guardandoRef` síncrono**; payload por adaptador de módulo; límite de bytes del contrato |
| IndexedDB atómica, payload congelado, aislamiento por usuario | `lib/storage/idb.ts` | Base `defensa-perrona`; **`INCIERTA` también congela**; sin almacén de bootstrap |
| Motor de cola secuencial con backoff y borrado de PII sólo tras acuse | `lib/queue/engine.ts` | Transporte HTTP → puerto `envio` por RPC; **estado `INCIERTA`: consultar acuse antes de reenviar** |
| Acuse estricto | `lib/queue/ack.ts` (backend antiguo) | **No se usa.** Nuevos `ack-promocion.ts` (objeto de `promocion.ack`) y `ack-defensa.ts` (`recepcion` NUEVA/REPETIDA; `estado_capturas` arreglo) |
| `QueueAgent`, `StatusStrip`, `ConfirmacionCaptura`, `AtajosCaptura` | donador | Textos y eventos para los nuevos estados; `StatusStrip` no dice «al día» antes de leer IndexedDB |

Nuevo (no existía en el donador): `lib/captura/{persona,contexto,adaptadores}.ts`, `lib/queue/{envio,texto}.ts`, `components/FormularioPersona.tsx`, `app/promocion/capturar/page.tsx` (selector de contexto), `app/pendientes/page.tsx` (lista real con acuses), `lib/territorio/municipios-bc.ts`, `lib/permisos/ambito-promocion.ts`.

## Flujo real implementado (Promoción)

`/promocion` → **Capturar persona** → `/promocion/capturar`: municipio + distrito local (acotados por `permisos`) → `captura_catalogo_territorial` → sección → `captura_vinculos_snapshot` (alta con `captura_vinculo_guardar`) → `promocion_seccion_estado` (ocupación n/2 por posición, informativa) → posición de la plantilla de `captura_inicio` → contexto en sessionStorage (sin PII) → `/captura/ocr` | `manual-completa` | `manual-basica` → revisión humana → **Guardar**: valida `persona` → adaptador arma `promocion_recibir_captura(p_solicitud)` → IndexedDB confirma → confirmación «Guardada en este teléfono» → cola → acuse → Pendientes «Recibida por el servidor» con recepción/candidatura.

Defensa: adaptador `DEFENSA_RECEPCION_V1`, parser de acuse y puerto de envío listos y probados; la pantalla de contexto (versión, zona/casilla, titular/suplente) es la Entrega D.

## Mensajes: tres verdades distintas

| Situación | Dónde | Texto |
|---|---|---|
| IndexedDB confirmó | Confirmación | «Guardada en este teléfono» (nunca «recibida») |
| En cola / reintento | Tira y Pendientes | «N pendientes por enviar» · «Reintentando automáticamente…» |
| Enviada sin acuse | Tira y Pendientes | «Envío sin confirmar · comprobando acuse» — no se reenvía hasta consultar |
| Acuse verificado | Pendientes | «Recibida por el servidor · Recepción: recibida · Candidatura: provisional (…no es un puesto cubierto) · No es una acreditación oficial» |
| Rechazo del servidor | Pendientes | «Necesita corrección — Revisa la Clave de Elector…» + Corregir / Comprobar / Descartar |

## Idempotencia y recepción incierta

- `captura_id` nace con el borrador, se persiste antes que nada y no cambia por timeout, recarga, cambio de modalidad ni corrección.
- Red/timeout/respuesta inválida al escribir → `INCIERTA`. Siguiente barrido: `captura_estado` (Promoción) / `estado_capturas` (Defensa). Encontrada → GUARDADA. «No existe» → PENDIENTE y reenvío con el mismo id. Consulta fallida → sigue INCIERTA con backoff. Una `SINCRONIZANDO` heredada de una pestaña muerta se trata como INCIERTA.
- `CONFLICTO_IDEMPOTENCIA` / `CONTRATO_INVALIDO` → REQUIERE_CORRECCION, sin reintentos automáticos.
- Botón «Comprobar con el servidor» en Pendientes: sólo consulta; nunca reenvía por sí mismo.

## Evidencia

```
npm run typecheck    0 errores
npm run lint         0 problemas
npm test             212 pruebas, 212 pass   (nuevas: persona-adaptadores 9, acuses 6, queue-engine 11,
                                              envio-port 6, idb-durable 7 sobre fake-indexeddb, ocr-cuenta 3, claims 14)
npm run build        OK — 13 rutas + /api/ocr/ine
npx playwright test  15/15 (×2 pasadas = 30/30): e2e/entrega-a.spec.ts 8 + e2e/entrega-b.spec.ts 7
```

Capturas nuevas en `evidencia/`: 14 contexto-posición (2/2 marcada), 15 OCR sin foto, 16 foto lista (EXIF 6 → 1000×1600), 17 leída/revisión, 18 OCR 429 con salidas, 19 ILEGIBLE sin clave, 20 errores de formulario, 21 guardada local, 22 pendientes recibida, 23 pendientes incierta, 24 borrador tras recarga, 25 necesita corrección.

### Matriz de regresión del manual

| Caso | Cómo se comprobó | Resultado |
|---|---|---|
| OCR-01 cámara y galería | e2e: `input[type=file]` común (`SelectorFoto` sin cambios) | ✔ |
| OCR-02 EXIF girado | e2e: JPEG 1600×1000 con orientación 6 → preparada 1000×1600 (Chromium real) | ✔ |
| OCR-03 foto grande/memoria | unitarias del donador `image-memory`, `image-pipeline`, `image-bytes` (sin cambios) | ✔ |
| OCR-04 doble toque en Leer | e2e: 2 `click` → 1 petición `/api/ocr/ine` | ✔ |
| OCR-05 sustituir miniatura y leer | e2e: segunda foto → `Leer` funciona (sin bug `previewUrl`) | ✔ |
| OCR-06 429 / timeout / sin red | e2e: mensajes y «Intentar de nuevo» + manuales visibles | ✔ |
| OCR-07 JSON incompleto / clave extra | e2e: rechazo «lectura incompleta», sin rellenar | ✔ |
| OCR-08 null / ILEGIBLE | e2e: clave vacía, aviso «se leyó mal», sin guardar automático | ✔ |
| CAP-01 pegar teléfono con espacios | unitaria `persona` + `entrada.test` del donador | ✔ |
| CAP-02 doble Guardar antes del render | e2e: 2 `click` → 1 envío; unitaria `sync` ×20 → 1 envío | ✔ |
| CAP-03 salir antes de 800 ms | heredado (`pagehide` + limpieza) — sin prueba automatizada nueva | parcial |
| CAP-04 IndexedDB caído | unitario: `markDraftPending` lanza y no se envía; UI muestra aviso de almacenamiento | ✔ |
| CAP-05 red cae tras guardar | e2e: INCIERTA → comprobar → recibida; 1 solo envío; mismo UUID | ✔ |
| CAP-06 401 / token expirado | unitaria motor: refresco una vez; PENDIENTE y `auth:required` si falla | ✔ |
| CAP-07 cierre y reapertura | e2e: borrador sobrevive a `reload`; aislado por modalidad | ✔ |
| CAP-08 acuse Promoción vs Defensa | unitarias `acuses`, `envio-port`: parsers distintos, no se cruzan | ✔ |
| CAP-09 dos candidaturas | selector muestra n/2 y texto «no es un puesto cubierto»; regla la aplica el servidor | informativo |
| CAP-10 consentimiento / foto temporal | texto honesto en captura y login; aviso legal completo en E | pendiente E |

## Qué funciona con datos reales y qué sólo se simuló

**Con datos reales (en cuanto el propietario ponga la clave publicable y `GEMINI_API_KEY` en el servidor):** todo el flujo está cableado a las RPC instaladas con sus nombres y argumentos exactos; no hay rutas mock en el código de producción.

**Comprobado SÓLO por simulación en esta entrega:** respuestas de `captura_inicio`, `captura_catalogo_territorial`, `captura_vinculos_snapshot`, `captura_vinculo_guardar`, `promocion_seccion_estado`, `promocion_recibir_captura`, `captura_estado` (cuerpos con la forma del SQL, valores marcados MOCK) y el JSON de `/api/ocr/ine` (Gemini no se invocó: no hay clave ni credencial física en este entorno). **Ninguna petición llegó a `rmbmfpkenmgwubxteaow`.**

## Riesgos abiertos y bloqueos

1. Primera lectura real con Gemini: verificar disponibilidad del modelo `GEMINI_MODEL` y que `APP_ORIGINS` incluya el dominio desplegado (si no, el endpoint responde 403 por origen).
2. `defensa_api` en *Exposed schemas*: sigue sin poderse verificar desde aquí.
3. Si el primer `captura_inicio` real difiere del validador, la app lo dirá y se ajusta `lib/schemas/inicio.ts`; no se toca el backend.
4. La ocupación n/2 del selector es informativa; el servidor decide PROVISIONAL/EXCEDENTE.
5. `max_ids_estado` del servidor (semilla 50) acota las consultas de acuse de Promoción; el motor consulta de uno en uno.
6. Service Worker del donador: cachea el shell; revisar política de caché antes de la liberación (E/F).

## Siguiente cambio (Entrega C)

Avance por sección y resumen (`promocion_seccion_estado`, `promocion_avance_resumen` con el denominador explicado), edición/activación de vínculos (`captura_vinculo_estado`, versión optimista) y caché del catálogo de vínculos por `vinculos_version`.
