/**
 * Un solo tipo de error para las dos familias de RPC.
 *
 * `public.*` nunca lanza: devuelve `{ ok:false, codigo, detalle? }` construido
 * por `comun.error`. `defensa_api.*` sí lanza (`RAISE EXCEPTION ... ERRCODE`),
 * y PostgREST lo entrega como `{ code: SQLSTATE, message: 'CODIGO: detalle' }`.
 * Además hay errores que no vienen de Postgres: red caída, timeout, PostgREST
 * sin el esquema expuesto, sesión vencida.
 *
 * Códigos observados en los 17 cuerpos SQL instalados (no inventar otros):
 *   public      → NO_AUTORIZADO, CONTRATO_INVALIDO, CONTEXTO_INVALIDO,
 *                 CONFLICTO_IDEMPOTENCIA, CONFLICTO_VERSION, VINCULO_INACTIVO,
 *                 LIMITE, FOTO_RECHAZADA
 *   defensa_api → 42501 NO_AUTORIZADO, DF001 CONTRATO_INVALIDO,
 *                 DF002 CONTEXTO_INVALIDO, DF003 CONFLICTO_IDEMPOTENCIA,
 *                 DF009 ERROR_TRANSITORIO
 */

export type CodigoApi =
  | "NO_AUTORIZADO"
  | "CONTRATO_INVALIDO"
  | "CONTEXTO_INVALIDO"
  | "CONFLICTO_IDEMPOTENCIA"
  | "CONFLICTO_VERSION"
  | "VINCULO_INACTIVO"
  | "LIMITE"
  | "FOTO_RECHAZADA"
  | "ERROR_TRANSITORIO"
  | "SIN_SESION"
  | "RED"
  | "TIEMPO_AGOTADO"
  | "ESQUEMA_NO_EXPUESTO"
  | "RPC_INEXISTENTE"
  | "RESPUESTA_INVALIDA"
  | "DESCONOCIDO";

/**
 * Qué puede hacer la persona. Es la única pregunta que importa en campo:
 *   · `reintentar`  → mismo UUID, mismo contenido, cuando vuelva la señal;
 *   · `corregir`    → revisar un campo; reintentar a ciegas no sirve;
 *   · `sesion`      → volver a entrar;
 *   · `consultar`   → consultar el acuse antes de hacer nada (idempotencia);
 *   · `ninguna`     → avisar a coordinación.
 */
export type AccionSugerida = "reintentar" | "corregir" | "sesion" | "consultar" | "ninguna";

/**
 * En qué estaba la app cuando falló. Cambia lo que se le dice a la persona:
 * un fallo de red al CONSULTAR sólo significa "no pudimos leer"; el mismo
 * fallo al ESCRIBIR significa "no sabemos si el servidor lo recibió".
 */
export type ContextoLlamada = "consulta" | "escritura";

/**
 * Clase del error, para que la UI decida la pantalla sin mirar códigos:
 *   · `autenticacion`     → volver a entrar / pedir permisos;
 *   · `consulta`          → no se pudo leer; se reintenta sin consecuencias;
 *   · `recepcion_incierta`→ se intentó escribir y no hay acuse: el servidor
 *                           pudo haberlo recibido o no; se consulta el acuse
 *                           con el MISMO captura_id antes de reintentar;
 *   · `contrato`          → el servidor rechazó datos; corregir;
 *   · `conflicto`         → idempotencia/versión; consultar antes de insistir;
 *   · `configuracion`     → la app o la Data API están mal configuradas.
 *
 * "Guardada en este teléfono" NO es una clase de error: es un estado que sólo
 * puede afirmar la cola local cuando IndexedDB confirmó la escritura
 * (Entrega B). Ningún mensaje de este módulo lo afirma.
 */
export type ClaseError = "autenticacion" | "consulta" | "recepcion_incierta" | "contrato" | "conflicto" | "configuracion";

export class ErrorApi extends Error {
  override readonly name = "ErrorApi";
  readonly codigo: CodigoApi;
  readonly detalle: string | null;
  readonly rpc: string;
  readonly sqlstate: string | null;
  readonly contexto: ContextoLlamada;

