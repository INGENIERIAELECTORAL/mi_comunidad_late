# Aviso de privacidad — BORRADOR SUJETO A REVISIÓN JURÍDICA

Versión: `borrador-2026-10-E` (la misma que muestra la aplicación en `/privacidad`; cambiarla obliga a que cada persona capturista vuelva a leerlo).

Este documento reproduce el texto que la aplicación muestra. **Lo marcado como `[por definir]` no ha sido establecido por esta aplicación ni por quien la desarrolló**: lo fija el responsable del tratamiento con asesoría jurídica antes de usarse con el público. Ningún elemento de este borrador afirma afiliación o acreditación ante el Instituto Nacional Electoral.

## Quién es responsable
- Responsable del tratamiento: `[por definir]`
- Domicilio: `[por definir]`
- Medio de contacto para privacidad: `[por definir]`

La aplicación es una herramienta interna de registro de la organización que la opera. No está afiliada al INE ni acreditada por él; registrar a una persona es una candidatura provisional interna, no una acreditación.

## Qué datos se recaban
- **Persona registrada:** nombre completo, clave de elector, sección electoral; domicilio opcional (puede marcarse «no presente» o «ilegible»); fotografía del frente de la credencial sólo con su autorización.
- **Vínculos:** nombre completo y teléfono.
- **Quien captura:** cuenta de acceso, fecha y hora, módulo, sección o casilla, descripción técnica del navegador (sin GPS).

La lectura automática (OCR) envía la imagen al servicio de reconocimiento a través de los servidores del proyecto; leerla no la conserva. La persona capturista revisa y confirma antes de guardar.

## Para qué se usan
Organizar la promoción del voto por sección y la defensa del voto (RG/RC): cobertura, propuestas y evidencia. Finalidades adicionales: `[por definir]`.

## Dónde se almacenan
- **Servidores del proyecto** (base de datos y almacenamiento de archivos en Supabase, operados por el responsable). Las fotografías van a un depósito privado, en la ruta que asigna el servidor; la aplicación no puede leerlas de vuelta.
- **El teléfono, temporalmente:** borradores y, si se autorizó, bytes de la fotografía (en IndexedDB, separados por cuenta, **sin cifrado adicional de la aplicación**) hasta que el servidor acuse la captura / confirme la foto; después sólo quedan registros técnicos sin datos personales por unos minutos (acuses) o un día (fotos). Cerrar sesión no destruye lo pendiente; la persona capturista puede borrarlo expresamente desde «Tu cuenta». Detalle: `docs/POLITICA_DATOS_LOCALES.md`.

## Cuánto tiempo se conservan en el servidor
`[por definir: plazo y criterio de supresión]`. La aplicación no borra datos del servidor.

## Con quién se comparten
Encargados tecnológicos: Supabase (alojamiento) y el servicio de reconocimiento de texto (lectura de credenciales). Otras transferencias: `[por definir]`.

## Derechos
Acceso, rectificación, cancelación y oposición conforme a la legislación aplicable, por el medio `[por definir]`. Fundamento del tratamiento: `[por definir]`.

## Información y consentimiento
- Quien captura confirma una vez por teléfono que leyó este aviso y lo informará a cada persona (`ldp:aviso:<usuario>`, sin datos personales).
- Para conservar la fotografía marca en cada captura que la persona fue informada y está de acuerdo. La marca (`consentimiento`) **se registra localmente junto con la fotografía; las RPC actuales (`captura_foto_solicitar`, `captura_foto_confirmar`) no reciben un registro de consentimiento independiente**. En Supabase queda la fotografía y su captura, no una constancia separada del consentimiento.
- `[por definir: si se exige consentimiento expreso adicional y su forma]`.

## Cambios
Cada versión del aviso lleva un identificador; al cambiar, la aplicación vuelve a pedir su lectura antes de registrar a alguien.
