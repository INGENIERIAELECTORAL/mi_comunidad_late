# ENTREGA A — Shell, Auth, sesión JWT, `captura_inicio`, permisos y menús

**Proyecto:** `la-defensa-perrona/` (Next.js 16.3.2 · React 19 · supabase-js 2.112.4 · zod 4; mismas versiones que el donador).
**Backend:** `PROMOCION DEL VOTO` · `rmbmfpkenmgwubxteaow` · **congelado**. Esta entrega no ejecutó SQL, instaladores ni escrituras. Ninguna prueba llegó al proyecto real: Supabase se simula en el navegador con cuerpos etiquetados `MOCK`.

## 1. Inventario corto del frontend

| Ruta | Qué hace | RPC |
|---|---|---|
| `/login` | Usuario/Contraseña/Entrar (adaptador `usuario → correo técnico` del donador), doble cerrojo (`disabled` + `entrandoRef`), botón bloqueado hasta navegar tras éxito | Supabase Auth (`signInWithPassword`) |
| `/inicio` | Menú principal derivado de `captura_inicio.permisos`; cuenta sin permisos → aviso, no botones muertos | `public.captura_inicio()` |
| `/cuenta` | Permisos por módulo/ámbito, versiones territoriales, plantilla, límites del servidor, botón «Actualizar permisos» | (reutiliza `captura_inicio`) |
| `/promocion` | Ámbito autorizado + plantilla de posiciones **leída del servidor** (`promocion.posiciones`), agrupada sin conocer el 37 | (reutiliza `captura_inicio`) |
| `/defensa` | Ámbito autorizado + reglas de lectura (RG/RC, titular/suplente, 2 candidaturas ≠ 2 puestos, recepción ≠ acreditación INE) | — (Entrega D) |
| `/vinculos`, `/pendientes` | Bloqueadas por entrega (C y B) con la RPC que las conectará | — |

Archivos principales:

```
app/{layout,page,error,global-error,not-found}.tsx · app/globals.css (identidad morada)
app/{login,inicio,cuenta,promocion,defensa,vinculos,pendientes}/page.tsx
components/{Sesion,LogoutButton,BarraSuperior,Cargando,AvisoError}.tsx
lib/api/{tipos,errores,transporte,llamar,public,defensa}.ts     ← contrato de las 17 RPC
lib/api/mocks/inicio.mock.ts                                     ← MOCK etiquetado
lib/schemas/inicio.ts                                            ← validador zod de captura_inicio
lib/permisos/permisos.ts                                         ← menús y ámbitos desde permisos
lib/sesion/inicio-store.ts                                       ← una llamada por sesión/pestaña
lib/supabase/{browser,config}.ts
tests/{inicio-schema,permisos,api-errores,api-llamar}.test.ts    ← nuevos
e2e/entrega-a.spec.ts + e2e/apoyo/supabase-mock.ts               ← pantallas con red simulada
```

Copiados del donador **sin cambios** (SHA-256 en `docs/SHA256_MODULOS_DONADOR_COPIADOS.txt`): `lib/image/*`, `lib/ocr/gemini.ts`, `lib/schemas/ocr.ts`, `lib/net/http.ts`, `lib/ui/{entrada,form-errors}.ts`, `lib/auth/username.ts`, `lib/logging/safe-log.ts`, `lib/domain/*`, `lib/security/*`, `lib/queue/backoff.ts`, `lib/env.ts`, `lib/supabase/browser.ts`, `components/{Campo,FieldError,SelectorFoto,ServiceWorkerRegister}.tsx`, `public/sw.js`, `next.config.ts` (CSP/headers), `scripts/check-*.mjs`, y 10 archivos de pruebas del donador que siguen pasando aquí.

## 2. Mapa de las 17 RPC y argumentos que usa la app

Nombres y parámetros transcritos de la firma instalada (`RESULTADO_17_IMPLEMENTACIONES_INSTALADAS.csv`). Una función TypeScript por RPC; no existe otro camino al backend.