  constructor(
    rpc: string,
    codigo: CodigoApi,
    detalle: string | null = null,
    sqlstate: string | null = null,
    contexto: ContextoLlamada = "consulta",
  ) {
    super(`${rpc}: ${codigo}${detalle ? ` (${detalle})` : ""}`);
    this.rpc = rpc;
    this.codigo = codigo;
    this.detalle = detalle;
    this.sqlstate = sqlstate;
    this.contexto = contexto;
  }

  get accion(): AccionSugerida {
    return accionPara(this.codigo);
  }

  get clase(): ClaseError {
    return clasePara(this.codigo, this.contexto);
  }

  /** Mensaje para la persona: sin SQLSTATE, sin nombres de función. */
  get mensaje(): string {
    return mensajeHumano(this.codigo, this.detalle, this.contexto);
  }

  /** Copia del error con otro contexto (los traductores no lo conocen). */
  conContexto(contexto: ContextoLlamada): ErrorApi {
    return new ErrorApi(this.rpc, this.codigo, this.detalle, this.sqlstate, contexto);
  }
}

export function clasePara(codigo: CodigoApi, contexto: ContextoLlamada): ClaseError {
  switch (codigo) {
    case "NO_AUTORIZADO":
    case "SIN_SESION":
      return "autenticacion";
    case "RED":
    case "TIEMPO_AGOTADO":
    case "ERROR_TRANSITORIO":
    case "RESPUESTA_INVALIDA":
    case "DESCONOCIDO":
      return contexto === "escritura" ? "recepcion_incierta" : "consulta";
    case "CONTRATO_INVALIDO":
    case "CONTEXTO_INVALIDO":
    case "VINCULO_INACTIVO":
    case "LIMITE":
    case "FOTO_RECHAZADA":
      return "contrato";
    case "CONFLICTO_IDEMPOTENCIA":
    case "CONFLICTO_VERSION":
      return "conflicto";
    case "ESQUEMA_NO_EXPUESTO":
    case "RPC_INEXISTENTE":
      return "configuracion";
  }
}

export function accionPara(codigo: CodigoApi): AccionSugerida {
  switch (codigo) {
    case "RED":
    case "TIEMPO_AGOTADO":
    case "ERROR_TRANSITORIO":
      return "reintentar";
    case "CONTRATO_INVALIDO":
    case "CONTEXTO_INVALIDO":
    case "CONFLICTO_VERSION":
    case "VINCULO_INACTIVO":
    case "LIMITE":
    case "FOTO_RECHAZADA":
      return "corregir";
    case "NO_AUTORIZADO":
    case "SIN_SESION":
      return "sesion";
    case "CONFLICTO_IDEMPOTENCIA":
      return "consultar";
    case "ESQUEMA_NO_EXPUESTO":
    case "RPC_INEXISTENTE":
    case "RESPUESTA_INVALIDA":
    case "DESCONOCIDO":
      return "ninguna";
  }
}

const CAMPOS: Record<string, string> = {
  nombre_completo: "el nombre completo",
  clave_elector: "la Clave de Elector",
  celular: "el celular",
  telefono: "el teléfono",
  seccion_ine: "la sección",
  domicilio: "el domicilio",
  posicion: "la posición elegida",
  territorio: "la sección elegida",
  vinculo: "el vínculo elegido",
  vinculo_id: "el vínculo elegido",
  version: "la versión del catálogo",
  captura_ids: "la lista de capturas",
  ids: "la lista de capturas",
  desglose: "el tipo de desglose",
  mime: "el tipo de la foto",
  bytes: "el tamaño de la foto",
  tamano: "el tamaño de la foto",
  sha256: "la huella de la foto",
  tipo: "el tipo de foto",
};

