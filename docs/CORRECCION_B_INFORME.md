# Corrección de la Entrega B — informe breve

Supabase intacto. OCR del donador intacto (SHA-256 iguales). Correcciones de A conservadas (pruebas `correccion-a` siguen en verde).

## 1. Contexto territorial de los borradores
- `StoredDraft.contexto` (módulo, versión territorial, sección, posición, vínculo+versión; o versión organizativa, rol/calidad, zona/casilla, vínculo) se guarda desde el primer autoguardado (`saveFormDraft`) y queda **congelado** junto con el payload en `markDraftPending` (PENDIENTE/SINCRONIZANDO/INCIERTA no se sobrescriben).
- `ContextoPromocion.territorio.version_id` nuevo: registra la versión territorial con la que se pidió el catálogo.
- `useCaptureForm`: el contexto del borrador manda al reanudar. Si difiere del elegido en sesión → banner «Este borrador iba a otro destino» con dos botones; Guardar queda bloqueado hasta decidir. `problemasDeVigencia()` compara contrato, plantilla aceptada, versión territorial aceptada y permiso contra `captura_inicio` de hoy; si caducó, se bloquea el envío y se pide volver a elegir.
- Pruebas: `correccion-b` (vigencia ×4 causas, `mismoContexto`), `idb-durable` (contexto persistido y congelado), e2e «B-1 … la persona decide y el JSON lo refleja» (el JSON enviado lleva la sección/posición del borrador, no la de sesión) y «B-1: contexto caducado».

## 2. Consulta de acuse ≠ reenvío
- `comprobarAcuse()` ya **no** llama a `syncQueue()`. Con `NO_EXISTE` deja el borrador PENDIENTE para el ciclo automático o el botón «Enviar pendientes ahora»; el texto lo dice.
- Ventana de 30 días de `defensa_api.estado_capturas`: `EnvioPort.consultar(payload, meta)` recibe `primerEnvioEn` (nuevo campo del borrador, fijado en el primer envío). Fuera de la ventana (margen de 1 día) una lista vacía es `INDETERMINADA`: el motor deja INCIERTA sin reintentos automáticos ni reenvío (`ACUSE_INDETERMINADO`), Pendientes muestra «requiere coordinación». Promoción no tiene esa ventana.
- Pruebas: `envio-port` (fuera/dentro de ventana, encontrada aunque vieja, fecha inválida), `queue-engine` (INDETERMINADA sin reenvío ni reconsulta; `primerEnvioEn`), `correccion-b` (comprobarAcuse sólo llama `captura_estado`), e2e «B-2: Comprobar no reenvía; Enviar pendientes sí» (mismo UUID).

## 3. Alta de vínculos conforme a `captura_vinculo_guardar`
- Cotejado: `comun.normalizar_telefono` quita `[\s().-]` y exige `^\+?[0-9]{10,15}$`; `comun.normalizar_nombre` exige mayúsculas, letras/espacio/`.'-`, 3..160. Ambos NULL → `CONTRATO_INVALIDO`.
- `lib/vinculos/validacion.ts` replica esas reglas; la pantalla marca el teléfono **obligatorio**, bloquea el botón con campos vacíos, muestra el error junto al campo y envía los valores normalizados. El UUID del alta se conserva hasta que la RPC confirma (reintento idempotente).
- Pruebas: `correccion-b` (válido normalizado, vacío rechazado, 9/16 dígitos y letras rechazados, nombre con dígitos rechazado), e2e «B-3» (vacío → botón deshabilitado; inválido → error; válido → `p_telefono: "6641234567"`, `p_nombre_completo` en mayúsculas).

## 4. Autoguardado sin ventana de pérdida
- `lib/storage/espejo.ts`: espejo **síncrono** en `sessionStorage` en cada cambio (aislado por usuario y modalidad, sin cola). Al arrancar, `fusionarArranque()` elige el espejo sólo si es del mismo `captura_id` y más reciente que `updatedAt` de IndexedDB, y lo vuelve a persistir. Se borra al guardar la captura.
- Además, los atajos de modalidad y las salidas del OCR vuelcan el borrador al pulsarse (`alSalir`); `pagehide` se mantiene como respaldo.
- Pruebas: `correccion-b` (espejo síncrono aislado; fusión durable/espejo en 5 casos), e2e «B-4» (teclear y cambiar de modalidad en < 800 ms; teclear y recargar en < 800 ms → el valor sobrevive).

## Hallazgo adicional corregido
`describirEstado()` lanzaba con códigos propios de la cola (`NO_RECIBIDA`, `AUTH_REQUIRED`, `INTERNO`) y tiraba la pantalla de Pendientes. Ahora tiene mapa propio y prueba de barrido.

## Evidencia
```
typecheck 0 · lint 0 · npm test 227/227 (+15 nuevas) · build OK · playwright 20/20 (×2 = 40/40)
```
Capturas nuevas: 26 vínculo teléfono inválido · 27 conflicto de contexto · 28 contexto caducado · 29 autoguardado inmediato.
