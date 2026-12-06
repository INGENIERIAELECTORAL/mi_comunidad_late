# Mi comunidad late · Almoloya del Río

PWA Next.js para el proyecto Supabase instalado `almoloya-del-rio` (`cneofpngqsxmcelqrpki`). Promoción usa el modelo `ALMOLOYA_V1` en las cinco secciones del municipio. Defensa conserva el circuito RG y consulta las casillas operables que devuelva el backend. Las fotos se suben a la ruta privada concedida por el servidor.

Los documentos de las entregas A–F son antecedentes del repositorio base. El aviso de privacidad de la app sigue identificado como borrador.

## Requisitos
- Node 22.18+ (ver `engines`), npm 10+.
- Cuenta autorizada y clave publicable del proyecto Almoloya del Río. El usuario corto `coordinacion` se resuelve con el dominio configurado en `.env.example`.
- Para el OCR: `GEMINI_API_KEY` **sólo en el servidor**.

## Instalación y arranque local
```bash
npm ci
cp .env.example .env.local      # rellenar clave publicable y, para OCR, GEMINI_API_KEY
npm run dev                     # http://localhost:3000
```

## Verificación (sin tocar el backend real)
```bash
npm run verify        # runtime + secretos + typecheck + lint + pruebas unitarias + build
npx playwright install chromium
npm run e2e           # Playwright con Supabase y Storage SIMULADOS en el navegador (requiere `npm run build` previo con el entorno simulado; ver playwright.config.ts)
```

## Integración REAL (lectura, cuenta de pruebas) y escrituras autorizadas
Credenciales en `.env.local` (ignorado por git): `INTEGRACION_USUARIO`, `INTEGRACION_CONTRASENA` + clave publicable.
```bash
npm run integracion:lectura                 # Auth, captura_inicio, permisos, vínculos, catálogos, versiones, Promoción, Defensa — SÓLO LECTURA
npm run build && npm run e2e:real           # pantallas reales, sólo lectura (e2e-real/)
OCR_BASE_URL=http://localhost:3000 npm run integracion:ocr     # /api/ocr/ine con JPEG sintético (servidor con GEMINI_API_KEY)
INTEGRACION_PERMITIR_ESCRITURA=1 npm run integracion:escritura -- --confirmo-autorizacion-expresa
                                            # SÓLO con autorización expresa: vínculo, captura y foto SINTÉTICOS marcados como prueba
npm run integracion:lectura-foto -- <captura_id>   # ver si el worker marcó la foto como VERIFICADO (lectura)
```
Los informes se escriben en `docs/integracion/` sin datos personales (códigos, conteos, tiempos).

## Despliegue
- El repositorio y el proyecto de Vercel de Almoloya deben ser independientes del sistema anterior. Consulta [la guía de despliegue](docs/GUIA_DESPLIEGUE_VERCEL.md).
- La [migración de promotores](docs/MIGRACION_PROMOTORES_ALMOLOYA.md) se aplica por separado sobre el backend instalado.

## Antecedentes del repositorio base
- **A**: shell, login/logout, sesión JWT, `captura_inicio`, permisos y menús — `docs/ENTREGA_A_INFORME.md` (+ `CORRECCION_A_INFORME.md`).
- **B**: OCR del donador, cola IndexedDB, acuses — `docs/ENTREGA_B_INFORME.md` (+ corrección).
- **C**: Promoción (37 posiciones, avances) y Vínculos — `docs/ENTREGA_C_INFORME.md` (+ corrección).
- **D**: Defensa RG/RC — `docs/ENTREGA_D_INFORME.md` (+ `CORRECCION_D_INFORME.md`).
- **E**: fotografía privada de evidencia, consentimiento, aviso de privacidad (borrador) y protección de datos locales — `docs/ENTREGA_E_INFORME.md` (+ `CORRECCION_E_INFORME.md`), `docs/POLITICA_DATOS_LOCALES.md`, `docs/AVISO_PRIVACIDAD_BORRADOR.md`, `docs/DECISIONES_PENDIENTES_OPERACION.md`.
- **F**: endurecimiento final, scripts de integración real, GitHub y Vercel — `docs/ENTREGA_F_INFORME_INTEGRACION.md`.

## Principios que el código hace cumplir
- Nunca «guardada», «recibida», «subida», «confirmada» ni «verificada» sin la respuesta del servidor que lo diga; cada estado se nombra por separado.
- Mismo identificador en todos los reintentos; ninguna captura se reenvía ni foto se resube sin preguntar antes al servidor.
- Separación por cuenta en IndexedDB, sessionStorage, memoria y motores; cerrar sesión protege, no destruye.
- Ninguna clave privada en el navegador ni en el repositorio (`npm run check:secrets`).
