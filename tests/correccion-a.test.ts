import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInicio } from "@/lib/schemas/inicio";
import { INICIO_FORMA_SQL_INSTALADO, INICIO_PLANTILLA_COMO_TEXTO } from "@/tests/apoyo/inicio-forma-sql";
import { puertoMock } from "@/tests/apoyo/puerto-mock";
import { cargarInicio, estadoInicioActual, generacionActual, limpiarInicio, usarPuertoInicio } from "@/lib/sesion/inicio-store";
import { MOCK_INICIO_AMBOS_MODULOS, MOCK_INICIO_SOLO_CONSULTA_PROMOCION } from "@/lib/api/mocks/inicio.mock";
import { ErrorApi, type CodigoApi } from "@/lib/api/errores";
import { recibirCapturaPromocion, inicio as rpcInicio } from "@/lib/api/public";
import { recibirCapturaDefensa } from "@/lib/api/defensa";

/* ------------------------------------------------------------------ */
/* 1. Contrato de captura_inicio: plantilla_version es INTEGER         */
/* ------------------------------------------------------------------ */

test("C1: la forma literal del SQL instalado (valores semilla) se acepta y conserva los tipos", () => {
  const r = parseInicio(INICIO_FORMA_SQL_INSTALADO);
  assert.ok(r, "el cuerpo con la forma del jsonb_build_object instalado debe validar");
  assert.equal(typeof r.promocion.plantilla_activa, "number");
  assert.equal(r.promocion.plantilla_activa, 1);
  assert.deepEqual(r.promocion.plantillas_aceptadas, [1]);
  assert.equal(r.promocion.contrato_version, "PROMOCION-1");
  assert.deepEqual(r.limites.foto_mime_permitidos, ["image/jpeg"]);
  assert.equal(r.limites.max_ids_estado, 50);
  assert.equal(r.territorio.activa?.codigo, "BC_BASE_2254_V1");
  assert.equal(r.promocion.posiciones?.length, 37);
  assert.equal(r.promocion.posiciones?.[0]?.posicion_clave, "CG");
  assert.equal(r.promocion.posiciones?.[36]?.posicion_clave, "G6-P5");
  assert.equal(r.permisos[2]?.ambito_legado_id, 1);
});

test("C1: versiones de plantilla como texto (el error original) se RECHAZAN", () => {
  assert.equal(parseInicio(INICIO_PLANTILLA_COMO_TEXTO), null);
  assert.equal(parseInicio({ ...INICIO_FORMA_SQL_INSTALADO, promocion: { ...INICIO_FORMA_SQL_INSTALADO.promocion, plantilla_activa: 0 } }), null, "CHECK plantilla_version >= 1");
  assert.equal(parseInicio({ ...INICIO_FORMA_SQL_INSTALADO, promocion: { ...INICIO_FORMA_SQL_INSTALADO.promocion, plantilla_activa: 1.5 } }), null, "integer, no decimal");
});

test("C1: foto_mime_permitidos que no sea arreglo de cadenas se rechaza; null se normaliza a []", () => {
  assert.equal(parseInicio({ ...INICIO_FORMA_SQL_INSTALADO, limites: { ...INICIO_FORMA_SQL_INSTALADO.limites, foto_mime_permitidos: "image/jpeg" } }), null);
  const r = parseInicio({ ...INICIO_FORMA_SQL_INSTALADO, limites: { ...INICIO_FORMA_SQL_INSTALADO.limites, foto_mime_permitidos: null } });
  assert.deepEqual(r?.limites.foto_mime_permitidos, []);
});

test("C1: los mocks también usan versiones numéricas", () => {
  assert.equal(typeof MOCK_INICIO_AMBOS_MODULOS.promocion.plantilla_activa, "number");
});

/* ------------------------------------------------------------------ */
/* 2. Aislamiento de sesiones en inicio-store                          */
/* ------------------------------------------------------------------ */

function diferido<T>() {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((r) => (resolver = r));
  return { promesa, resolver };
}