| RPC (esquema) | Llamada en `lib/api` | Argumentos | Respuesta que se exige |
|---|---|---|---|
| `captura_inicio()` | `public.inicio` | `{}` | `ok:true` + validador zod completo |
| `captura_catalogo_territorial` | `public.catalogoTerritorial` | `p_modulo, p_version_id, p_municipio_clave, p_distrito_local` | `version_id, secciones[], columnas` |
| `captura_vinculos_snapshot` | `public.vinculosSnapshot` | `p_version_local` | `version, sin_cambios` |
| `captura_vinculo_guardar` | `public.vinculoGuardar` | `p_vinculo_id, p_nombre_completo, p_telefono, p_version_esperada` | `cambio, vinculo_id, version` |
| `captura_vinculo_estado` | `public.vinculoEstado` | `p_vinculo_id, p_activo, p_version_esperada` | `cambio, vinculo_id, version` |
| `captura_estado` | `public.estadoCapturasPromocion` | `p_captura_ids` | objeto con `capturas[]` |
| `promocion_seccion_estado` | `public.seccionEstadoPromocion` | `p_seccion_version_id` | `seccion, plantilla_version, resumen` |
| `promocion_avance_resumen` | `public.avanceResumenPromocion` | `p_desglose` (TOTAL/MUNICIPIO/DISTRITO_LOCAL) | `fuente, grupos` |
| `promocion_recibir_captura` | `public.recibirCapturaPromocion` | `p_solicitud` (JSON del contrato) | objeto `ok:true` |
| `captura_foto_solicitar` | `public.fotoSolicitar` | `p_captura_id, p_foto_id, p_tipo, p_mime, p_bytes, p_sha256, p_reemplazar` | `bucket, object_path, foto_id` |
| `captura_foto_confirmar` | `public.fotoConfirmar` | `p_foto_id` | `foto_id, estado` |
| `get_catalogo_version()` | `defensa.catalogoVersion` | `{}` | `org_version_id, codigo, reglas` |
| `get_catalogo_segmento` | `defensa.catalogoSegmento` | `p_cuenta_id, p_distrito_local, p_municipio_ine` | `zonas[]` |
| `get_zonas` | `defensa.zonas` | `p_cuenta_id, p_distrito_local, p_municipio_ine, p_despues_de, p_limite` (acotado 1..200) | `zonas[], siguiente` |
| `get_zona_detalle` | `defensa.zonaDetalle` | `p_cuenta_id, p_zona_uid` (bigint) | `zona, ambito_completo, secciones[]` |
| `estado_capturas` | `defensa.estadoCapturasDefensa` | `p_captura_ids` (recorta a 100; lista vacía no llama) | **arreglo** de objetos con `captura_id` |
| `recibir_captura` | `defensa.recibirCapturaDefensa` | `p_captura` (DEFENSA_RECEPCION_V1) | `recepcion, captura_id` |

Errores: `comun.error` (`ok:false`) y SQLSTATE `42501/DF001/DF002/DF003/DF009` se traducen a un único `ErrorApi` con código del contrato, mensaje humano (sin SQLSTATE ni nombres de función) y acción sugerida (`reintentar` · `corregir` · `sesion` · `consultar` · `ninguna`). También se distinguen `PGRST106` (esquema no expuesto), `PGRST202` (RPC inexistente), `PGRST301-303` (JWT), red y timeout. Un HTTP 200 con cuerpo inesperado es `RESPUESTA_INVALIDA`, nunca éxito.

Sesión: supabase-js con clave publicable, `persistSession + autoRefreshToken`, PKCE; la app nunca lee ni escribe el JWT a mano. `captura_inicio` se pide una vez por sesión y pestaña y **no** se guarda en IndexedDB: un permiso revocado no sobrevive en el teléfono (una recarga completa vuelve a pedirlo; probado en e2e).

## 3. Evidencia de build y pruebas (reproducible)

