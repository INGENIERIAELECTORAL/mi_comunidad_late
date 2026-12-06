-- Comprueba el contrato SQL con una identidad de prueba. Todo termina con ROLLBACK.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;

DO $preparacion$
DECLARE
  actor uuid;
  cuenta uuid;
  firma regprocedure;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM comun.version_territorial
    WHERE codigo = 'ALMOLOYA_5_SECCIONES_V1' AND entidad = 15 AND estado = 'ACTIVA'),
    'La prueba sólo se ejecuta en Almoloya';

  FOR firma IN SELECT unnest(ARRAY[
    'public.captura_vinculo_guardar(uuid,text,text,integer)'::regprocedure,
    'public.captura_vinculo_estado(uuid,boolean,integer)'::regprocedure
  ]) LOOP
    ASSERT has_function_privilege('authenticated', firma, 'EXECUTE'), 'Falta EXECUTE de authenticated';
    ASSERT NOT has_function_privilege('anon', firma, 'EXECUTE'), 'Ejecutable por anon';
    ASSERT EXISTS (SELECT 1 FROM pg_proc WHERE oid = firma
      AND proowner = 'bc_captura_definer'::regrole AND prosecdef
      AND proconfig @> ARRAY['search_path=""']), 'Cambió propietario, SECURITY DEFINER o search_path';
  END LOOP;

  SELECT u.id, c.cuenta_id INTO STRICT actor, cuenta
  FROM auth.users u JOIN comun.cuenta c ON c.titular_user_id = u.id
  WHERE lower(u.email) = 'coordinacion@micomunidadlate.click' AND c.estado = 'ACTIVA';

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', actor, 'role', 'authenticated', 'iat', floor(extract(epoch FROM now()))
  )::text, true);
  PERFORM set_config('almoloya.prueba_promotor_id', gen_random_uuid()::text, true);
  PERFORM set_config('almoloya.prueba_promotor_cuenta', cuenta::text, true);
END
$preparacion$;

SET LOCAL ROLE authenticated;

DO $contrato$
DECLARE
  id uuid := current_setting('almoloya.prueba_promotor_id')::uuid;
  nombre text := 'PRUEBA SINTETICA DE PROMOTORES';
  telefono text := '7290000000';
  claims text := current_setting('request.jwt.claims');
  r jsonb;
  v_anterior bigint;
  v_alta bigint;
BEGIN
  v_anterior := (public.captura_vinculos_snapshot(NULL)->>'version')::bigint;

  r := public.captura_vinculo_guardar(id, nombre, telefono, 1);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'Edición de UUID nuevo debe rechazarse';

  r := public.captura_vinculo_guardar(id, nombre, NULL, NULL);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'CONTRATO_INVALIDO', 'El teléfono sigue siendo obligatorio';

  r := public.captura_vinculo_guardar(id, nombre, telefono, NULL);
  v_alta := (r->>'catalogo_version')::bigint;
  ASSERT r @> jsonb_build_object('ok', true, 'vinculo_id', id, 'version', 1, 'cambio', 'ALTA', 'activo', true),
    'El alta debe crear un promotor activo';
  ASSERT v_alta IS NOT NULL AND v_anterior IS NOT NULL AND v_alta = v_anterior + 1,
    'El alta debe avanzar la versión de catálogo una vez';

  r := public.captura_vinculo_guardar(id, nombre, telefono, NULL);
  ASSERT r @> jsonb_build_object('ok', true, 'vinculo_id', id, 'version', 1,
    'catalogo_version', v_alta, 'cambio', 'SIN_CAMBIOS'), 'El reintento idéntico es idempotente';

  r := public.captura_vinculo_guardar(id, nombre, telefono, 1);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'Una edición idéntica también se rechaza';

  r := public.captura_vinculo_guardar(id, 'PRUEBA DE EDICION', '7290000001', 1);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'Una edición válida también se rechaza';

  r := public.captura_vinculo_guardar(id, nombre, '7290000001', NULL);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'CONFLICTO_VERSION', 'NULL no puede editar un UUID existente';

  r := public.captura_vinculo_estado(id, false, 1);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'Desactivar debe rechazarse';

  r := public.captura_vinculo_estado(id, true, 1);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'La RPC también debe rechazar activo=true';

  r := public.captura_vinculos_snapshot(v_alta);
  ASSERT r @> jsonb_build_object('ok', true, 'sin_cambios', true, 'version', v_alta),
    'Los rechazos no cambian el catálogo';

  PERFORM set_config('request.jwt.claims', '{}', true);
  r := public.captura_vinculo_guardar(gen_random_uuid(), nombre, telefono, NULL);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'Un rol sin sesión no puede dar de alta';
  r := public.captura_vinculo_estado(id, false, 1);
  ASSERT r->>'codigo' IS NOT DISTINCT FROM 'NO_AUTORIZADO', 'Un rol sin sesión no puede cambiar el estado';
  PERFORM set_config('request.jwt.claims', claims, true);
END
$contrato$;

SET LOCAL ROLE anon;

DO $anonimo$
DECLARE
  id uuid := current_setting('almoloya.prueba_promotor_id')::uuid;
BEGIN
  BEGIN
    PERFORM public.captura_vinculo_guardar(id, 'PRUEBA SINTETICA DE PROMOTORES', '7290000000', NULL);
    RAISE EXCEPTION 'La RPC de alta admitió acceso anónimo';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.captura_vinculo_estado(id, false, 1);
    RAISE EXCEPTION 'La RPC de estado admitió acceso anónimo';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$anonimo$;

RESET ROLE;

DO $datos$
DECLARE
  id uuid := current_setting('almoloya.prueba_promotor_id')::uuid;
  cuenta uuid := current_setting('almoloya.prueba_promotor_cuenta')::uuid;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM comun.vinculo WHERE vinculo_id = id AND cuenta_id = cuenta
    AND nombre_completo = 'PRUEBA SINTETICA DE PROMOTORES' AND telefono = '7290000000'
    AND version = 1 AND activo), 'El registro conserva los valores del alta';
  ASSERT (SELECT count(*) = 1 AND bool_and(version = 1 AND cuenta_id = cuenta
    AND telefono = '7290000000' AND activo AND registrado_por = comun.sesion_usuario_id())
    FROM comun.vinculo_version WHERE vinculo_id = id), 'Sólo existe el snapshot del alta';
END
$datos$;

ROLLBACK;
SELECT 'Promotores: alta, idempotencia, rechazos, permisos y rollback correctos' AS resultado;
