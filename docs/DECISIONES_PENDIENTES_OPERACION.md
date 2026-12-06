# Decisiones pendientes para autorizar la operación con personas reales

La aplicación está técnicamente encaminada, pero **no debe usarse para capturar datos personales reales** hasta que se resuelvan los puntos siguientes. Cada uno indica quién decide y qué cambia en el código si la decisión lo exige. Ninguno está resuelto por esta entrega.

## A. Jurídicas (responsable del tratamiento con asesoría legal)

| # | Decisión | Estado en la app | Si se decide… |
|---|---|---|---|
| A1 | Responsable del tratamiento, domicilio y contacto de privacidad | `[por definir]` en `/privacidad` | sustituir los marcadores y subir `VERSION_AVISO` (obliga a releer) |
| A2 | Fundamento legal del tratamiento y finalidades completas | `[por definir]` | ídem |
| A3 | Plazos de conservación y criterio de supresión en el servidor (capturas, fotografías, vínculos) | la app no borra nada del servidor; el aviso lo dice | política en el backend (fuera de esta app) + texto del aviso |
| A4 | Forma del consentimiento para la fotografía: ¿basta la marca local que hace la persona capturista? ¿se exige constancia escrita o firma? | la marca `consentimiento` **sólo se guarda en el teléfono**; las RPC actuales no la reciben | si debe constar en el servidor: nueva RPC o campo (cambio de backend, fuera del alcance congelado) y adaptador en la app |
| A5 | Medio y procedimiento para derechos ARCO; quién atiende solicitudes | `[por definir]` | texto del aviso y proceso interno |
| A6 | Transferencias a encargados (Supabase, servicio OCR) y su documentación contractual | el aviso los nombra como encargados sin detalle | texto del aviso |
| A7 | Texto definitivo que la persona capturista debe decir a cada persona antes de registrarla | borrador en `ReconocimientoAviso` y `/privacidad` | ajustar textos |
| A8 | Lenguaje institucional: confirmar que ninguna pantalla sugiera acreditación ante el INE ni carácter oficial | la app lo niega expresamente | revisión de textos |

## B. Seguridad (responsable técnico del backend y de la operación)

| # | Decisión | Estado en la app | Si se decide… |
|---|---|---|---|
| B1 | Datos e imágenes pendientes en IndexedDB **sin cifrado adicional de la aplicación** (sólo aislamiento de origen del navegador y bloqueo del dispositivo). ¿Aceptable para el riesgo de pérdida/robo del teléfono? | separación por cuenta, borrado al confirmar, retirada explícita | si no: cifrado en cliente con clave derivada de la sesión (afecta recuperación offline) o política de dispositivos gestionados |
| B2 | Política de dispositivos: bloqueo de pantalla obligatorio, no compartir teléfonos entre cuentas, cierre de sesión al terminar jornada | la app avisa de pendientes al salir y no destruye datos | lineamientos operativos |
| B3 | Tiempo máximo que una captura/foto puede quedar pendiente en un teléfono sin acuse antes de escalar | sin límite; `INDETERMINADA` a los 30 días (Defensa) | alerta operativa / limpieza asistida |
| B4 | Verificación de contenido de fotos (`bc_verificar_fotos`): confirmar que procesa fotos nuevas en producción (hasta ahora `processed:0` según el expediente) y qué hacer con las que no pasan | la app muestra PENDIENTE/VERIFICADO sólo por acuse | procedimiento de operación del backend |
| B5 | Rotación/alcance de la clave publicable y configuración de la Data API (`defensa_api` expuesta) en el proyecto real | la app sólo usa la clave publicable | revisión de Supabase antes de F |
| B6 | Registro y monitoreo sin PII (errores, atrasos del worker, fotos confirmadas pendientes de verificar) | logs seguros en cliente; sin telemetría | definir observabilidad del backend |
| B7 | Pruebas con cuentas y dispositivos reales distintos (aislamiento real multiusuario), no sólo simuladas | todo lo entregado es con mocks | Entrega F, con autorización expresa |
| B8 | Procedimiento de rollback del Service Worker y de la PWA instalada | mecanismo `LGQ_UNREGISTER` heredado | guía operativa |

## C. Lo que la app sí garantiza hoy (para no sobredimensionar)

- Nunca muestra «guardada», «subida», «confirmada» ni «verificada» sin la respuesta del servidor que lo diga; distingue las cuatro.
- Nunca construye rutas de Storage, nunca lee del bucket, nunca usa claves privadas en el navegador.
- Nunca reenvía una captura ni resube una foto sin preguntar antes al servidor; el identificador no cambia.
- Nunca borra en silencio capturas o fotos sin acuse; la separación por cuenta se aplica en IndexedDB, sessionStorage, memoria y motor.
- Nunca afirma afiliación ni acreditación ante el INE, ni que no se guardan datos personales, ni que existe constancia de consentimiento en el servidor.