```
npm ci
npm run check:runtime   # Node 22.22 dentro de engines
npm run check:secrets   # sin sb_secret_/JWT/claves en el repo
npm run typecheck       # tsc --noEmit: 0 errores
npm run lint            # eslint: 0 problemas
npm test                # node --test: 140 pruebas, 140 pass, 0 fail
npm run build           # next build: 9 rutas estáticas, OK
npx playwright test     # 8/8 pantallas con Supabase SIMULADO; capturas en evidencia/*.png
```

Capturas: `01-login`, `02-login-usuario-invalido`, `03-login-credenciales`, `04-login-sin-red`, `05-inicio-ambos-modulos`, `06-promocion-plantilla`, `07-defensa`, `08-cuenta-permisos`, `09-inicio-solo-consulta`, `10-defensa-sin-acceso`, `11-inicio-no-autorizado` (reintento recupera), `12/13` respuestas inválidas.

Hallazgo corregido durante las pruebas: tras un login correcto, entre el acuse de Auth y la navegación el botón volvía a habilitarse y un segundo toque disparaba un segundo `signInWithPassword`. Ahora el bloqueo se mantiene hasta que la pantalla se desmonta (e2e: tres `submit` seguidos → 1 petición).

## 4. Bloqueos exactos que requieren cotejo del propietario (no se fingen)

1. **Clave publicable** `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` del proyecto: no está en el expediente (correcto). Sin ella la app lo dice en pantalla («no está configurada»); no se inventó.
2. **`defensa_api` en "Exposed schemas"** de la Data API (Settings → API). No es deducible del snapshot SQL. Si falta, las 6 RPC responden `PGRST106`; la app lo muestra como error de configuración, no como fallo de la persona.
3. **Usuario Auth ligado a `comun.cuenta.titular_user_id` y `estado='ACTIVA'`**: `captura_inicio` devuelve `NO_AUTORIZADO` si no. La pantalla lo explica y permite reintentar tras la activación. Confirmar con el usuario de prueba existente (1 cuenta activa, 4 permisos según snapshot) **en lectura**: abrir `/inicio` y comparar el menú con esos 4 permisos. `captura_inicio` es `STABLE`, no escribe.
4. **Dominio de usuario** `NEXT_PUBLIC_AUTH_USERNAME_DOMAIN`: decisión administrativa (el correo técnico con el que se dieron de alta los usuarios en Auth). Mientras no esté, se puede entrar con el correo completo.
5. `foto_mime_permitidos` llega como `comun.cfg(...)` (jsonb sin forma fija en el SQL): se tipa `unknown` hasta ver un valor real en lectura.

## 5. Riesgos abiertos

- Pantallas probadas con mocks de la **forma** del contrato, no con datos reales: el primer `captura_inicio` real en staging debe compararse con `lib/schemas/inicio.ts` (si el validador rechaza algo, la app lo dirá y hay que ajustar el esquema, no el backend).
- Sin pruebas multiusuario, rate limit ni fuzz (son criterio de lanzamiento, Entrega F).
- Aviso de privacidad: sólo una línea en login («registra datos personales… no es un sistema del INE»); el aviso completo y el consentimiento llegan en E con revisión legal.
- El Service Worker del donador cachea el shell; su política de caché se revisará en B junto con la cola.

## 6. Siguiente cambio (Entrega B)

Trasladar `lib/storage/idb.ts`, `lib/queue/{types,engine,browser}.ts`, `components/{useCaptureForm,QueueAgent,StatusStrip,ConfirmacionCaptura,AtajosCaptura}.tsx` y `app/captura/ocr/page.tsx` del donador; sustituir `lib/queue/ack.ts` por `ackPromocion` (`captura_estado`, objeto) y `ackDefensa` (`estado_capturas`, arreglo, ≤100, 30 días); endpoint `app/api/ocr/ine/route.ts` con Gemini en servidor; `guardandoRef` síncrono en Guardar; regresión OCR-01..08 y CAP-01..04.