export function mensajeHumano(codigo: CodigoApi, detalle: string | null, contexto: ContextoLlamada = "consulta"): string {
  const escribiendo = contexto === "escritura";
  switch (codigo) {
    case "NO_AUTORIZADO":
      return "Tu cuenta no tiene permiso para esto o tu sesión caducó. Vuelve a entrar; si sigue igual, avisa a tu coordinación.";
    case "SIN_SESION":
      return "Necesitas iniciar sesión.";
    case "CONTRATO_INVALIDO": {
      const campo = detalle ? CAMPOS[detalle.split(":")[0]?.trim() ?? ""] : undefined;
      return campo
        ? `Revisa ${campo}: el servidor no lo aceptó.`
        : "El servidor no aceptó los datos enviados. Revísalos antes de volver a intentar.";
    }
    case "CONTEXTO_INVALIDO":
      return "Alguno de los datos ya no está vigente (sección, vínculo, zona o versión). Vuelve a elegirlo de la lista.";
    case "CONFLICTO_IDEMPOTENCIA":
      return "Esta captura ya se había enviado con datos distintos. Consulta su acuse antes de continuar.";
    case "CONFLICTO_VERSION":
      return "Alguien más cambió este registro. Recarga la lista y vuelve a intentar.";
    case "VINCULO_INACTIVO":
      return "Ese promotor no está disponible. Elige otro para continuar.";
    case "LIMITE":
      return "Se alcanzó un límite permitido. Avisa a tu coordinación.";
    case "FOTO_RECHAZADA":
      return "La foto no fue aceptada por el servidor. Toma otra e inténtalo de nuevo.";
    // Red / tiempo / servidor ocupado: NUNCA se afirma que algo quedó guardado.
    // Eso sólo lo puede decir la cola local cuando IndexedDB lo confirmó.
    case "ERROR_TRANSITORIO":
      return escribiendo
        ? "El servidor está ocupado y no confirmó la recepción. No sabemos si la recibió: se consultará el acuse con el mismo identificador antes de volver a enviar."
        : "El servidor está ocupado y no pudimos consultar. Vuelve a intentar en un momento.";
    case "RED":
      return escribiendo
        ? "Se perdió la señal durante el envío y no llegó confirmación. No sabemos si el servidor la recibió: se consultará el acuse con el mismo identificador cuando vuelva la conexión."
        : "Sin señal. No pudimos consultar al servidor; vuelve a intentar cuando tengas conexión.";
    case "TIEMPO_AGOTADO":
      return escribiendo
        ? "El servidor tardó demasiado y no confirmó la recepción. No sabemos si la recibió: se consultará el acuse con el mismo identificador antes de volver a enviar."
        : "La conexión tardó demasiado al consultar. Puedes volver a intentar.";
    case "ESQUEMA_NO_EXPUESTO":
    case "RPC_INEXISTENTE":
      return "Esta aplicación no está configurada correctamente. Avisa a tu coordinación.";
    case "RESPUESTA_INVALIDA":
      return escribiendo
        ? "El servidor respondió algo inesperado y no se tomó como confirmación. Se consultará el acuse con el mismo identificador antes de volver a enviar."
        : "El servidor respondió algo inesperado al consultar. Puedes volver a intentar.";
    case "DESCONOCIDO":
      return escribiendo
        ? "Ocurrió un error durante el envío y no hay confirmación. Se consultará el acuse antes de volver a enviar; si continúa, avisa a tu coordinación."
        : "Ocurrió un error al consultar. Puedes volver a intentar; si continúa, avisa a tu coordinación.";
  }
}

// ------------------------------------------------------------------
// Traducción de lo que entrega supabase-js
// ------------------------------------------------------------------

/** Forma mínima del `error` de supabase-js / PostgREST. */
export type ErrorPostgrest = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

const CODIGOS_PUBLIC = new Set<CodigoApi>([
  "NO_AUTORIZADO",
  "CONTRATO_INVALIDO",
  "CONTEXTO_INVALIDO",
  "CONFLICTO_IDEMPOTENCIA",
  "CONFLICTO_VERSION",
  "VINCULO_INACTIVO",
  "LIMITE",
  "FOTO_RECHAZADA",
  "ERROR_TRANSITORIO",
]);

