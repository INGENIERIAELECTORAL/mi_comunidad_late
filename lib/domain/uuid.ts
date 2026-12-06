/**
 * Validación de UUID GENÉRICA, compatible con el tipo `uuid` de Postgres.
 *
 * Existe separada a propósito (hallazgo F-03).
 *
 * `captura_id` SÍ es UUID v4 por contrato de esta aplicación: lo generamos
 * nosotros y podemos exigirlo. `auth.users.id` NO: Supabase documenta ese
 * identificador únicamente como "UUID", en ningún punto como UUID v4. Convertir
 * una observación en contrato dejaría fuera a usuarios legítimos el día que
 * Supabase cambie de versión de UUID, y ese fallo aparecería en campo, no aquí.
 *
 * Se acepta cualquier variante/versión con forma canónica, y también el UUID
 * nulo NO se acepta: no identifica a nadie.
 */
export const UUID_ANY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** UUID aceptable como `capturas_recepcion.capturista_auth_id` (columna `uuid`). */
export function isDbUuid(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!UUID_ANY_PATTERN.test(value)) return false;
  return value.toLowerCase() !== NIL_UUID;
}
