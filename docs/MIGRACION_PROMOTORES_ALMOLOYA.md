# Migración de promotores de Almoloya del Río

1. Abre el SQL Editor del proyecto `almoloya-del-rio` (referencia `cneofpngqsxmcelqrpki`) con el rol `postgres`. La base debe contar con el catálogo `ALMOLOYA_5_SECCIONES_V1` activo y la corrección `comun.sesion_usuario_id()` aplicada.
2. Ejecuta completo [el archivo de migración](../supabase/migrations/202612060001_promotores_solo_alta.sql). La transacción sustituye los cuerpos de `public.captura_vinculo_guardar` y `public.captura_vinculo_estado`. `CREATE OR REPLACE` conserva sus propietarios y permisos. Repetir el archivo produce las mismas definiciones.
3. Ejecuta [las pruebas SQL](../supabase/tests/promotores_solo_alta.sql) en una copia de pruebas del esquema con la cuenta de coordinación autorizada. Las pruebas simulan su identidad dentro de una transacción y revierten el alta sintética con `ROLLBACK`. El resultado esperado es «Promotores: alta, idempotencia, rechazos, permisos y rollback correctos».

El alta con UUID propio y `p_version_esperada = NULL` sigue devolviendo `ALTA`; su reenvío idéntico devuelve `SIN_CAMBIOS`. Cambiar contenido con ese UUID y `NULL` devuelve `CONFLICTO_VERSION`. Una edición con versión o cualquier cambio de estado devuelve `NO_AUTORIZADO`. El teléfono se conserva en el registro y en el snapshot.

La prueba SQL cubre las dos RPC y sus permisos. La comprobación HTTP usa `npm run integracion:lectura` con credenciales del proyecto nuevo. Las escrituras de integración se reservan para un entorno autorizado y dejan datos sintéticos identificados, incluido el promotor de prueba activo.