/** `{ ok:false, codigo, detalle? }` de `comun.error` → ErrorApi. */
export function desdeErrorPublic(rpc: string, cuerpo: { codigo?: unknown; detalle?: unknown }): ErrorApi {
  const codigo = typeof cuerpo.codigo === "string" ? cuerpo.codigo : "";
  const detalle = typeof cuerpo.detalle === "string" ? cuerpo.detalle : null;
  if (CODIGOS_PUBLIC.has(codigo as CodigoApi)) return new ErrorApi(rpc, codigo as CodigoApi, detalle);
  return new ErrorApi(rpc, "DESCONOCIDO", codigo || null);
}

const SQLSTATE: Record<string, CodigoApi> = {
  "42501": "NO_AUTORIZADO",
  DF001: "CONTRATO_INVALIDO",
  DF002: "CONTEXTO_INVALIDO",
  DF003: "CONFLICTO_IDEMPOTENCIA",
  DF009: "ERROR_TRANSITORIO",
};

/** `error` de PostgREST (excepción SQL o fallo de la pasarela) → ErrorApi. */
export function desdeErrorPostgrest(rpc: string, error: ErrorPostgrest): ErrorApi {
  const code = (error.code ?? "").trim();
  const message = (error.message ?? "").trim();

  // supabase-js no lanza cuando `fetch` falla: devuelve el fallo como `error`
  // sin SQLSTATE y con el mensaje del navegador. Es red, no un código raro.
  if (!code && /fetch failed|Failed to fetch|NetworkError|Load failed|network/i.test(message)) {
    return new ErrorApi(rpc, "RED", null, null);
  }
  if (!code && /abort|timeout|timed out/i.test(message)) return new ErrorApi(rpc, "TIEMPO_AGOTADO", null, null);

  const porSqlstate = SQLSTATE[code];
  if (porSqlstate) {
    // 'CONTRATO_INVALIDO: hasta 100 ids' → detalle 'hasta 100 ids'
    const sep = message.indexOf(":");
    const detalle = sep >= 0 ? message.slice(sep + 1).trim() : null;
    return new ErrorApi(rpc, porSqlstate, detalle || null, code);
  }

  // PostgREST: esquema no expuesto en la Data API / función inexistente.
  if (code === "PGRST106") return new ErrorApi(rpc, "ESQUEMA_NO_EXPUESTO", null, code);
  if (code === "PGRST202" || code === "42883") return new ErrorApi(rpc, "RPC_INEXISTENTE", null, code);
  // PostgREST: JWT inválido/expirado.
  if (code === "PGRST301" || code === "PGRST302" || code === "PGRST303") return new ErrorApi(rpc, "SIN_SESION", null, code);
  // Postgres sin privilegio EXECUTE sobre la función (grant faltante).
  if (code === "42501") return new ErrorApi(rpc, "NO_AUTORIZADO", null, code);
  // Errores 5xx que PostgREST entrega con code numérico tipo '500' o vacío.
  if (/^5\d\d$/.test(code)) return new ErrorApi(rpc, "ERROR_TRANSITORIO", null, code);

  return new ErrorApi(rpc, "DESCONOCIDO", message ? message.slice(0, 120) : null, code || null);
}

/** Excepción de red/timeout lanzada por `fetch` → ErrorApi. */
export function desdeExcepcion(rpc: string, error: unknown): ErrorApi {
  if (error instanceof ErrorApi) return error;
  const nombre = (error as { name?: unknown } | null)?.name;
  const mensaje = String((error as { message?: unknown } | null)?.message ?? "");
  if (nombre === "RequestTimeoutError" || nombre === "AbortError" || nombre === "TimeoutError") {
    return new ErrorApi(rpc, "TIEMPO_AGOTADO");
  }
  if (nombre === "TypeError" || /fetch failed|Failed to fetch|NetworkError|Load failed/i.test(mensaje)) {
    return new ErrorApi(rpc, "RED");
  }
  return new ErrorApi(rpc, "DESCONOCIDO", mensaje ? mensaje.slice(0, 120) : null);
}
