# GitHub · repositorio privado de Almoloya del Río

Extrae el ZIP en una carpeta independiente e inicia el repositorio local allí.


```bash
git init -b main
git add .
git commit -m "Adaptación inicial a Almoloya del Río"
```

## Conectar al repositorio nuevo

```bash
# Crea <org>/mi-comunidad-late-almoloya como repositorio privado vacío en GitHub.
git remote add origin git@github.com:<org>/mi-comunidad-late-almoloya.git
git push -u origin main
```

## Qué contiene y qué no
- Sí: código fuente, `README.md`, `.env.example` (sin valores), `.gitignore`, pruebas, documentación (`docs/`), evidencias PNG de pruebas con **datos sintéticos**, scripts reproducibles (`npm run verify`, `npm run e2e`, `npm run integracion:*`).
- No (ignorado por git y vigilado por `npm run check:secrets`): `.env.local`, `.env*`, `node_modules`, `.next`, `test-results`, `playwright-report`, `evidencia/real/` (capturas contra el backend real), informes de integración con fecha (`docs/integracion/*_20*.md`).
- Nunca: `sb_secret_`, service_role, URI PostgreSQL, `PHOTO_CRON_TOKEN`, JWT, contraseñas, datos personales reales.

## Protecciones recomendadas
- Rama `main` protegida: PR obligatorio, *status checks* `verify` y `e2e` (ver `.github/workflows/ci.yml`).
- *Secret scanning* y *push protection* activados en el repositorio.
- Colaboradores mínimos; el equipo de Vercel se conecta al repositorio con permisos de sólo lectura de GitHub App.

## CI
`.github/workflows/ci.yml` ejecuta en cada push/PR: `npm ci`, `npm run verify` (runtime, secretos, typecheck, lint, 3xx pruebas, build con entorno simulado) y Playwright con Supabase simulado. No usa credenciales reales; las pruebas `e2e:real` e `integracion:*` sólo se corren a mano con `.env.local`.