test("C2: una respuesta tardía de la cuenta A no pinta el estado tras cerrar sesión", async () => {
  const tardia = diferido<{ data: unknown; error: null }>();
  const puerto = puertoMock({ "public.captura_inicio": () => tardia.promesa });
  usarPuertoInicio(puerto);

  const cargaA = cargarInicio("usuario-A");
  assert.equal(estadoInicioActual().estado, "cargando");

  limpiarInicio(); // logout mientras A sigue en vuelo
  tardia.resolver({ data: MOCK_INICIO_AMBOS_MODULOS, error: null });
  await cargaA;

  assert.equal(estadoInicioActual().estado, "cargando", "la respuesta de A se descarta: no hay sesión");
});

test("C2: cambio de usuario A→B con A en vuelo: sólo se ve el inicio de B", async () => {
  const tardiaA = diferido<{ data: unknown; error: null }>();
  let llamadas = 0;
  const puerto = puertoMock({
    "public.captura_inicio": () => {
      llamadas += 1;
      return llamadas === 1 ? tardiaA.promesa : Promise.resolve({ data: MOCK_INICIO_SOLO_CONSULTA_PROMOCION, error: null });
    },
  });
  usarPuertoInicio(puerto);

  const cargaA = cargarInicio("usuario-A");
  const genA = generacionActual();
  const cargaB = cargarInicio("usuario-B"); // B entra antes de que A responda
  assert.ok(generacionActual() > genA, "cambiar de usuario avanza la generación");
  await cargaB;

  const trasB = estadoInicioActual();
  assert.equal(trasB.estado, "listo");
  assert.ok(trasB.estado === "listo" && trasB.userId === "usuario-B");
  assert.equal(trasB.estado === "listo" ? trasB.datos.cuenta.cuenta_id : "", MOCK_INICIO_SOLO_CONSULTA_PROMOCION.cuenta.cuenta_id);

  // Ahora llega la respuesta vieja de A: no debe sobrescribir a B.
  tardiaA.resolver({ data: MOCK_INICIO_AMBOS_MODULOS, error: null });
  await cargaA;
  const final = estadoInicioActual();
  assert.ok(final.estado === "listo" && final.userId === "usuario-B");
  assert.equal(final.estado === "listo" ? final.datos.cuenta.cuenta_id : "", MOCK_INICIO_SOLO_CONSULTA_PROMOCION.cuenta.cuenta_id);
});

test("C2: un error tardío de otra generación tampoco se pinta; el mismo usuario reutiliza la carga", async () => {
  const tardia = diferido<{ data: unknown; error: null }>();
  const puerto = puertoMock({ "public.captura_inicio": () => tardia.promesa });
  usarPuertoInicio(puerto);
  const c1 = cargarInicio("usuario-A");
  const c2 = cargarInicio("usuario-A");
  await new Promise((r) => setImmediate(r)); // deja pasar el await de haySesion()
  assert.equal(puerto.llamadas.length, 1, "misma sesión: una sola petición en vuelo");
  limpiarInicio();
  tardia.resolver({ data: { ok: true, basura: true }, error: null }); // → RESPUESTA_INVALIDA tardía
  await Promise.all([c1, c2]);
  assert.equal(estadoInicioActual().estado, "cargando");
});

/* ------------------------------------------------------------------ */
/* 3. Mensajes: nunca afirmar guardado sin confirmación                */
/* ------------------------------------------------------------------ */

const TODOS: CodigoApi[] = ["NO_AUTORIZADO", "CONTRATO_INVALIDO", "CONTEXTO_INVALIDO", "CONFLICTO_IDEMPOTENCIA", "CONFLICTO_VERSION", "VINCULO_INACTIVO", "LIMITE", "FOTO_RECHAZADA", "ERROR_TRANSITORIO", "SIN_SESION", "RED", "TIEMPO_AGOTADO", "ESQUEMA_NO_EXPUESTO", "RPC_INEXISTENTE", "RESPUESTA_INVALIDA", "DESCONOCIDO"];

