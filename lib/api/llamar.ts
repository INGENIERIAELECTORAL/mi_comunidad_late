import { ErrorApi, desdeErrorPostgrest, desdeErrorPublic, desdeExcepcion, type ContextoLlamada } from "@/lib/api/errores";
import type { PuertoRpc } from "@/lib/api/transporte";

/**
 * Núcleo de invocación. Separa las dos convenciones de respuesta del backend:
 *
 *  · `public.*`:  siempre un objeto; `ok:false` es error de negocio,
 *                 `ok:true` trae el cuerpo. Un `error` de PostgREST aquí es
 *                 fallo de pasarela (sesión, esquema, red), no de negocio.
 *  · `defensa_api.*`: objeto o ARREGLO; el error de negocio llega como
 *                 excepción SQL en `error.code` (DF001/DF002/DF003/42501).
 *
 * Nunca se concluye éxito a partir de un HTTP 200 solo: para `public` se
 * exige `ok === true`; para `defensa_api` se exige que el validador acepte el
 * cuerpo. Un cuerpo inesperado es `RESPUESTA_INVALIDA`, no un éxito.
 */

export type Validador<T> = (cuerpo: unknown) => T | null;

export async function llamarPublic<T>(
  puerto: PuertoRpc,
  nombre: string,
  args: Record<string, unknown>,
  timeoutMs: number,
  validar: Validador<T>,
  contexto: ContextoLlamada = "consulta",
): Promise<T> {
  const rpc = `public.${nombre}`;
  if (!(await puerto.haySesion())) throw new ErrorApi(rpc, "SIN_SESION", null, null, contexto);

  let crudo;
  try {
    crudo = await puerto.llamar("public", nombre, args, timeoutMs);
  } catch (error) {
    throw desdeExcepcion(rpc, error).conContexto(contexto);
  }
  if (crudo.error) throw desdeErrorPostgrest(rpc, crudo.error).conContexto(contexto);

  const cuerpo = crudo.data;
  if (!esObjeto(cuerpo) || typeof cuerpo.ok !== "boolean") throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", null, null, contexto);
  if (cuerpo.ok === false) throw desdeErrorPublic(rpc, cuerpo).conContexto(contexto);

  const valido = validar(cuerpo);
  if (valido === null) throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", null, null, contexto);
  return valido;
}

export async function llamarDefensa<T>(
  puerto: PuertoRpc,
  nombre: string,
  args: Record<string, unknown>,
  timeoutMs: number,
  validar: Validador<T>,
  contexto: ContextoLlamada = "consulta",
): Promise<T> {
  const rpc = `defensa_api.${nombre}`;
  if (!(await puerto.haySesion())) throw new ErrorApi(rpc, "SIN_SESION", null, null, contexto);

  let crudo;
  try {
    crudo = await puerto.llamar("defensa_api", nombre, args, timeoutMs);
  } catch (error) {
    throw desdeExcepcion(rpc, error).conContexto(contexto);
  }
  if (crudo.error) throw desdeErrorPostgrest(rpc, crudo.error).conContexto(contexto);

  const valido = validar(crudo.data);
  if (valido === null) throw new ErrorApi(rpc, "RESPUESTA_INVALIDA", null, null, contexto);
  return valido;
}

export function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}
