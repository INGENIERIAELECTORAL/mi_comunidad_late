# ENTREGA F — Informe de integración (preparación final, Supabase real, Gemini, GitHub, Vercel)

Base: `LA_DEFENSA_PERRONA_ENTREGA_E_CORREGIDA.zip`. Módulos y correcciones A–E íntegros; OCR y adaptadores sin reconstruir (8 SHA-256 del donador iguales). Supabase sin tocar.

**Resumen ejecutivo.** El desarrollo técnico queda terminado y verificado con el entorno simulado (311 unitarias, 51 pruebas Playwright, build limpio, sin secretos). La integración **real** (Supabase, Gemini, GitHub, Vercel) está **preparada y bloqueada por accesos que este entorno no tiene**: no hay clave publicable del proyecto, ni cuenta de pruebas, ni `GEMINI_API_KEY`, ni cuenta de GitHub vinculada, ni acceso a Vercel; además, la red de este entorno no alcanza `*.supabase.co`, Vercel ni Google. Todo lo necesario para ejecutar esas comprobaciones en cuanto existan los accesos está en el repositorio y se detalla abajo, con los comandos exactos.

## F1 · Preparación final

| Qué | Resultado |
|---|---|
| Compilación, tipos, lint, dependencias | `npm run verify` OK: check runtime (Node 22), check secretos (sin hallazgos), typecheck 0, lint 0, 311/311 unitarias, build 20 rutas |
| Rutas | `/`, `/login`, `/inicio`, `/cuenta`, `/privacidad`, `/promocion{,/capturar,/seccion,/avance}`, `/defensa{,/zonas,/zona,/capturar}`, `/vinculos`, `/pendientes`, `/captura/{ocr,manual-completa,manual-basica}`, `/api/ocr/ine` |
| Funcionamiento conjunto | Playwright: A 8 · B 12 · C 7 · D 7 · corr-D 6 · E 7 · corr-E 4 = **51/51** (Supabase/Storage/OCR simulados en el navegador) |
| Motor de fotografías | Identidad y generación de sesión comprobadas **inmediatamente antes** de cada petición (solicitar, subir, confirmar) además de al despertar de cada `await`; `retry`/`atencion`/fallo interno no escriben si la sesión ya no es la dueña. +2 unitarias (`F1-identidad`) |
| `.env.example` | Sin `SUPABASE_SECRET_KEY` (ningún componente la usa; `lib/env.ts` nunca la leyó) ni variables huérfanas; sección explícita de lo que **no existe** en la app y de las variables sólo-pruebas (`INTEGRACION_*`) |
| Claves privadas | Ninguna en el frontend ni en el repositorio: `scripts/check-secrets.mjs` (patrones `sb_secret_`, `AIza…`, JWT, claves PEM, `NEXT_PUBLIC_*SECRET*`) pasa; `.gitignore` cubre `.env*`, `evidencia/real/`, `docs/integracion/*_20*.md`, `.vercel` |
| PWA | `manifest.webmanifest` con iconos 192/512 (+maskable), `standalone`, `start_url /inicio`; SW versionado por `VERCEL_DEPLOYMENT_ID` |

## F2 · Integración con Supabase (proyecto `PROMOCION DEL VOTO`)

**Estado: BLOQUEADO en este entorno — preparado para ejecutarse.**

Bloqueos concretos:
1. No existe la clave publicable real (`.env.example` sólo trae el marcador) ni una cuenta de pruebas autorizada (`INTEGRACION_USUARIO/CONTRASENA`).
2. La red de este entorno no alcanza `rmbmfpkenmgwubxteaow.supabase.co` (proxy: `CONNECT tunnel failed, 403`).