test("C3: ningún mensaje de error afirma que el trabajo está guardado o enviado", () => {
  const prohibido = /est[aá] guardad|qued[oó] guardad|se guard[oó]|guardado en este tel|se enviar[aá] cuando|no se perdi[oó] nada|tu trabajo est[aá]/i;
  for (const c of TODOS) {
    for (const ctx of ["consulta", "escritura"] as const) {
      const m = new ErrorApi("public.x", c, null, null, ctx).mensaje;
      assert.doesNotMatch(m, prohibido, `${c}/${ctx}: "${m}"`);
    }
  }
});

test("C3: red/timeout/transitorio al ESCRIBIR son recepción incierta y piden consultar el acuse con el mismo identificador", () => {
  for (const c of ["RED", "TIEMPO_AGOTADO", "ERROR_TRANSITORIO", "RESPUESTA_INVALIDA"] as const) {
    const e = new ErrorApi("public.promocion_recibir_captura", c, null, null, "escritura");
    assert.equal(e.clase, "recepcion_incierta", c);
    assert.match(e.mensaje, /no sabemos si|no se tomó como confirmación|no hay confirmación/i, c);
    assert.match(e.mensaje, /acuse/i, c);
  }
});

test("C3: los mismos códigos al CONSULTAR son error de consulta, sin hablar de acuses", () => {
  for (const c of ["RED", "TIEMPO_AGOTADO", "ERROR_TRANSITORIO"] as const) {
    const e = new ErrorApi("public.captura_inicio", c);
    assert.equal(e.clase, "consulta");
    assert.doesNotMatch(e.mensaje, /acuse|recib/i);
  }
});

test("C3: clases autenticación / contrato / conflicto / configuración", () => {
  assert.equal(new ErrorApi("x", "NO_AUTORIZADO").clase, "autenticacion");
  assert.equal(new ErrorApi("x", "SIN_SESION", null, null, "escritura").clase, "autenticacion");
  assert.equal(new ErrorApi("x", "CONTRATO_INVALIDO", "persona", null, "escritura").clase, "contrato");
  assert.equal(new ErrorApi("x", "CONFLICTO_IDEMPOTENCIA", null, "DF003", "escritura").clase, "conflicto");
  assert.equal(new ErrorApi("x", "ESQUEMA_NO_EXPUESTO").clase, "configuracion");
});

test("C3: las RPC de escritura propagan contexto 'escritura'; las de consulta, 'consulta'", async () => {
  const caida = puertoMock({
    "public.promocion_recibir_captura": async () => {
      throw new TypeError("fetch failed");
    },
    "defensa_api.recibir_captura": { data: null, error: { code: "DF009", message: "ERROR_TRANSITORIO: respuesta del núcleo común" } },
    "public.captura_inicio": async () => {
      throw new TypeError("fetch failed");
    },
  });
  const solicitud = {
    contrato_version: "PROMOCION-1",
    captura_id: "00000000-0000-4000-8000-000000000001",
    modulo: "PROMOCION" as const,
    vinculo: { id: "00000000-0000-4000-8000-000000000002", version: 1 },
    territorio: { seccion_version_id: 1 },
    posicion: { plantilla_version: 1, rol: "PROMOVIDO", grupo: 1, ordinal: 1 },
    persona: { nombre_completo: "PERSONA FICTICIA", clave_elector: "X", domicilio_estado: "NO_PRESENTE" as const, domicilio: null, origen: "MANUAL" as const },
  };
  await assert.rejects(recibirCapturaPromocion(caida, solicitud), (e: unknown) => e instanceof ErrorApi && e.contexto === "escritura" && e.clase === "recepcion_incierta");
  await assert.rejects(
    recibirCapturaDefensa(caida, { contrato: "DEFENSA_RECEPCION_V1", captura_id: solicitud.captura_id, rol: "RG", calidad: "TITULAR", org_version_id: 1, zona_uid: 1, vinculo_id: solicitud.vinculo.id, vinculo_version: 1, persona: {} }),
    (e: unknown) => e instanceof ErrorApi && e.contexto === "escritura" && e.clase === "recepcion_incierta" && e.sqlstate === "DF009",
  );
  await assert.rejects(rpcInicio(caida), (e: unknown) => e instanceof ErrorApi && e.contexto === "consulta" && e.clase === "consulta");
});
