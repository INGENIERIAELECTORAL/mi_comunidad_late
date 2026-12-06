# ENTREGA C — Promoción (37 posiciones, avances) y Vínculos

Base: `LA_DEFENSA_PERRONA_ENTREGA_B_CORREGIDA.zip`. Supabase intacto; OCR del donador intacto (SHA-256 iguales); correcciones de A y B conservadas (sus pruebas siguen en verde).

## Cambios

| Archivo | Qué hace | RPC |
|---|---|---|
| `lib/api/tipos.ts`, `lib/schemas/promocion.ts` | Tipos y validadores zod transcritos del `jsonb_build_object` instalado: `SeccionEstadoPromocion` (fuente EN_VIVO, resumen con pares `[cubiertas, previstas]`, ocupación `[clave, prov, exc, ret]`) y `AvanceResumenPromocion` (fuente AVANCE_DIFERIDO, grupos con `secciones_con_actividad`, `hoy`, `actualizacion`). `estadoPosicion()` deriva cubierta/llena/excedentes/retenidas | `promocion_seccion_estado`, `promocion_avance_resumen` |
| `lib/api/public.ts` | Las dos RPC ahora validan con esos esquemas (un cuerpo distinto es `RESPUESTA_INVALIDA`, nunca éxito) | — |
| `components/SelectorSeccion.tsx` | Municipio + distrito (acotados por permisos) → secciones del servidor; compartido por Capturar y Ver sección | `captura_catalogo_territorial` |
| `components/MapaPosiciones.tsx` | Las 37 posiciones de la plantilla de `captura_inicio` con la ocupación real: `n/2 · cubierta/libre`, excedentes, retenidas, leyenda | — |
| `app/promocion/seccion/page.tsx` | **Ver sección**: resumen (posiciones cubiertas, candidaturas, excedentes, retenidas, CG/grupo/promovidos), mapa de 37; tocar una posición lleva a capturar ahí | `promocion_seccion_estado` |
| `app/promocion/avance/page.tsx` | **Avance**: TOTAL / MUNICIPIO / DISTRITO_LOCAL; porcentaje sobre `secciones_con_actividad × 37` (se muestra el denominador y la nota del servidor); «Hoy» con zona horaria; actualización/rezago del worker | `promocion_avance_resumen` |
| `app/promocion/capturar/page.tsx` | Reescrito sobre el selector compartido y el catálogo de vínculos; muestra el mapa de ocupación al elegir posición; acepta preselección desde Ver sección (`?sv=&posicion=`) | ídem + `captura_vinculos_snapshot`, `captura_vinculo_guardar` |
| `lib/vinculos/catalogo.ts` | Catálogo en memoria versionado: `refrescar()` manda `p_version_local` y respeta `sin_cambios`; tras cada escritura aplica `catalogo_version` y, si el servidor va más de un paso por delante, resincroniza; `CONFLICTO_VERSION` recarga y reporta `version_actual`. Sin persistencia local (nombres y teléfonos; pendiente de revisión de privacidad junto con el espejo de sessionStorage) | `captura_vinculos_snapshot`, `captura_vinculo_guardar`, `captura_vinculo_estado` |
| `app/vinculos/page.tsx` | **Vínculos**: lista con búsqueda y filtro de desactivados, alta (nombre y teléfono obligatorios, UUID estable hasta confirmar), edición con `p_version_esperada`, desactivar/reactivar con `p_version_esperada`, mensajes de conflicto, `ocupadoRef` síncrono | ídem |
| `app/promocion/page.tsx` | Accesos a Capturar, Ver sección, Avance, Vínculos, Pendientes; sin bloques «pendiente» | — |
| `components/LogoutButton.tsx` | Limpia el catálogo de vínculos al cerrar sesión | — |

Borradores de captura: no se tocan; llevan su vínculo+versión congelados en IndexedDB (corrección B-1). Un cambio de `vinculos_version` sólo actualiza el catálogo en memoria (probado en e2e).

## Semántica que la UI respeta
- **Cubierta** = posición con ≥1 candidatura PROVISIONAL (definición del SQL). `posiciones_cubiertas` cuenta posiciones; `candidaturas_provisionales` cuenta candidatos. 5 candidaturas en 3 posiciones se muestran como 3/37 y 5, nunca 5/37.
- **2/2** = llena: no admite más provisionales; una captura ahí llega como excedente y se muestra como tal.
- **Retenida** = candidatura cuyo vínculo está desactivado (y así lo dice el texto al desactivar).
- **Avance** = diferido, calculado por el worker; denominador `secciones_con_actividad × 37`; se imprime la nota del servidor y el rezago de actualización. Nunca se divide entre 2254.
- Ninguna pantalla afirma acreditación oficial.

## Evidencia
```
typecheck 0 · lint 0 · npm test 240/240 (+13: promocion-schemas 6, vinculos-catalogo 7) · build OK (16 rutas)
playwright: entrega-a 8/8 · entrega-b 12/12 · entrega-c 4/4 (×2 pasadas) — Supabase simulado con cuerpos de la forma del SQL
```
Capturas: 30 sección con 37 posiciones · 31 avance total · 32 avance por municipio · 33 lista de vínculos · 34 conflicto de versión · 35 desactivar/reactivar.

## Limitaciones
- Todo lo anterior se comprobó con respuestas simuladas (forma del SQL, valores MOCK); no se ha ejecutado ninguna RPC real desde esta máquina. Al conectar la clave publicable, el primer `promocion_avance_resumen` real puede traer `rezago_segundos` como numeric con decimales (el validador los acepta).
- El catálogo de vínculos no se guarda en el teléfono: sin señal, Capturar no puede listar vínculos nuevos (sí conserva el del borrador). Decidir en la revisión de privacidad si se permite caché local.
- `max_vinculos_cuenta` (LIMITE) se muestra como mensaje del servidor; no hay contador previo en la UI.
- Avance por sección (`avance_calculado_en`) se expone sólo como aviso de «pendiente de recalcular».

## Siguiente: Entrega D
Defensa RG/RC: `get_catalogo_version` (reglas de cupo), `get_catalogo_segmento` / `get_zonas` / `get_zona_detalle` (zonas, casillas, ocupación titular/suplente, ámbito parcial), contexto Defensa en Capturar (rol, calidad, zona/casilla, vínculo), `recibir_captura` y acuses `estado_capturas` ya cableados en la cola.
