# Política de datos locales (teléfono) — La Defensa Perrona

Qué guarda la aplicación en el dispositivo, por qué, cuánto tiempo y cómo se retira. Esta política la aplica el código (referencias entre paréntesis); lo que el servidor conserva lo fija el aviso de privacidad del responsable, no esta aplicación.

## 1. Dónde vive cada cosa

| Depósito | Contenido | Datos personales | Aislamiento por cuenta |
|---|---|---|---|
| **IndexedDB `defensa-perrona` / `drafts`** | Borradores en edición, capturas pendientes/inciertas/por corregir (formulario + contrato), acuses técnicos | Sí mientras no haya acuse; **no** después (formData y payload se borran al confirmar) | `ownerAuthId` en cada fila; toda lectura filtra por usuario (`listOwnerDrafts`); el motor sólo procesa las del usuario con sesión |
| **IndexedDB `defensa-perrona` / `fotos`** (E) | Fotografía de evidencia: bytes JPEG + SHA-256 + estado + ruta concedida | Sí (bytes) mientras no haya confirmación/rechazo; después sólo registro técnico | `ownerAuthId`; mismas reglas |
| **sessionStorage `ldp:espejo:<user>:<modo>`** | Copia síncrona del borrador en edición (corrección B-4) | Sí | Clave por usuario; se retira al cerrar sesión o al cambiar de cuenta (`espejoBorrarUsuario`) y al guardar la captura |
| **sessionStorage `ldp:contexto:<user>`** | Destino elegido (sección/posición/vínculo o zona/casilla) | Nombre del vínculo | Clave por usuario; se retira al cerrar sesión y al cambiar de cuenta (`borrarContexto`) |
| **localStorage `ldp:aviso:<user>`** (E) | Versión y fecha del aviso de privacidad reconocido | No | Clave por usuario |
| **localStorage (supabase-js)** | Sesión de Supabase Auth (JWT, refresh token) | Identificador de usuario | Lo gestiona supabase-js; se borra con `signOut` |
| **Memoria (módulo)** | `captura_inicio` (permisos), catálogo de vínculos, versión organizativa de Defensa | Nombres y teléfonos de vínculos | Generación por sesión; se vacía en `SIGNED_OUT`, al salir y al cambiar de usuario |
| **Caché del Service Worker `lgq-shell-*`** | Cascarón HTML de rutas propias y `/_next/static/*` | **Nunca**: excluye `/api/*`, otros orígenes (Supabase), imágenes, no-GET | No aplica (no hay datos) |

IndexedDB, sessionStorage y localStorage se guardan **sin cifrado adicional de la aplicación**: la protección es la del navegador (aislamiento por origen) y la del bloqueo del dispositivo. La separación por cuenta y la limpieza descritas aquí reducen la exposición, no la eliminan: un dispositivo desbloqueado con herramientas de desarrollador puede leer lo que haya pendiente.

La imagen que se toma para el OCR vive **sólo en memoria** de la pantalla y se destruye al salir; únicamente pasa a IndexedDB si la persona capturista marca la casilla de evidencia con la persona informada.

## 2. Ciclo de vida y retención

| Elemento | Se crea | Se transforma | Se retira |
|---|---|---|---|
| Borrador (`BORRADOR`) | primer cambio en el formulario | → `PENDIENTE` al guardar | al guardar (pasa a pendiente), al descartarlo la persona, o al **borrar todo** desde Tu cuenta |
| Pendiente / incierta / por corregir | al guardar | → `GUARDADA` con acuse verificado | **nunca en silencio**: sólo con acuse o por acción explícita de la persona |
| Acuse (`GUARDADA`, sin PII) | al confirmar el servidor | — | 15 min después (`RECEIPT_RETENTION_MS`), salvo que su foto siga en curso (`retenerAcuse`) |
| Foto `LOCAL/AUTORIZADA/SUBIDA/SUBIDA_INCIERTA` (con bytes) | al guardar con la casilla de evidencia | avanza con el motor cuando la captura tiene acuse | bytes borrados al llegar `CONFIRMADA`, `RECHAZADA` o `DUPLICADA`; una `LOCAL` cuya captura ya no existe en el teléfono (borrador descartado) se retira (`limpiarFotosHuerfanas`, `removeFotosDeBorrador`) |
| Marca de consentimiento de la foto | al guardar con la casilla | — | con la foto. **Sólo local**: las RPC actuales no transmiten un registro de consentimiento independiente |
| Foto `REQUIERE_ATENCION` (con bytes) | servidor/Storage negaron | la persona puede reintentar | sólo por acción explícita (reintento exitoso o borrar todo) |
| Registro final de foto (sin bytes) | al confirmar/rechazar | — | 24 h (`FOTO_RETENCION_FINAL_MS`) o «Retirar lo que ya tiene acuse» |
| Espejo sessionStorage | cada tecla | — | al guardar, al cerrar sesión, al cambiar de cuenta, al cerrar la pestaña |
| Reconocimiento del aviso | al aceptar | se invalida al cambiar `VERSION_AVISO` | con los datos del sitio |

## 3. Cerrar sesión ≠ destruir

Cerrar sesión retira: sesión de Auth, memoria (permisos, vínculos, versión), espejo de sessionStorage. **No** retira borradores, pendientes, inciertas, correcciones ni fotos con bytes: son trabajo que el servidor no tiene. Si hay elementos sin acuse, el botón lo dice y pide confirmar la salida; al volver a entrar con la misma cuenta se envían.

Las dos acciones de retirada están en **Tu cuenta → Datos de esta cuenta en este teléfono**:
- **Retirar lo que ya tiene acuse**: acuses sin foto en curso y registros finales de fotos. Nada que el servidor no tenga ya.
- **Borrar todo lo de esta cuenta…**: destruye también lo no sincronizado; muestra cuántos elementos se perderían y exige confirmación.

## 4. Lo que no se hace

- No se guardan JWT, imágenes de credencial ni datos personales en la caché del Service Worker.
- No se registran en logs nombres, claves de elector, rutas de fotos ni bytes (`lib/logging/safe-log.ts`; los mensajes de error se construyen con códigos).
- No se construyen rutas de Storage: bucket y `object_path` se guardan tal como los concede `captura_foto_solicitar`.
- No se reenvía una captura ni se resube una foto sin preguntar antes al servidor (`captura_estado` / `estado_capturas` / `captura_foto_confirmar`); el identificador nunca cambia.
- No se declara una foto «verificada» salvo que un acuse autorizado traiga `contenido = 'VERIFICADO'` (sólo Promoción lo expone).
