/**
 * Entrada controlada de campo.
 *
 * Funciones puras: normalizan lo que el capturista teclea o pega ANTES de que
 * llegue al estado del formulario. Sin DOM y sin React, para poder probarlas.
 *
 * Dos criterios gobiernan todo lo de aquí:
 *
 *  1. **Sólo se controlan los campos con formato conocido y estable**: teléfono,
 *     CURP, Clave de Elector y código postal. Sección, número exterior y número
 *     interior NO se tocan — en campo aparecen «S/N», «12-A», «KM 4.5» y
 *     secciones que no son sólo dígitos. Imponerles una regla rígida bloquearía
 *     capturas legítimas, que es peor que un dato con formato irregular.
 *
 *  2. **Nunca se pierde lo que la persona quiso escribir.** Se limpia lo que
 *     sobra (espacios, guiones, paréntesis) y se recorta al máximo, pero no se
 *     rechaza la pulsación: un campo que "no deja escribir" se percibe como
 *     roto y el capturista abandona.
 */

export type TipoEntrada = "texto" | "telefono" | "curp" | "clave_elector" | "codigo_postal";

export type ReglaEntrada = {
  /** Longitud exacta esperada. `null` = sin longitud fija. */
  longitud: number | null;
  inputMode: "text" | "numeric" | "tel";
  /** Convierte lo tecleado o pegado en el valor que se guarda. */
  normaliza: (raw: string) => string;
};

const soloDigitos = (raw: string) => raw.replace(/\D+/g, "");
const soloAlfanumMayus = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]+/g, "");

export const REGLAS: Record<TipoEntrada, ReglaEntrada> = {
  texto: {
    longitud: null,
    inputMode: "text",
    normaliza: (raw) => raw,
  },
  telefono: {
    longitud: 10,
    // `tel` abre el teclado numérico y además ofrece el autocompletado de
    // teléfono del sistema, que en campo se usa constantemente.
    inputMode: "tel",
    normaliza: (raw) => soloDigitos(raw).slice(0, 10),
  },
  curp: {
    longitud: 18,
    inputMode: "text",
    normaliza: (raw) => soloAlfanumMayus(raw).slice(0, 18),
  },
  clave_elector: {
    longitud: 18,
    inputMode: "text",
    normaliza: (raw) => soloAlfanumMayus(raw).slice(0, 18),
  },
  codigo_postal: {
    longitud: 5,
    inputMode: "numeric",
    normaliza: (raw) => soloDigitos(raw).slice(0, 5),
  },
};

export function normalizarEntrada(tipo: TipoEntrada, raw: string): string {
  return REGLAS[tipo].normaliza(raw);
}

export type ProgresoEntrada = { texto: string; completo: boolean } | null;

/**
 * Progreso discreto tipo `15/18`.
 *
 * Sólo aparece cuando hay algo escrito: un `0/18` permanente en cinco campos
 * convierte el formulario en un tablero de contadores y estorba más de lo que
 * ayuda.
 */
export function progresoEntrada(tipo: TipoEntrada, valor: string): ProgresoEntrada {
  const { longitud } = REGLAS[tipo];
  if (longitud === null) return null;
  if (valor.length === 0) return null;
  return { texto: `${valor.length}/${longitud}`, completo: valor.length === longitud };
}

/**
 * El atributo `maxlength` del HTML NO sirve para estos campos y ponerlo sería un
 * error sutil: el navegador recorta ANTES de que podamos normalizar.
 *
 * Pegar «81 1234 5678» (12 caracteres) en un campo con `maxlength=10` deja
 * «81 1234 56», que al limpiar separadores queda en «81123456»: ocho dígitos y
 * un teléfono equivocado, sin que nadie note nada.
 *
 * Por eso el recorte lo hace siempre el normalizador, que trabaja sobre el
 * texto ya limpio. Para los campos sin formato fijo sí se respeta el máximo que
 * pida la pantalla.
 */
export function maxLengthHtml(tipo: TipoEntrada, maxLengthPedido?: number): number | undefined {
  return REGLAS[tipo].longitud === null ? maxLengthPedido : undefined;
}