Lo preparado (`scripts/integracion/`, mismos validadores zod que la app):
- `npm run integracion:lectura` — **sólo lectura**: Auth (password, clave publicable) → `captura_inicio` → `captura_vinculos_snapshot` → `captura_estado` (id inexistente) → `captura_catalogo_territorial` → `promocion_seccion_estado` → `promocion_avance_resumen` → `defensa_api.get_catalogo_version` → `get_zonas` → `get_zona_detalle` → `estado_capturas` (id inexistente). Cada respuesta pasa por el validador de la app; un desajuste con el contrato instalado aparece como `FALLO:RESPUESTA_INVALIDA` y es exactamente lo que habría que corregir en el frontend. Informe en `docs/integracion/lectura_<fecha>.md` (códigos, conteos, ms; sin datos personales).
- `npm run build && npm run e2e:real` — pantallas reales de sólo lectura (`e2e-real/lectura.spec.ts`): inicio sin etiqueta MOCK, cuenta, vínculos, avance/secciones, versión/zonas de Defensa, pendientes y cierre de sesión; capturas en `evidencia/real/` (ignorado por git).
- Se ejecutó `npm run integracion:lectura` sin credenciales: se detiene con código 2 y la lista de variables que faltan (comprobado).

Escrituras en producción: **no se realizó ninguna** (requieren autorización expresa). `npm run integracion:escritura` se niega a correr sin `INTEGRACION_PERMITIR_ESCRITURA=1` **y** `--confirmo-autorizacion-expresa`; cuando se autorice, crea un vínculo «PRUEBA SINTETICA …» (y lo desactiva), una captura de Promoción con persona «PRUEBA SINTETICA NO ES PERSONA REAL», comprueba la idempotencia (mismo `captura_id` → `recuperada:true`) y el acuse por consulta.

## F3 · OCR con Gemini real

**Estado: BLOQUEADO (sin `GEMINI_API_KEY`; sin red a Google desde aquí) — preparado.**

- La clave vive sólo en `lib/env.ts` (servidor); la ruta `/api/ocr/ine` exige JWT del usuario, cuenta activa con CAPTURAR (`captura_inicio` con el token del usuario), origen en `APP_ORIGINS`, imagen validada por bytes mágicos, límite por minuto.
- `OCR_BASE_URL=<servidor> npm run integracion:ocr` (contra `npm run dev` o la URL del Preview de Vercel) comprueba: 401 sin JWT; 200 con JWT y cuerpo que pasa `ocrResultSchema` (confirma que el modelo `GEMINI_MODEL` existe y responde); 400/415 con archivo no imagen; reintento sin recomprimir (200/429); tiempos en el informe. Usa un JPEG **sintético**; nunca una credencial real.
- Tiempos de espera (30 s), errores, animaciones, doble clic y salida a captura manual ya están cubiertos por `e2e/entrega-b.spec.ts` con la ruta interceptada; con Gemini real sólo cambia el contenido de la respuesta, no el contrato.

## F4 · Fotografías privadas (Storage real)

**Estado: BLOQUEADO (requiere autorización expresa + accesos) — preparado.**

`npm run integracion:escritura` (bajo las dos señales de autorización) recorre el flujo real completo con una foto sintética: validar → `captura_foto_solicitar` → subida con la sesión al bucket/ruta **del servidor** (sin upsert) → **resubida idéntica que debe rechazarse con 409** → `captura_foto_confirmar` → segunda confirmación (`recuperada`) → `captura_estado` con `fotos[]`. `npm run integracion:lectura-foto -- <captura_id>` consulta más tarde si el worker `bc_verificar_fotos` marcó `VERIFICADO`; el worker no se invoca ni se usan secretos de Vault. Cambios de sesión, archivos inválidos, pérdida de conexión, reintentos con el mismo identificador y recuperación están probados con mocks (`fotos-motor` 20, `fotos-validar` 7, `fotos-local` 7, E/corr-E 11 Playwright); con Storage real se verifican además los códigos reales (409/403/413) que el puerto clasifica.

## F5 · GitHub

**Estado: repositorio local listo; remoto BLOQUEADO.**

