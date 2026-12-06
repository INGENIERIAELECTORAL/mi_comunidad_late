# Despliegue de Mi comunidad late

## Verificación local simulada

Usa Node de la rama 22 desde 22.18.0 y npm 10 o posterior. Configura estas variables en la terminal que ejecutará la compilación y Playwright. Los valores públicos se incorporan al compilar.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://mock-local.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_MOCK_SOLO_PRUEBAS_LOCALES_000000
NEXT_PUBLIC_AUTH_USERNAME_DOMAIN=micomunidadlate.click
```

```bash
npm ci
npm run verify
npx playwright install chromium
npm run e2e
```

## GitHub y Vercel

1. Importa el código en un [repositorio privado nuevo](GUIA_GITHUB.md). CI usa el lockfile y el entorno simulado de `.github/workflows/ci.yml`.
2. Crea un proyecto nuevo de Vercel vinculado a ese repositorio. Selecciona Next.js y Node 22.x. Configura las variables de la tabla antes de compilar. Usa un Preview con acceso restringido para las pruebas de integración.
3. En Supabase, aplica la [migración aislada de promotores](MIGRACION_PROMOTORES_ALMOLOYA.md) al proyecto instalado de Almoloya. En Data API comprueba que estén expuestos los esquemas de RPC `public` y `defensa_api`. Mantén el bucket privado y los permisos y RLS existentes.

| Variable | Valor |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://cneofpngqsxmcelqrpki.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave publicable de Almoloya del Río |
| `NEXT_PUBLIC_AUTH_USERNAME_DOMAIN` | `micomunidadlate.click` |
| `SUPABASE_URL` | `https://cneofpngqsxmcelqrpki.supabase.co` |
| `GEMINI_API_KEY` | Secreto de servidor en el entorno correspondiente |
| `GEMINI_MODEL` | `gemini-3.6-flash` |
| `APP_ORIGINS` | Orígenes exactos verificados del entorno, separados por comas. En local, `http://localhost:3000`. Usa las URL del Preview y de Production en su entorno respectivo. |
| `OCR_RATE_LIMIT_PER_MINUTE` | `30` |
| `OCR_CUENTA_CACHE_SECONDS` | `300` |

El emisor JWT se deriva de `SUPABASE_URL`. El dominio del correo sólo se usa para resolver el usuario corto. Introduce `INTEGRACION_USUARIO` y `INTEGRACION_CONTRASENA` únicamente en el entorno autorizado de pruebas. En Vercel, el identificador del despliegue versiona el Service Worker, que conserva el circuito de caché existente.

## Validación del despliegue

- Ejecuta `npm run integracion:lectura` con una cuenta autorizada de Almoloya. En el Preview revisa el login, la renovación de sesión, las dos áreas, las cinco secciones, el manifest y la instalación desde el teléfono.
- Ejecuta `npm run integracion:ocr` con una imagen sintética y el servidor configurado con Gemini. Comprueba lectura, revisión editable y preservación del borrador.
- Para probar recepción y subida privada con datos sintéticos identificados, usa `INTEGRACION_PERMITIR_ESCRITURA=1 npm run integracion:escritura -- --confirmo-autorizacion-expresa` únicamente con autorización. Comprueba acuse, reintento y ruta de la foto. `npm run integracion:lectura-foto -- <captura_id>` consulta el estado que devuelve el backend.
- Confirma por separado el verificador de contenido de las fotos. Los trabajos Cron de Promoción y Defensa procesan sus módulos.
