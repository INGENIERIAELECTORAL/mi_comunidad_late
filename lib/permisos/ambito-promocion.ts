import type { Accion, Inicio } from "@/lib/api/tipos";
import { ALMOLOYA, permisoCubreAlmoloya } from "@/lib/territorio/almoloya";

/** El servidor vuelve a verificar el ámbito en cada consulta y captura. */
export function tieneAmbitoPromocion(inicio: Inicio, accion?: Accion): boolean {
  return (!inicio.territorio.activa || inicio.territorio.activa.entidad === ALMOLOYA.entidad)
    && inicio.permisos.some((p) => p.modulo === "PROMOCION" && (!accion || p.accion === accion) && permisoCubreAlmoloya(p));
}