- `git init` + commit inicial con 266 archivos (código, README, `.env.example` sin secretos, `.gitignore`, pruebas, docs, evidencias sintéticas, scripts, CI). `npm run check:secrets` pasa sobre lo versionado.
- Bloqueo: la sesión no tiene cuenta de GitHub vinculada (`gh api user` → «No linked GitHub account»; el token disponible no es válido para crear repositorios). Para conectarlo sin rehacer nada: `docs/GUIA_GITHUB.md` (dos comandos: `git remote add origin …` y `git push -u origin main`, o `gh repo create … --source=. --push`). El ZIP incluye la carpeta `.git` con el historial.
- CI listo: `.github/workflows/ci.yml` ejecuta `npm run verify` y Playwright con el entorno simulado (sin credenciales reales).

## F6 · Vercel

**Estado: BLOQUEADO (sin acceso a Vercel desde esta sesión; `api.vercel.com` inalcanzable) — preparado.**

- `vercel.json` (framework Next.js, `npm ci`/`npm run build`), `next.config.ts` ya listo para Vercel: CSP con host exacto de Supabase (aborta el build de Production si falta la URL), cabeceras de seguridad, HSTS sin preload, `no-store` en `/api/*`, `sw.js` sin caché, `NEXT_PUBLIC_BUILD_ID` desde `VERCEL_DEPLOYMENT_ID`.
- `docs/GUIA_DESPLIEGUE_VERCEL.md`: tabla de variables separando públicas (`NEXT_PUBLIC_*`) de secretos de servidor (`GEMINI_API_KEY`, `APP_ORIGINS`…), lista de variables que **no** deben existir, dominios/Data API en Supabase (`defensa_api` expuesto), Preview con *Deployment Protection* (acceso restringido), SW/PWA y rollback.
- No se habilita operación pública con datos reales: sólo Previews protegidos, hasta resolver `DECISIONES_PENDIENTES_OPERACION.md`.

## F7 · Validación de aceptación

```
typecheck 0 · lint 0 · check:secrets PASS · npm test 311/311 · build OK (20 rutas)
playwright (simulado): entrega-a 8 · entrega-b 12 · entrega-c 7 · entrega-d 7 · correccion-d 6 · entrega-e 7 · correccion-e 4 → 51/51
playwright (real, e2e-real): 5 pruebas preparadas → OMITIDAS (sin credenciales en este entorno)
integración real (scripts): lectura / ocr / escritura / lectura-foto → preparados; lectura ejecutada y detenida por falta de credenciales (exit 2)
```

| Verificación pedida | Con mocks | Con servicios reales |
|---|---|---|
| Funcionamiento móvil | viewport 390×844, dispositivo 2×, es-MX en toda la suite | pendiente: abrir el Preview en teléfono (lista abajo) |
| Persistencia de borradores | B, corr-B, E (IndexedDB real vía fake-indexeddb + navegador) | `e2e:real` REAL-5 y lista móvil |
| Estados de sincronización | PENDIENTE/SINCRONIZANDO/INCIERTA/GUARDADA/REQUIERE_CORRECCION y 9 estados de foto (B, D, E) | `integracion:escritura` (acuse, idempotencia, foto) |
| Aislamiento entre cuentas | corr-D, E-6, corr-E (CE-1, CE-2), unitarias de generación | REAL con dos cuentas de pruebas (B7 de decisiones pendientes) |
| Errores recuperables | red, timeout, 42501, DF002, 409/403/413, FOTO_PENDIENTE, confirmación incierta | códigos reales de PostgREST/Storage en los informes de `docs/integracion/` |

Lista de comprobación móvil (al tener Preview): instalar la PWA; login; captura OCR con JPEG sintético; perder señal (modo avión) al guardar → «Guardada en este teléfono» → recuperar señal → «Recibida» y foto «Confirmada» (verificación pendiente); cerrar sesión con pendientes → aviso; entrar con otra cuenta → nada visible; volver → recuperación; «Tu cuenta → Datos de esta cuenta».

## Ajustes finales (revisión de F)

