# Guía breve — finalizar la conexión a GitHub y Vercel y correr las pruebas reales

Orden recomendado: **1 → 2 → 3 (lectura) → 4 → 5 (lectura en Preview) → 6 (escrituras, sólo con autorización)**. Nada de esto modifica Supabase.

## 1. Repositorio privado en GitHub (10 min)
El historial ya existe (`git log`). Desde la carpeta del proyecto (o tras `git clone la-defensa-perrona.gitbundle la-defensa-perrona`):
```bash
gh auth login                                   # o crear el repo vacío en la web
gh repo create <org>/la-defensa-perrona --private --source=. --remote=origin --push
```
Comprobar en GitHub: *Settings → Code security*: **Secret scanning** y **Push protection** activados; *Branches*: proteger `main` (PR + check `ci / verify`). El workflow `.github/workflows/ci.yml` corre `npm run verify` + Playwright con entorno **simulado** (no necesita secretos).

## 2. Credenciales locales (`.env.local`, nunca al repo)
```
NEXT_PUBLIC_SUPABASE_URL=https://rmbmfpkenmgwubxteaow.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…        # Supabase → Settings → API Keys → Publishable
NEXT_PUBLIC_AUTH_USERNAME_DOMAIN=<dominio técnico de los usuarios>
SUPABASE_URL=https://rmbmfpkenmgwubxteaow.supabase.co
GEMINI_API_KEY=…                                             # sólo servidor
GEMINI_MODEL=gemini-3.6-flash
APP_ORIGINS=http://localhost:3000
INTEGRACION_USUARIO=<usuario de PRUEBAS, sin @>
INTEGRACION_CONTRASENA=…
```
`npm run check:secrets` debe seguir en PASS (sólo mira lo versionado; `.env.local` está ignorado).

## 3. Pruebas reales de SÓLO LECTURA (sin autorización adicional)
```bash
npm ci
npm run integracion:lectura         # Auth, captura_inicio, vínculos, catálogo, sección, avance, versión Defensa, zonas, zona, segmento, acuses vacíos
npm run build && npm run e2e:real   # pantallas reales (Inicio, Cuenta, Vínculos, Promoción, Defensa, Pendientes, cierre de sesión)
npm run dev                         # en otra terminal:
OCR_BASE_URL=http://localhost:3000 npm run integracion:ocr    # Gemini real con JPEG sintético
```
Resultados en `docs/integracion/*.md` (sin datos personales) y `evidencia/real/` (ambos ignorados por git). Un `FALLO:RESPUESTA_INVALIDA` señala exactamente qué validador del frontend hay que ajustar al contrato instalado; un `PGRST106` en Defensa significa que `defensa_api` no está en *Data API → Exposed schemas*.

## 4. Vercel — Preview protegido (15 min)
1. Vercel → *Add New → Project* → importar `<org>/la-defensa-perrona` (Next.js detectado por `vercel.json`).
2. *Environment Variables* (scope **Preview**), antes del primer deploy: las de `docs/GUIA_DESPLIEGUE_VERCEL.md` §2. `GEMINI_API_KEY` marcada *Sensitive*. `APP_ORIGINS` = la(s) URL exacta(s) del Preview (añadir después del primer deploy y redeployar). **No** crear `SUPABASE_SECRET_KEY`, `SERVICE_ROLE`, `PHOTO_CRON_TOKEN` ni `INTEGRACION_*`.
3. *Settings → Deployment Protection*: **Vercel Authentication** (o contraseña) para Previews.
4. *Settings → Git*: *Production Branch* = una rama que no exista aún (p. ej. `release`), para que todo push a `main` sea Preview.
5. Push → esperar el deploy → verificar en *Functions* que existe `/api/ocr/ine`.
6. Supabase → *Authentication → URL Configuration*: añadir la URL del Preview a *Redirect URLs* (y *Site URL* si se desea). No tocar RPC, tablas, políticas ni el bucket.

## 5. Lectura real en el Preview (teléfono)
Instalar la PWA desde la URL protegida; login con la cuenta de pruebas; recorrer Inicio → Cuenta → Vínculos → Promoción (avance, sección) → Defensa (versión, zonas, zona) → Pendientes → cerrar sesión. `OCR_BASE_URL=https://<preview>.vercel.app npm run integracion:ocr` prueba el OCR desplegado.

## 6. Escrituras SINTÉTICAS (sólo con autorización expresa del responsable)
```bash
INTEGRACION_PERMITIR_ESCRITURA=1 npm run integracion:escritura -- --confirmo-autorizacion-expresa            # Promoción + foto + Defensa
INTEGRACION_PERMITIR_ESCRITURA=1 npm run integracion:escritura -- --confirmo-autorizacion-expresa --sin-defensa --sin-foto
npm run integracion:lectura-foto -- <captura_id>      # ≥5 min después: ¿el worker marcó VERIFICADO?
```
Deja en el servidor, identificados por UUID y texto «PRUEBA SINTETICA»: 1 vínculo (desactivado al final), 1 captura de Promoción, 1 foto, 1 captura de Defensa (RC titular en una casilla con cupo libre del ámbito). Comprueba con aserciones: alta/snapshot del vínculo, reenvío idéntico → `recuperada:true` (Promoción) / `REPETIDA` (Defensa) con el mismo `captura_id`, acuse por consulta encuentra la captura, ruta del bucket acordado, resubida idéntica → **HTTP 409 exacto**, confirmación `CONFIRMADA` con bytes iguales y verificación `PENDIENTE`, segunda confirmación `YA_CONFIRMADA`, `fotos[]` del acuse, `estado_capturas` con `foto=SIN_FOTO`. Si un paso imprescindible o una aserción esencial falla, los dependientes se omiten, el informe se escribe igual y el vínculo se desactiva en `finally`. **El script sólo termina con exit 0 si los tres bloques obligatorios (Promoción, foto, Defensa) se ejecutaron y pasaron**; una omisión por dependencia, por ámbito o por permisos es «NO SUPERADO» salvo que el bloque se haya desactivado expresamente con `--sin-foto` / `--sin-defensa` (Promoción no tiene bandera).

## Qué sigue sin estar hecho
Hasta correr 3–6 con credenciales reales, la integración **no está ejecutada**: los resultados anteriores son con mocks. `DECISIONES_PENDIENTES_OPERACION.md` sigue abierto; el Preview es privado y sólo para datos sintéticos.
