/**
 * Validación de alta/edición de vínculo, calcada del SQL instalado de
 * `public.captura_vinculo_guardar`:
 *
 *   comun.normalizar_nombre(p):  upper(btrim, espacios colapsados);
 *                                debe cumplir ^[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ .'-]*$ y 3..160
 *   comun.normalizar_telefono(p): quita [\s().-]; debe cumplir ^\+?[0-9]{10,15}$
 *
 * Ambos son OBLIGATORIOS: si cualquiera normaliza a NULL el servidor responde
 * CONTRATO_INVALIDO. Por eso aquí el teléfono no es opcional y nunca se envía
 * `null`. Se envían los valores ya normalizados, para que lo que la persona
 * ve en pantalla sea exactamente lo que queda en el catálogo.
 */
export const NOMBRE_VINCULO_PATTERN = /^[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ .'-]*$/;
export const TELEFONO_VINCULO_PATTERN = /^\+?[0-9]{10,15}$/;

export function normalizarNombreVinculo(raw: string): string | null {
  const n = raw.replace(/\s+/g, " ").trim().toUpperCase();
  return NOMBRE_VINCULO_PATTERN.test(n) && n.length >= 3 && n.length <= 160 ? n : null;
}

export function normalizarTelefonoVinculo(raw: string): string | null {
  const t = raw.trim().replace(/[\s().-]/g, "");
  return TELEFONO_VINCULO_PATTERN.test(t) ? t : null;
}

export type VinculoValidado = { ok: true; nombre: string; telefono: string } | { ok: false; errores: { nombre?: string; telefono?: string } };

export function validarVinculo(nombreRaw: string, telefonoRaw: string): VinculoValidado {
  const nombre = normalizarNombreVinculo(nombreRaw);
  const telefono = normalizarTelefonoVinculo(telefonoRaw);
  if (nombre && telefono) return { ok: true, nombre, telefono };
  const errores: { nombre?: string; telefono?: string } = {};
  if (!nombre) {
    errores.nombre =
      nombreRaw.trim() === ""
        ? "Escribe el nombre del vínculo."
        : "El nombre sólo admite letras, espacios, punto, apóstrofo y guion (3 a 160 caracteres), sin números.";
  }
  if (!telefono) {
    errores.telefono = telefonoRaw.trim() === "" ? "El teléfono es obligatorio para dar de alta un vínculo." : "Escribe un teléfono de 10 dígitos (hasta 15 con lada internacional).";
  }
  return { ok: false, errores };
}
