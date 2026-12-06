# ENTREGA D — Defensa del voto (RG / RC)

Base: `LA_DEFENSA_PERRONA_ENTREGA_C_CORREGIDA.zip`. Supabase intacto (ni tablas, ni RPC, ni grants, ni RLS). OCR del donador intacto (los 8 SHA-256 de `docs/SHA256_MODULOS_DONADOR_COPIADOS.txt` coinciden). Correcciones de A, B y C conservadas: sus pruebas siguen en verde.

## Cambios

| Archivo | Qué hace | RPC (`defensa_api`) |
|---|---|---|
| `lib/schemas/defensa.ts` | Validadores zod transcritos de las 6 funciones instaladas: `catalogoVersionSchema` (versión activa, `codigo`, `reglas[]` con rol/calidad/tipo de casilla/espacios/candidaturas por espacio), `indicadoresSchema` (variante parcial: `rg_espacios` nulos, `rc_*` sólo del ámbito), `zonasPaginaSchema` (`siguiente` cursor, `pendientes_rc_ambito` objeto o `null`), `zonaDetalleSchema` (secciones → casillas con `espacios|null`, `ocupados`, `confirmados`), `catalogoSegmentoSchema`. `cupoDe(catalogo, rol, calidad, tipoCasilla)` resuelve el cupo desde las reglas, nunca desde una constante | `get_catalogo_version`, `get_catalogo_segmento`, `get_zonas`, `get_zona_detalle` |
| `lib/api/defensa.ts` | Las 6 RPC validan con esos esquemas (cuerpo distinto = `RESPUESTA_INVALIDA`, nunca éxito); SQLSTATE → `ErrorApi` (`42501` sesión/permiso, `DF001` contrato, `DF002` contexto, `DF003` idempotencia, `DF009` transitorio); `recibir_captura` marcada como escritura, `estado_capturas` como consulta | las 6 |
| `lib/defensa/version-store.ts` | Versión organizativa en memoria por sesión (generación; se limpia en `SIGNED_OUT` y al salir); `cargarVersionDefensa(puerto, userId, maxEdadMs)` | `get_catalogo_version` |
| `lib/defensa/preseleccion.ts` | La URL (`?zona=&rol=&calidad=&casilla=&version=`) es una pista: `verificarObjetivo()` la contrasta con `get_zona_detalle` y la versión activa y la rechaza con motivo (`VERSION_OBSOLETA`, `ZONA_DISTINTA`, `AMBITO_PARCIAL_RG`, `CASILLA_INEXISTENTE`). `contextoDesdeObjetivo()` construye el `ContextoDefensa` sólo con datos devueltos por el servidor | — |
| `lib/captura/contexto.ts` | `problemasDeVigencia()` ahora recibe la versión organizativa activa: un borrador Defensa con `org_version_id` distinto queda bloqueado y pide elegir de nuevo | — |
| `components/defensa/Indicadores.tsx` | Avance RG/RC completo o parcial («RG: ámbito parcial»), «Sin avance calculado» cuando el servidor no lo trae | — |
| `app/defensa/page.tsx` | Versión activa, código, fecha; tabla de reglas (1 titular + 1 suplente por zona RG y por casilla RC; 2 candidaturas por espacio). Texto explícito: candidatura provisional ≠ asignación ≠ acreditación INE | `get_catalogo_version` |
| `app/defensa/zonas/page.tsx` | Distrito local (sólo los del ámbito de la cuenta) y municipio opcional → zonas paginadas de 50 por cursor; avance por zona; etiqueta «ámbito parcial»; RC del ámbito sin asignar | `get_zonas` |
| `app/defensa/zona/page.tsx` | RG de la zona (botones titular/suplente sólo con ámbito completo), secciones autorizadas y casillas con `ocupados/espacios`, confirmados y candidaturas por espacio; casilla 2/2 avisa que una captura nueva queda como candidatura adicional/excedente | `get_zona_detalle`, `get_catalogo_version` |
| `app/defensa/capturar/page.tsx` | Verifica la pista contra el servidor, muestra el objetivo (DL, zona, sección, casilla, rol, calidad, cupo), elige vínculo (o alta con UUID estable) y congela el `ContextoDefensa` (`org_version_id`, `cuenta_id`, rol, calidad, `zona_uid`/`casilla_uid`, etiqueta, vínculo+versión) en el borrador → `/captura/ocr` | `get_zona_detalle`, `get_catalogo_version`, `captura_vinculo_guardar` |
| `components/PantallaCaptura.tsx`, `useCaptureForm.tsx` | Para contextos Defensa cargan la versión activa y la pasan a la comprobación de vigencia; «Elegir de nuevo» lleva a `/defensa/zonas` | — |
| `lib/captura/adaptadores.ts`, `lib/queue/ack-defensa.ts` | `DEFENSA_RECEPCION_V1` (mismo `captura_id` en cada reintento; `zona_uid` para RG, `casilla_uid` para RC); acuse por arreglo de `estado_capturas` (ventana de 30 días → `INDETERMINADA` después) | `recibir_captura`, `estado_capturas` |

