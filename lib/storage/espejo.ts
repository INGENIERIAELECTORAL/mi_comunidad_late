import type { ContextoCaptura } from "@/lib/captura/contexto";

/**
 * ESPEJO SÍNCRONO DEL BORRADOR (corrección B-4).
 *
 * El autoguardado en IndexedDB espera 800 ms y es asíncrono. Si la persona
 * teclea y sale de la pantalla en ese hueco (toca «Atrás», cambia de
 * modalidad, recarga, el sistema mata la pestaña), una escritura iniciada en
 * `pagehide` puede no llegar a completarse. Este espejo escribe en
 * `sessionStorage` de forma SÍNCRONA en cada cambio: cuesta microsegundos y
 * sobrevive a la navegación dentro de la pestaña y a la recarga.
 *
 * Al abrir la pantalla, si el espejo es más reciente que el borrador de
 * IndexedDB (mismo captura_id), se restaura desde el espejo y se vuelve a
 * persistir en IndexedDB. Es un complemento del borrador durable, no un
 * sustituto: el espejo muere con la pestaña y nunca contiene la cola.
 *
 * Aislado por usuario y modalidad. Se borra al guardar la captura.
 */
export type EspejoBorrador = {
  captura_id: string;
  formData: unknown;
  contexto: ContextoCaptura | null;
  /** Milisegundos desde época, del último cambio. */
  en: number;
};

const clave = (userId: string, mode: string) => `ldp:espejo:${userId}:${mode}`;

export type AlmacenEspejo = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

function almacen(): AlmacenEspejo | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function espejoGuardar(userId: string, mode: string, espejo: EspejoBorrador, store: AlmacenEspejo | null = almacen()): boolean {
  if (!store) return false;
  try {
    store.setItem(clave(userId, mode), JSON.stringify(espejo));
    return true;
  } catch {
    return false;
  }
}

export function espejoLeer(userId: string, mode: string, store: AlmacenEspejo | null = almacen()): EspejoBorrador | null {
  if (!store) return null;
  try {
    const crudo = store.getItem(clave(userId, mode));
    if (!crudo) return null;
    const v = JSON.parse(crudo) as Partial<EspejoBorrador>;
    if (typeof v.captura_id !== "string" || typeof v.en !== "number" || !v.formData || typeof v.formData !== "object") return null;
    return { captura_id: v.captura_id, formData: v.formData, contexto: (v.contexto as ContextoCaptura | null) ?? null, en: v.en };
  } catch {
    return null;
  }
}

export function espejoBorrar(userId: string, mode: string, store: AlmacenEspejo | null = almacen()) {
  try {
    store?.removeItem(clave(userId, mode));
  } catch {
    /* nada que borrar */
  }
}

/**
 * Retira TODOS los espejos de un usuario (las tres modalidades). Se usa al
 * cerrar sesión: antes, cada pantalla abierta ya volcó su borrador a IndexedDB
 * (`pagehide`/desmontaje), así que el espejo es una copia redundante que no
 * debe quedar legible en la pestaña para la siguiente cuenta.
 */
export function espejoBorrarUsuario(userId: string, store: AlmacenEspejo | null = almacen()): number {
  if (!store) return 0;
  const prefijo = `ldp:espejo:${userId}:`;
  const claves: string[] = [];
  try {
    const s = store as AlmacenEspejo & { length?: number; key?: (i: number) => string | null };
    if (typeof s.length === "number" && typeof s.key === "function") {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k && k.startsWith(prefijo)) claves.push(k);
      }
    } else {
      for (const mode of ["OCR", "MANUAL_COMPLETA", "MANUAL_BASICA"]) claves.push(`${prefijo}${mode}`);
    }
    for (const k of claves) store.removeItem(k);
  } catch {
    /* nada */
  }
  return claves.length;
}

/**
 * Decide con qué se arranca la pantalla: el borrador durable, el espejo, o
 * ninguno. El espejo gana sólo si habla del mismo captura_id (o no hay
 * borrador) y es más reciente que `updatedAt` del borrador.
 */
export function fusionarArranque(
  durable: { captura_id: string; formData: unknown; contexto: ContextoCaptura | null; updatedAt: string } | undefined,
  espejo: EspejoBorrador | null,
): { origen: "durable" | "espejo" | "nuevo"; captura_id: string | null; formData: unknown; contexto: ContextoCaptura | null; reescribir: boolean } {
  if (espejo && (!durable || espejo.captura_id === durable.captura_id)) {
    const durableEn = durable ? Date.parse(durable.updatedAt) : -1;
    if (espejo.en > durableEn) {
      return { origen: "espejo", captura_id: espejo.captura_id, formData: espejo.formData, contexto: espejo.contexto ?? durable?.contexto ?? null, reescribir: true };
    }
  }
  if (durable) return { origen: "durable", captura_id: durable.captura_id, formData: durable.formData, contexto: durable.contexto, reescribir: false };
  return { origen: "nuevo", captura_id: null, formData: null, contexto: null, reescribir: false };
}
