import type { Accion, AlcanceTipo, Inicio, Modulo, Permiso } from "@/lib/api/tipos";
import { ALMOLOYA } from "@/lib/territorio/almoloya";

/**
 * Lo que la interfaz puede mostrar se deriva SÓLO de `captura_inicio.permisos`.
 * Nada aquí es una barrera de seguridad —esa la pone el servidor en cada RPC—;
 * es la regla que evita ofrecerle a una persona un botón que le va a fallar.
 *
 * Modelo instalado (comun.permiso_cuenta):
 *   modulo        PROMOCION | DEFENSA
 *   accion        CAPTURAR | CONSULTAR
 *   alcance_tipo  ENTIDAD | MUNICIPIO | DISTRITO_LOCAL
 *   alcance_ref   null (ENTIDAD) · clave de municipio · número de distrito local
 */

export function tienePermiso(permisos: Permiso[], modulo: Modulo, accion: Accion): boolean {
  return permisos.some((p) => p.modulo === modulo && p.accion === accion);
}

/** Puede entrar al módulo con cualquiera de las dos acciones. */
export function moduloVisible(permisos: Permiso[], modulo: Modulo): boolean {
  return permisos.some((p) => p.modulo === modulo);
}

export type Ambito = { tipo: AlcanceTipo; ref: number | null; entidad: number };

/** Ámbitos distintos (sin repetir) en los que la cuenta tiene `accion` en `modulo`. */
export function ambitosDe(permisos: Permiso[], modulo: Modulo, accion?: Accion): Ambito[] {
  const vistos = new Set<string>();
  const salida: Ambito[] = [];
  for (const p of permisos) {
    if (p.modulo !== modulo) continue;
    if (accion && p.accion !== accion) continue;
    const llave = `${p.alcance_tipo}:${p.alcance_ref ?? "∅"}:${p.entidad}`;
    if (vistos.has(llave)) continue;
    vistos.add(llave);
    salida.push({ tipo: p.alcance_tipo, ref: p.alcance_ref, entidad: p.entidad });
  }
  return salida.sort((a, b) => orden(a.tipo) - orden(b.tipo) || (a.ref ?? -1) - (b.ref ?? -1));
}

function orden(tipo: AlcanceTipo): number {
  return tipo === "ENTIDAD" ? 0 : tipo === "MUNICIPIO" ? 1 : 2;
}

export function describirAmbito(a: Ambito): string {
  switch (a.tipo) {
    case "ENTIDAD":
      return "Toda la entidad";
    case "MUNICIPIO":
      if (a.entidad === ALMOLOYA.entidad && a.ref === ALMOLOYA.municipio) return ALMOLOYA.nombre;
      return `Municipio ${a.ref ?? "?"}`;
    case "DISTRITO_LOCAL":
      return `Distrito local ${a.ref ?? "?"}`;
  }
}

// ------------------------------------------------------------------
// Menú principal
// ------------------------------------------------------------------

export type OpcionMenu = {
  id: "promocion" | "defensa" | "pendientes" | "vinculos";
  titulo: string;
  descripcion: string;
  href: string;
  /** Falso cuando la cuenta sólo puede CONSULTAR en ese módulo. */
  puedeCapturar: boolean;
};

/**
 * Opciones que se muestran. Si la cuenta no tiene ningún permiso vigente, la
 * lista queda vacía y la pantalla lo dice en vez de mostrar botones muertos.
 * `vinculos` y `pendientes` existen en cuanto hay un módulo con CAPTURAR: los
 * vínculos son de la cuenta (no del módulo) y los pendientes viven en el
 * teléfono.
 */
export function opcionesMenu(inicio: Inicio): OpcionMenu[] {
  const permisos = inicio.permisos;
  const opciones: OpcionMenu[] = [];

  if (moduloVisible(permisos, "PROMOCION")) {
    opciones.push({
      id: "promocion",
      titulo: "Promoción del voto",
      descripcion: "Enlaces, RFV y familiares por sección.",
      href: "/promocion",
      puedeCapturar: tienePermiso(permisos, "PROMOCION", "CAPTURAR"),
    });
  }
  if (moduloVisible(permisos, "DEFENSA")) {
    opciones.push({
      id: "defensa",
      titulo: "Defensa del voto",
      descripcion: "Representantes generales (RG) y de casilla (RC).",
      href: "/defensa",
      puedeCapturar: tienePermiso(permisos, "DEFENSA", "CAPTURAR"),
    });
  }

  const capturaEnAlgo = tienePermiso(permisos, "PROMOCION", "CAPTURAR") || tienePermiso(permisos, "DEFENSA", "CAPTURAR");
  if (capturaEnAlgo) {
    opciones.push({
      id: "vinculos",
      titulo: "Promotores",
      descripcion: "Consulta y alta de promotores.",
      href: "/vinculos",
      puedeCapturar: true,
    });
    opciones.push({
      id: "pendientes",
      titulo: "Pendientes de este teléfono",
      descripcion: "Capturas guardadas aquí que aún no tienen acuse del servidor.",
      href: "/pendientes",
      puedeCapturar: true,
    });
  }
  return opciones;
}

// ------------------------------------------------------------------
// Plantilla de Promoción (37 posiciones) — leída, nunca codificada
// ------------------------------------------------------------------

export type GrupoPlantilla = {
  grupo: number | null;
  titulo: string;
  posiciones: Inicio["promocion"]["posiciones"] extends (infer P)[] | null ? P[] : never;
};

/**
 * Agrupa `promocion.posiciones` para pintarla. No conoce el número 37 ni los
 * roles: lo que llegue se muestra; si la plantilla cambia, la pantalla cambia.
 */
export function agruparPlantilla(inicio: Inicio): GrupoPlantilla[] {
  const posiciones = inicio.promocion.posiciones ?? [];
  const porGrupo = new Map<number | null, GrupoPlantilla>();
  for (const p of posiciones) {
    const llave = p.grupo;
    if (!porGrupo.has(llave)) {
      porGrupo.set(llave, {
        grupo: llave,
        titulo: llave === null ? "Sin grupo" : `Grupo ${llave}`,
        posiciones: [],
      });
    }
    porGrupo.get(llave)!.posiciones.push(p);
  }
  return [...porGrupo.values()].sort((a, b) => (a.grupo ?? -1) - (b.grupo ?? -1));
}
