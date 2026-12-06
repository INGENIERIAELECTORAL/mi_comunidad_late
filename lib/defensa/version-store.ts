import { catalogoVersion } from "@/lib/api/defensa";
import type { PuertoRpc } from "@/lib/api/transporte";
import type { CatalogoVersionDefensa } from "@/lib/schemas/defensa";

/**
 * Versión organizativa activa y reglas de cupo (`get_catalogo_version`), en
 * memoria por sesión, con generación para descartar respuestas tardías de
 * otra cuenta. Se vuelve a pedir al abrir cada pantalla de Defensa (es barata)
 * y antes de guardar una captura para comprobar la vigencia del contexto.
 *
 * Aislamiento entre cuentas: la generación avanza en `SIGNED_OUT`/salir Y
 * también en cuanto se pide la versión para un `userId` distinto del que la
 * tenía o la estaba pidiendo (una sesión puede cambiar de usuario sin que
 * llegue `SIGNED_OUT`). Una respuesta de una generación anterior nunca se
 * guarda ni se entrega: su promesa se rechaza con SESION_CAMBIADA.
 */
let actual: { userId: string; catalogo: CatalogoVersionDefensa; en: number } | null = null;
let generacion = 0;
let enVuelo: { gen: number; userId: string; promesa: Promise<CatalogoVersionDefensa> } | null = null;

export class SesionCambiadaError extends Error {
  override readonly name = "SesionCambiadaError";
  constructor() {
    super("SESION_CAMBIADA");
  }
}

export function versionDefensaActual(userId: string): CatalogoVersionDefensa | null {
  return actual && actual.userId === userId ? actual.catalogo : null;
}

export function limpiarVersionDefensa() {
  generacion += 1;
  actual = null;
  enVuelo = null;
}

/** Si lo guardado o lo que está en vuelo pertenece a otra cuenta, se invalida todo antes de seguir. */
function asegurarUsuario(userId: string) {
  if ((actual && actual.userId !== userId) || (enVuelo && enVuelo.userId !== userId)) limpiarVersionDefensa();
}

export function cargarVersionDefensa(puerto: PuertoRpc, userId: string, maxEdadMs = 60_000): Promise<CatalogoVersionDefensa> {
  asegurarUsuario(userId);
  if (actual && actual.userId === userId && Date.now() - actual.en < maxEdadMs) return Promise.resolve(actual.catalogo);
  if (enVuelo && enVuelo.gen === generacion && enVuelo.userId === userId) return enVuelo.promesa;
  const gen = generacion;
  const promesa = catalogoVersion(puerto).then(
    (c) => {
      if (gen !== generacion) throw new SesionCambiadaError();
      actual = { userId, catalogo: c as CatalogoVersionDefensa, en: Date.now() };
      return actual.catalogo;
    },
    (e: unknown) => {
      if (gen !== generacion) throw new SesionCambiadaError();
      throw e;
    },
  );
  enVuelo = { gen, userId, promesa };
  promesa
    .finally(() => {
      if (enVuelo?.gen === gen && enVuelo.userId === userId) enVuelo = null;
    })
    .catch(() => undefined);
  return promesa;
}
