# Corrección de la Entrega C — informe breve

Supabase intacto. OCR del donador intacto (SHA-256 iguales). Correcciones A y B conservadas (sus pruebas siguen en verde). Pantallas de Promoción, avances y Vínculos conservadas.

## 1. Aislamiento de Vínculos entre sesiones
- `lib/vinculos/catalogo.ts`: generación de sesión. Cada `refrescar`/`guardar`/`cambiarEstado` captura la generación al iniciar; `limpiarCatalogo()` y el cambio de usuario la avanzan; una respuesta con generación vieja se descarta (`OperacionDescartadaError` en lecturas; `{descartada:true}` en escrituras) sin tocar el estado.
- `components/Sesion.tsx`: `SIGNED_OUT` de `onAuthStateChange` llama `limpiarCatalogo()` además de `limpiarInicio()` (no sólo `LogoutButton`).
- Pruebas: `correccion-c` C-1 ×4 (lectura tardía tras SIGNED_OUT; A en vuelo y entra B; escritura tardía de A con B activa; logout y reingreso de la misma cuenta pide snapshot sin versión local). e2e C-1: logout/login por navegación de cliente → la lista anterior no se hereda y el snapshot se pide con `p_version_local: null`.

## 2. Coherencia de los avances
- `lib/promocion/avance-estado.ts`: reductor puro. Cada respuesta se guarda con su `desglose` y su número de solicitud; respuestas tardías se descartan; un cuerpo cuyo `desglose` no coincide con el pedido se rechaza; `datosVisibles()` sólo devuelve datos del desglose seleccionado. La pantalla (`/promocion/avance`) usa `useReducer`, etiqueta la tarjeta con `data-desglose` y, ante error, no muestra datos ajenos.
- Pruebas: `correccion-c` C-2 ×3 (cambio durante solicitud; error tras éxito; desglose distinto del servidor). e2e C-2: TOTAL colgado → se cambia a Municipio → llega TOTAL tarde y no sobrescribe; Distrito falla → error sin datos de Municipio a la vista.

## 3. Validaciones estrictas de Vínculos
- `lib/schemas/vinculos.ts`: zod para `captura_vinculos_snapshot` (unión discriminada `sin_cambios` true/false; filas `[uuid, string, string|null, boolean, int]`; `columnas` exactas), `captura_vinculo_guardar` (`cambio ∈ ALTA|EDICION|SIN_CAMBIOS`) y `captura_vinculo_estado` (`cambio ∈ REACTIVACION|DESACTIVACION|SIN_CAMBIOS`); `vinculo_id` uuid, `version ≥ 1`, `activo` boolean, `catalogo_version` int. Cableados en `lib/api/public.ts`: cuerpo inválido → `RESPUESTA_INVALIDA`.
- Catálogo: ante `RESPUESTA_INVALIDA` en escritura no se aplica nada, se recarga el snapshot completo y se reporta el error.
- Pruebas: `correccion-c` C-3 ×4 (variantes válidas/inválidas de las tres RPC; API → RESPUESTA_INVALIDA; catálogo intacto + recarga).

## 4. Preselección territorial segura
- `lib/promocion/preseleccion.ts`: `leerPista()` (parámetros enteros positivos; basura → sin pista) y `verificarPreseleccion()`: exige versión activa de `captura_inicio` (y la de la URL si viene), municipio/distrito del catálogo autorizado, fila existente y número coincidente. La sección definitiva es **la fila del catálogo**, no la URL.
- `/promocion/capturar`: paso «verificando» que llama `captura_catalogo_territorial` y aplica la verificación; rechazo → mensaje y selección manual. «Ver sección» añade `version` al enlace.
- Pruebas: `correccion-c` C-4 ×3 (legítima; alterada: sv inexistente, número cambiado, municipio ajeno; obsoleta: versión distinta en URL o catálogo; parámetros basura). e2e C-4: legítima, sv inexistente, número no coincide, versión obsoleta, basura.

## Evidencia
```
typecheck 0 · lint 0 · npm test 254/254 (+14) · build OK
playwright: entrega-a 8/8 · entrega-b 12/12 · entrega-c 7/7 (×2 = 14/14)
```
Capturas nuevas: 36 avance con error sin datos ajenos · 37 preselección rechazada.
