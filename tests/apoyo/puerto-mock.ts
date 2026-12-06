import type { PuertoRpc, Esquema, ResultadoCrudo } from "@/lib/api/transporte";

/**
 * Puerto de transporte para pruebas: responde con cuerpos MOCK etiquetados y
 * registra cada llamada (esquema, nombre, args) para comprobar que la app pide
 * exactamente la RPC y los argumentos del contrato.
 */
export type Llamada = { esquema: Esquema; nombre: string; args: Record<string, unknown>; timeoutMs: number };

export function puertoMock(
  respuestas: Record<string, ResultadoCrudo | (() => Promise<ResultadoCrudo>)>,
  opciones: { sesion?: boolean } = {},
): PuertoRpc & { llamadas: Llamada[] } {
  const llamadas: Llamada[] = [];
  return {
    llamadas,
    async haySesion() {
      return opciones.sesion ?? true;
    },
    async llamar(esquema, nombre, args, timeoutMs) {
      llamadas.push({ esquema, nombre, args, timeoutMs });
      const r = respuestas[`${esquema}.${nombre}`];
      if (!r) throw new Error(`MOCK sin respuesta para ${esquema}.${nombre}`);
      return typeof r === "function" ? r() : r;
    },
  };
}
