import type { Fila } from "@/scripts/integracion/comun";

/**
 * Veredicto final de `integracion:escritura`. El script sólo termina con éxito
 * (exit 0) si:
 *   · ninguna fila es FALLO;
 *   · ningún bloque OBLIGATORIO quedó OMITIDO, salvo que se haya desactivado
 *     expresamente con su bandera (`--sin-foto` → bloque 3, `--sin-defensa` →
 *     bloque 4). El bloque 2 (Promoción) no tiene bandera: siempre es obligatorio.
 * Una omisión por dependencia (p. ej. «depende del vínculo») o por falta de
 * datos del ámbito NO es un éxito: es la señal de que la integración no se
 * ejecutó completa.
 */
export type Bloque = "2" | "3" | "4";
export type Banderas = { sinFoto: boolean; sinDefensa: boolean };

export const BLOQUES_OBLIGATORIOS: Record<Bloque, string> = { "2": "Captura Promoción (reenvío idéntico y acuse)", "3": "Fotografía privada (solicitar, subir, 409, confirmar, acuse)", "4": "Defensa (recibir_captura, REPETIDA, estado_capturas)" };

export function bloqueDe(paso: string): Bloque | null {
  const m = /^([234]) /.exec(paso);
  return m ? (m[1] as Bloque) : null;
}

export function desactivadoPorBandera(bloque: Bloque, b: Banderas): boolean {
  return (bloque === "3" && b.sinFoto) || (bloque === "4" && b.sinDefensa);
}

export type Veredicto = { exito: boolean; motivos: string[] };

export function evaluarVeredicto(filas: readonly Fila[], banderas: Banderas): Veredicto {
  const motivos: string[] = [];
  const fallos = filas.filter((f) => f.resultado === "FALLO");
  for (const f of fallos) motivos.push(`FALLO en «${f.paso}» (${f.rpc}): ${f.detalle}`);
  for (const f of filas.filter((x) => x.resultado === "OMITIDO")) {
    const b = bloqueDe(f.paso);
    if (!b) continue;
    if (desactivadoPorBandera(b, banderas)) continue;
    motivos.push(`Bloque obligatorio ${b} «${BLOQUES_OBLIGATORIOS[b]}» quedó OMITIDO sin bandera que lo desactive: ${f.detalle}`);
  }
  // Un bloque obligatorio del que no quedó NI UNA fila tampoco se ejecutó.
  for (const b of Object.keys(BLOQUES_OBLIGATORIOS) as Bloque[]) {
    if (desactivadoPorBandera(b, banderas)) continue;
    if (!filas.some((f) => bloqueDe(f.paso) === b)) motivos.push(`Bloque obligatorio ${b} «${BLOQUES_OBLIGATORIOS[b]}» no dejó ninguna fila: no se ejecutó.`);
  }
  return { exito: motivos.length === 0, motivos };
}
