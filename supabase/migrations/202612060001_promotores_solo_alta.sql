BEGIN;

-- Esta migración parte de Almoloya con la corrección de identidad aplicada.
DO $destino$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM comun.version_territorial
    WHERE codigo = 'ALMOLOYA_5_SECCIONES_V1' AND entidad = 15 AND estado = 'ACTIVA'
  ) THEN
    RAISE EXCEPTION 'DESTINO_NO_ES_ALMOLOYA';
  END IF;

  IF to_regprocedure('comun.sesion_usuario_id()') IS NULL THEN
    RAISE EXCEPTION 'FALTA_CORRECCION_DE_IDENTIDAD';
  END IF;

  IF to_regprocedure('public.captura_vinculo_guardar(uuid,text,text,integer)') IS NULL
     OR to_regprocedure('public.captura_vinculo_estado(uuid,boolean,integer)') IS NULL THEN
    RAISE EXCEPTION 'FALTAN_LAS_RPC_EXISTENTES_DE_PROMOTORES';
  END IF;
END
$destino$;

CREATE OR REPLACE FUNCTION public.captura_vinculo_guardar(
  p_vinculo_id uuid,
  p_nombre_completo text,
  p_telefono text,
  p_version_esperada integer DEFAULT NULL::integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $funcion$
DECLARE
  v_uid uuid := comun.sesion_usuario_id();
  v_cuenta uuid := comun.sesion_cuenta_id();
  v_nombre text;
  v_tel text;
  v_cat bigint;
  v comun.vinculo%ROWTYPE;
  v_n integer;
BEGIN
  IF v_cuenta IS NULL OR NOT EXISTS (
    SELECT 1 FROM comun.permiso_cuenta
    WHERE cuenta_id = v_cuenta AND accion = 'CAPTURAR' AND vigente
  ) THEN
    RETURN comun.error('NO_AUTORIZADO');
  END IF;

  IF p_version_esperada IS NOT NULL THEN
    RETURN comun.error('NO_AUTORIZADO');
  END IF;

  v_nombre := comun.normalizar_nombre(p_nombre_completo);
  v_tel := comun.normalizar_telefono(p_telefono);
  IF p_vinculo_id IS NULL THEN RETURN comun.error('CONTRATO_INVALIDO', 'vinculo_id'); END IF;
  IF v_nombre IS NULL THEN RETURN comun.error('CONTRATO_INVALIDO', 'nombre_completo'); END IF;
  IF v_tel IS NULL THEN RETURN comun.error('CONTRATO_INVALIDO', 'telefono'); END IF;

  INSERT INTO comun.cuenta_catalogo (cuenta_id) VALUES (v_cuenta) ON CONFLICT DO NOTHING;
  SELECT vinculos_version INTO v_cat
  FROM comun.cuenta_catalogo WHERE cuenta_id = v_cuenta FOR UPDATE;

  SELECT * INTO v FROM comun.vinculo WHERE vinculo_id = p_vinculo_id;
  IF FOUND THEN
    IF v.nombre_completo = v_nombre AND v.telefono = v_tel THEN
      RETURN jsonb_build_object('ok', true, 'vinculo_id', v.vinculo_id, 'version', v.version,
                                'activo', v.activo, 'catalogo_version', v_cat, 'cambio', 'SIN_CAMBIOS');
    END IF;
    RETURN comun.error('CONFLICTO_VERSION', 'version_actual=' || v.version);
  END IF;

  SELECT count(*) INTO v_n FROM comun.vinculo WHERE cuenta_id = v_cuenta;
  IF v_n >= comun.cfg_int('max_vinculos_cuenta') THEN
    RETURN comun.error('LIMITE', 'max_vinculos_cuenta');
  END IF;

  INSERT INTO comun.vinculo (vinculo_id, cuenta_id, nombre_completo, telefono, catalogo_version)
  VALUES (p_vinculo_id, v_cuenta, v_nombre, v_tel, v_cat + 1)
  ON CONFLICT (vinculo_id) DO NOTHING;
  -- RLS oculta UUID de otras cuentas. El conflicto no devuelve sus datos.
  IF NOT FOUND THEN RETURN comun.error('CONFLICTO_IDEMPOTENCIA'); END IF;

  INSERT INTO comun.vinculo_version (vinculo_id, version, cuenta_id, nombre_completo,
                                    telefono, activo, registrado_por)
  VALUES (p_vinculo_id, 1, v_cuenta, v_nombre, v_tel, true, v_uid);
  UPDATE comun.cuenta_catalogo SET vinculos_version = v_cat + 1, actualizado_en = now()
  WHERE cuenta_id = v_cuenta;

  RETURN jsonb_build_object('ok', true, 'vinculo_id', p_vinculo_id, 'version', 1,
                            'activo', true, 'catalogo_version', v_cat + 1, 'cambio', 'ALTA');
END
$funcion$;

CREATE OR REPLACE FUNCTION public.captura_vinculo_estado(
  p_vinculo_id uuid,
  p_activo boolean,
  p_version_esperada integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $funcion$
DECLARE
  v_cuenta uuid := comun.sesion_cuenta_id();
BEGIN
  IF v_cuenta IS NULL OR NOT EXISTS (
    SELECT 1 FROM comun.permiso_cuenta
    WHERE cuenta_id = v_cuenta AND accion = 'CAPTURAR' AND vigente
  ) THEN
    RETURN comun.error('NO_AUTORIZADO');
  END IF;

  RETURN comun.error('NO_AUTORIZADO');
END
$funcion$;

COMMIT;
