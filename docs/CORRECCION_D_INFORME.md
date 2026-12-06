# CORRECCIÓN D — Defensa RG/RC

Base: `LA_DEFENSA_PERRONA_ENTREGA_D.zip`. Supabase intacto (17 RPC, permisos, reglas RG/RC). OCR, IndexedDB, cola/acuses y componentes aprobados de A, B y C sin cambios (8 SHA-256 del donador iguales). Sólo se tocaron los cuatro puntos pedidos.

## 1 · Permisos territoriales de CAPTURAR (consultar ≠ capturar)

`get_zona_detalle` lista las secciones donde la cuenta tiene CONSULTAR **o** CAPTURAR y `ambito_completo` sólo dice que esas autorizaciones cubren la zona. Por eso ya no basta para ofrecer RG.

- `lib/permisos/ambito-defensa.ts`: `capturaEnSeccion(permisos, {municipio_ine, distrito_local})` reproduce `comun.seccion_en_ambito` exclusivamente para `DEFENSA/CAPTURAR` (ENTIDAD, o MUNICIPIO = `municipio_ine`, o DISTRITO_LOCAL = `distrito_local` de la zona). `capturaRgEnZona()` exige `ambito_completo` **y** CAPTURAR en todas las secciones del detalle; `capturaRcEnCasilla()` exige CAPTURAR en la sección de esa casilla.
- `app/defensa/zona/page.tsx`: los botones «Capturar RG titular/suplente» sólo con `capturaRgEnZona`; si la zona está completa pero falta captura en alguna sección se explica (`rg-solo-consulta`). Los botones RC se deciden casilla por casilla; en secciones de sólo consulta se dice «Sólo consulta en esta sección».
- `lib/defensa/preseleccion.ts`: `verificarObjetivo(pista, detalle, catalogo, permisos)` aplica el mismo control a la pista de la URL con dos motivos nuevos, `SIN_CAPTURAR_RG` y `SIN_CAPTURAR_RC`, y mensajes que no afirman nada del servidor. El servidor sigue siendo la autoridad: `42501` se muestra tal cual si aun así rechaza.

## 2 · Navegación segura entre zonas y casillas

- `/defensa/zona`: cada consulta lleva su número (`peticionRef`); sólo la más reciente pinta, y una respuesta tardía de otro `uid` se descarta. Se eliminó el cerrojo que impedía consultar la nueva zona mientras la anterior seguía en vuelo. Además se comprueba que `zona.zona_uid` de la respuesta sea el pedido (si no, `RESPUESTA_INVALIDA`).
- `/defensa/capturar`: la verificación se repite cada vez que cambian zona, rol, calidad, casilla o versión (efecto con dependencia en la clave de la pista, no sólo al montar). El objetivo verificado guarda la clave con la que se verificó: si no coincide con la pista actual, no hay objetivo, no se listan vínculos y `elegirVinculo` no continúa a OCR. Las respuestas de una verificación anterior (`verificacionRef`) se descartan.

## 3 · Aislamiento de versiones entre cuentas

`lib/defensa/version-store.ts`: al pedir la versión para un `userId` distinto del que la tenía en caché o en vuelo, se avanza la generación y se limpia todo, aunque no haya llegado `SIGNED_OUT`. La lectura pendiente de la cuenta anterior se rechaza con `SesionCambiadaError` (también cuando su fallo llega tarde) y nunca se guarda ni se entrega. La misma cuenta sigue compartiendo la lectura en vuelo.

## 4 · Fallos de Vínculos en la selección de Defensa

`/defensa/capturar` ya no silencia `refrescar()`: el fallo se muestra en `error-vinculos` con su mensaje y un botón «Reintentar vínculos» que vuelve a consultar el catálogo sin tocar el objetivo verificado (la zona/casilla no se vuelve a pedir ni se pierde). Con la lista aún sin respuesta no se ofrecen vínculos y se dice por qué.

## Pruebas

```
typecheck 0 · lint 0 · npm test 277/277 (+15: tests/correccion-d.test.ts) · build OK (20 rutas)
playwright: entrega-a 8/8 · entrega-b 12/12 · entrega-c 7/7 · entrega-d 7/7 · correccion-d 6/6
```

Unitarias nuevas (`tests/correccion-d.test.ts`): D-1 regla `capturaEnSeccion` (entidad/municipio/distrito, CONSULTAR y otro módulo no cuentan); RG con `ambito_completo` y permisos mixtos (captura en un municipio, consulta en otro) → rechazado; RC por casilla; `verificarObjetivo` con `SIN_CAPTURAR_RG/RC` y orden de motivos. D-3 dos cuentas con lecturas simultáneas y respuestas tardías (B responde antes que A, A llega tarde → rechazada; fallo tardío de A no se cuela; la caché de B no se sirve a A; `limpiarVersionDefensa` descarta lo pendiente).

Playwright nuevas (`e2e/correccion-d.spec.ts`): D-1 cuenta con CAPTURAR MUNICIPIO 4 + CONSULTAR DISTRITO 9 sobre una zona completa con secciones de los municipios 4 y 5 (sin RG, RC sólo en 4; pistas por URL rechazadas; con CAPTURAR en el distrito sí se ofrece todo). D-2 cambio de zona 100→101 con la respuesta de la 100 retrasada 2.5 s (la pantalla queda en la 101; volver a la 100 consulta de nuevo); cambio de casilla 5001→5002 con la primera verificación retrasada (objetivo = C1 suplente, sin vínculos hasta verificar, la respuesta vieja no cambia nada, el contexto que llega a OCR es el verificado); zona ajena 42501 bloquea tras una zona válida y la siguiente zona se verifica otra vez. D-4 snapshot cortado dos veces: aviso, reintento fallido mantiene objetivo, reintento exitoso lista vínculos y continúa; la zona no se vuelve a pedir.

Capturas (`evidencia/`): 45 permisos de captura · 46 navegación entre zonas · 47 navegación entre casillas · 48 error de vínculos.

Ajustes en pruebas anteriores (sólo pruebas, no código de producción): `entrega-b` CAP-02 usa el doble clic síncrono (el botón se desmonta tras el primer envío y el segundo `dispatchEvent` podía quedarse esperando) y CAP-05 espera a que el envío llegue al mock antes de cambiar de pantalla (antes la navegación podía abortar el `fetch` y la prueba medía otra cosa). `defensa-schemas` pasa `permisos` a `verificarObjetivo`.

### Simulado vs real
- **Simulado (todo):** `puertoMock` en unitarias; Playwright intercepta `https://mock-local.supabase.co` con cuerpos de la forma literal del SQL instalado y valores `MOCK_*`; retrasos y cortes de red inyectados por la prueba.
- **Real:** ninguna RPC del proyecto `rmbmfpkenmgwubxteaow` se ha invocado desde esta máquina.

## Limitaciones
- La regla de `capturaEnSeccion` no compara `entidad` (las secciones del detalle no la traen); en BC hay una sola. Si se añadiera otra entidad, el servidor seguiría rechazando con `42501`.
- Un cambio de permisos en el servidor entre `captura_inicio` y la captura lo detecta el `42501` de `recibir_captura` (ya tratado: «volver a entrar»), no la UI.
