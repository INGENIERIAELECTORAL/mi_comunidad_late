/**
 * Reconocimiento del aviso de privacidad por la persona capturista, por
 * usuario y por teléfono. Guarda SÓLO la versión del aviso y la fecha (ningún
 * dato personal) en localStorage, para no volver a pedirlo en cada captura.
 * No sustituye el consentimiento de la persona capturada: ése se marca en
 * cada captura con fotografía y viaja con ella (`consentimiento`).
 */
export const VERSION_AVISO = "borrador-2026-10-E";

const clave = (userId: string) => `ldp:aviso:${userId}`;

type Almacen = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

function almacen(): Almacen | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function avisoReconocido(userId: string, store: Almacen | null = almacen()): boolean {
  if (!store) return false;
  try {
    const v = JSON.parse(store.getItem(clave(userId)) ?? "null") as { version?: unknown } | null;
    return v?.version === VERSION_AVISO;
  } catch {
    return false;
  }
}

export function reconocerAviso(userId: string, store: Almacen | null = almacen()): boolean {
  if (!store) return false;
  try {
    store.setItem(clave(userId), JSON.stringify({ version: VERSION_AVISO, en: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

export function olvidarReconocimiento(userId: string, store: Almacen | null = almacen()) {
  try {
    store?.removeItem(clave(userId));
  } catch {
    /* nada */
  }
}
