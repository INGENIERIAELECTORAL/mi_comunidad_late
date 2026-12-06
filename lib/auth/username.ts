/**
 * Adaptador `Usuario` → email técnico (hallazgo F-01).
 *
 * El contrato de pantalla es `Usuario / Contraseña / Entrar`. Al capturista NO
 * se le pide un correo: en campo mucha gente no tiene uno, no lo recuerda o lo
 * escribe mal, y eso se traduce en llamadas a la coordinación.
 *
 * Supabase Auth sí usa email/contraseña internamente. Este módulo desacopla
 * presentación e identidad técnica SIN un SELECT extra a una tabla de perfiles:
 * la conversión es una función pura y determinista, no una consulta.
 *
 * El dominio técnico es CONFIGURACIÓN, no un valor inventado en el código:
 * llega por `NEXT_PUBLIC_AUTH_USERNAME_DOMAIN`. Es público por definición
 * (viaja al navegador) y NO es un secreto: sólo compone una dirección.
 * El repositorio no lleva ningún dominio productivo real.
 */

/**
 * Charset deliberadamente estrecho: lo que un capturista puede teclear sin
 * error. Mínimo 3 y máximo 64 caracteres; ni empieza ni termina en separador.
 * Un usuario de un solo carácter se rechaza a propósito: en campo se confunde
 * con una pulsación accidental y produce intentos de entrada fantasma.
 */
const USUARIO_PATTERN = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;

/** Forma mínima de dominio. No valida existencia: eso es un gate administrativo. */
const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

export type UsernameRejection =
  | "USUARIO_VACIO"
  | "USUARIO_INVALIDO"
  | "DOMINIO_NO_CONFIGURADO"
  | "DOMINIO_INVALIDO";

export type UsernameResolution =
  | { ok: true; email: string; usuario: string; via: "USUARIO" | "CORREO_DIRECTO" }
  | { ok: false; reason: UsernameRejection };

/**
 * Normalización documentada y estable:
 * 1. se recortan los extremos y se elimina TODO espacio interior (el teclado
 *    móvil inserta uno tras el autocompletado con muchísima frecuencia);
 * 2. se pasa a minúsculas;
 * 3. si ya trae `@`, se respeta tal cual como correo — así las cuentas
 *    administrativas o de coordinación siguen entrando por la misma pantalla
 *    sin necesidad de una segunda interfaz;
 * 4. si no, se compone `usuario@dominio` con el dominio configurado.
 */
export function normalizeUsuario(raw: string): string {
  return raw.replace(/\s+/g, "").toLowerCase();
}

export function resolveLoginEmail(raw: string, domain: string | undefined): UsernameResolution {
  const usuario = normalizeUsuario(raw);
  if (usuario === "") return { ok: false, reason: "USUARIO_VACIO" };

  if (usuario.includes("@")) {
    const [local, ...rest] = usuario.split("@");
    const host = rest.join("@");
    if (!local || rest.length !== 1 || !DOMAIN_PATTERN.test(host)) {
      return { ok: false, reason: "USUARIO_INVALIDO" };
    }
    return { ok: true, email: usuario, usuario, via: "CORREO_DIRECTO" };
  }

  if (!USUARIO_PATTERN.test(usuario)) return { ok: false, reason: "USUARIO_INVALIDO" };

  const configured = (domain ?? "").trim().toLowerCase().replace(/^@/, "");
  // Gate administrativo, no un valor a adivinar: sin dominio configurado la
  // aplicación lo dice claramente en lugar de inventar uno productivo.
  if (configured === "") return { ok: false, reason: "DOMINIO_NO_CONFIGURADO" };
  if (!DOMAIN_PATTERN.test(configured)) return { ok: false, reason: "DOMINIO_INVALIDO" };

  return { ok: true, email: `${usuario}@${configured}`, usuario, via: "USUARIO" };
}

/**
 * Mensajes para el capturista: sin códigos, sin jerga y sin revelar si el
 * usuario existe (eso sería enumeración de cuentas).
 */
export function usernameMessage(reason: UsernameRejection): string {
  switch (reason) {
    case "USUARIO_VACIO":
      return "Escribe tu usuario.";
    case "USUARIO_INVALIDO":
      return "Ese usuario no tiene un formato válido. Revísalo o pide ayuda a tu coordinación.";
    case "DOMINIO_NO_CONFIGURADO":
    case "DOMINIO_INVALIDO":
      return "Esta aplicación todavía no está configurada para entrar con usuario. Avisa a tu coordinación.";
  }
}
