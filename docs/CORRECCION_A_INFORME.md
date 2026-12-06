# Corrección de la Entrega A — informe breve de cambios

Backend intacto (ninguna RPC, tabla ni SQL tocado). OCR del donador intacto (SHA-256 en `docs/SHA256_MODULOS_DONADOR_COPIADOS.txt`, sin cambios).

## 1. `captura_inicio`: versiones de plantilla como `integer`

Cotejado contra el DDL instalado: `promocion.plantilla.plantilla_version integer PRIMARY KEY CHECK (>= 1)`; `contrato_promocion = "PROMOCION-1"`; `foto_mime_permitidos` jsonb `["image/jpeg"]`.

- `lib/api/tipos.ts`: `plantilla_activa: number | null`, `plantillas_aceptadas: number[] | null`, `foto_mime_permitidos: string[]`; también `SolicitudPromocion.posicion.plantilla_version` y `SeccionEstadoPromocion.plantilla_version` pasan a `number`.
- `lib/schemas/inicio.ts`: `z.number().int().min(1)`; una cadena se rechaza. `foto_mime_permitidos` exige arreglo de cadenas (null → `[]`).
- `lib/api/mocks/inicio.mock.ts`: versiones numéricas (900 marca el mock).
- `tests/apoyo/inicio-forma-sql.ts`: cuerpo construido literalmente según el `jsonb_build_object` instalado con los valores semilla del instalador (CG, G1..G6, G1-P1..G6-P5, PROMOCION-1, límites de `comun.configuracion`, BC_BASE_2254_V1). No es volcado de producción; sí es la forma y el tipo exactos.
- `tests/correccion-a.test.ts` (C1): acepta la forma del SQL instalado; rechaza versiones como texto, 0 y decimales.

## 2. Aislamiento de sesiones

`lib/sesion/inicio-store.ts`: cada carga lleva número de generación y `userId`. `limpiarInicio()` (logout) y un cambio de usuario avanzan la generación; una respuesta o error que llegue con generación vieja se descarta sin emitir estado. El estado `listo`/`error` lleva `userId`, y `AuthGuard` (`components/Sesion.tsx`) trata como "cargando" cualquier estado cuyo `userId` no sea el de la sesión actual. `cargarInicio(userId, force)` exige el usuario.

Pruebas (C2): respuesta tardía de A tras logout → no se pinta; A en vuelo y entra B → sólo se ve B y la respuesta vieja de A no sobrescribe; error tardío de generación vieja → no se pinta; misma sesión → una sola petición en vuelo.

## 3. No afirmar guardado sin confirmación

`lib/api/errores.ts`:
- `ErrorApi` lleva `contexto: "consulta" | "escritura"` y expone `clase`: `autenticacion` · `consulta` · `recepcion_incierta` · `contrato` · `conflicto` · `configuracion`.
- Red, timeout, transitorio, respuesta inválida y desconocido: al consultar → "no pudimos consultar, vuelve a intentar"; al escribir → "no sabemos si el servidor la recibió: se consultará el acuse con el mismo identificador antes de volver a enviar". Ningún mensaje dice "está guardado", "se enviará cuando…" ni "no se perdió nada". "Guardada en este teléfono" sólo lo podrá afirmar la cola cuando IndexedDB confirme (Entrega B).
- `lib/api/llamar.ts`, `public.ts`, `defensa.ts`: las 6 RPC de escritura (`captura_vinculo_guardar`, `captura_vinculo_estado`, `promocion_recibir_captura`, `captura_foto_solicitar`, `captura_foto_confirmar`, `recibir_captura`) propagan `"escritura"`; el resto, `"consulta"`.

Pruebas (C3): barrido de los 16 códigos × 2 contextos contra frases prohibidas; clases por contexto; propagación real desde `recibirCapturaPromocion`, `recibirCapturaDefensa` (DF009) e `inicio`.

## Evidencia

```
npm run typecheck   0 errores
npm run lint        0 problemas
npm test            152 pruebas, 152 pass (12 nuevas en tests/correccion-a.test.ts)
npm run build       OK
npx playwright test 8/8 (Supabase simulado)
```