| # | Ajuste | Dónde |
|---|---|---|
| 1 | Datos sintéticos válidos: nombre de vínculo y de persona sólo con letras (`comun.normalizar_nombre` rechaza dígitos); identificación única por UUID y clave `PRUEBA<8 hex>`; validación local previa con `validarVinculo`/`validarPersona`/`validarFotoEvidencia`. Prueba `tests/integracion-sinteticos.test.ts` | `scripts/integracion/escritura.ts` |
| 2 | Aserciones reales: alta `cambio=ALTA` + snapshot con versión; reenvío → `recuperada:true` mismo `captura_id` y mismo estado; `captura_estado` encuentra la captura; bucket acordado; **resubida → HTTP 409 exacto** (cualquier otro error = FALLO); confirmación `CONFIRMADA` con bytes iguales y `PENDIENTE`; segunda confirmación `YA_CONFIRMADA`; `fotos[]` con la foto `CONFIRMADA`. Dependencias: un paso imprescindible fallido omite los dependientes (`OMITIDO` con motivo); el informe se escribe siempre; el vínculo se desactiva en `finally` y, si no se logra, se avisa | ídem |
| 3 | Defensa real: `get_catalogo_segmento` en lectura con coherencia segmento ↔ zonas; escritura controlada `defensa_api.recibir_captura` RC titular en la primera casilla del ámbito con **CAPTURAR en su sección y cupo libre** (`ocupados < espacios`; no se fuerza excedente), reenvío → `REPETIDA`, `estado_capturas` con `estado_asignacion` y `foto=SIN_FOTO`. Bandera `--sin-defensa` | `lectura.ts`, `escritura.ts` |
| 3b | Contrato corregido en el frontend: `RecepcionDefensa.version_obsoleta` es **booleano** (`v_version IS DISTINCT FROM v_activa`), no número | `lib/api/tipos.ts` |
| 4 | Guía breve para terminar GitHub + Vercel y correr primero lectura/autenticación | `docs/GUIA_CONEXION_FINAL.md` |
| 5 | Veredicto estricto (`scripts/integracion/veredicto.ts`): exit 0 sólo si no hay FALLO y ningún bloque obligatorio (2 Promoción, 3 foto, 4 Defensa) quedó OMITIDO sin su bandera (`--sin-foto`, `--sin-defensa`; Promoción no tiene); una aserción esencial fallida (idempotencia, ruta del bucket, 409 exacto, CONFIRMADA, acuse Defensa) lanza `PasoEsencialFallido` y omite los dependientes del bloque. Pruebas `F-veredicto` (4) en `tests/integracion-sinteticos.test.ts` | `escritura.ts`, `veredicto.ts` |

Estado tras los ajustes: GitHub sigue sin cuenta vinculada en esta sesión y Vercel inalcanzable; **ninguna prueba real se ha ejecutado**; los scripts se detienen correctamente sin credenciales (exit 2) y sin autorización (exit 3).

## Bloqueos que requieren acción fuera de esta sesión

| # | Bloqueo | Quién | Qué desbloquea |
|---|---|---|---|
| 1 | Clave publicable real + cuenta de pruebas autorizada (`.env.local`) | propietario del proyecto Supabase | `integracion:lectura`, `e2e:real`, build de Preview |
| 2 | Autorización expresa para escrituras sintéticas en producción | responsable | `integracion:escritura` (vínculo, captura, foto sintéticos) |
| 3 | `GEMINI_API_KEY` (servidor) y confirmación del modelo | responsable técnico | `integracion:ocr`, OCR en Preview |
| 4 | Cuenta de GitHub vinculada a la sesión o push manual | propietario | remoto + CI |
| 5 | Acceso a Vercel (equipo, import del repo, variables, Deployment Protection) | propietario | Preview privado |
| 6 | Red: este entorno no alcanza Supabase/Vercel/Google | — | ejecutar los scripts desde el equipo del propietario o desde CI/Vercel |

## Restricción
`DECISIONES_PENDIENTES_OPERACION.md` sigue abierto: no se afirma cumplimiento jurídico ni se autoriza el uso con personas reales. Esta entrega deja una versión técnica completa, con todas las comprobaciones reales listas para correr en cuanto existan los accesos.