OCR, cámara/galería, EXIF, compresión, Gemini servidor, animaciones, cerrojos `useRef`, IndexedDB y acuses: los mismos de B/C, sin cambios. Promoción y Defensa siguen en adaptadores separados.

## Semántica que la UI respeta
- Un espacio RG titular y uno suplente por zona; uno titular y uno suplente por casilla. Cada espacio admite 2 candidaturas provisionales (viene de `get_catalogo_version`, no está escrito en el código).
- «Ocupados» y «confirmados» son conteos anónimos del servidor sobre asignaciones internas. Ninguna pantalla los llama acreditación ni muestra una asignación como hecho electoral.
- Ámbito parcial: la cuenta no cubre todas las secciones de la zona → no se ofrece RG, sólo RC de sus secciones; la pista `rol=RG` por URL se rechaza.
- La recepción sólo se muestra como «Recibida por el servidor» con acuse (`recibir_captura` o `estado_capturas`). Red caída tras enviar → `INCIERTA`; «Comprobar con el servidor» consulta y no reenvía.
- Cambio de versión organizativa: el borrador queda bloqueado en el teléfono; si el servidor contesta `DF002`, la captura pasa a `REQUIERE_CORRECCION` con el detalle.

## Evidencia
```
typecheck 0 · lint 0 · npm test 262/262 (+22 defensa-schemas) · build OK (20 rutas)
playwright: entrega-a 8/8 · entrega-b 12/12 · entrega-c 7/7 · entrega-d 7/7
```
Pruebas D: versión/reglas + paginación (completo y parcial) · casillas 0/2, 1/2, 2/2 y zona ajena (42501) · ámbito parcial sin RG · RC titular → contrato → acuse `PROVISIONAL` y borrador con contexto tras recargar · RG suplente con red caída → INCIERTA → acuse sin reenvío y un solo UUID · versión organizativa cambiada (borrador bloqueado, pista obsoleta) · DF002 → corrección, 42501 → volver a entrar.

Capturas (`evidencia/`): 38 versión y reglas · 39 zonas paginadas · 40 zona con casillas · 41 objetivo de captura · 42 acuse recibido · 43 incierta · 44 versión cambiada.

### Mock vs real
- **Mock (todo lo anterior):** las pruebas unitarias usan `puertoMock`; Playwright intercepta `https://mock-local.supabase.co` (auth y las 6 RPC de `defensa_api`) con cuerpos de la forma exacta del SQL instalado y valores `MOCK_*`. La ruta `/api/ocr/ine` no se ejercita con Gemini real.
- **Real:** ninguna. No se ha invocado una sola RPC del proyecto `rmbmfpkenmgwubxteaow` desde esta máquina, por instrucción del expediente. Ajuste de 2 pruebas previas (A y D) fue de la propia prueba, no del código de producción: `/defensa` ahora consulta además `get_catalogo_version`; el selector sólo ofrece distritos del ámbito.

## Limitaciones
- `defensa_api` debe estar en los esquemas expuestos del Data API; si no, toda RPC devuelve `PGRST106` y la UI lo muestra como configuración (no como «sin permiso»).
- `get_catalogo_segmento` está tipado y validado pero sin pantalla propia: la zona ya trae lo que la UI necesita.
- La versión organizativa se consulta al entrar y al abrir una zona/captura (caché 5 min en memoria); un cambio en el servidor entre medias lo detecta el borrador al guardar o el propio `DF002`.
- Sigue pendiente la revisión de privacidad del espejo `sessionStorage` y del catálogo de vínculos (Entrega E).
