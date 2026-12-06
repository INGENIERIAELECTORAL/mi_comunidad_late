"use client";

export type FieldErrors = Record<string, string>;

export function errorsFromIssues(issues: Array<{ path: string; message: string }>): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path === "" ? "_form" : issue.path;
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

/**
 * Lleva el foco al primer campo con error (hallazgo MEDIO M-12).
 * Sin esto, en un teléfono el error puede quedar fuera de pantalla y el
 * capturista sólo ve que "no pasa nada" al tocar Guardar.
 */
export function focusFirstError(errors: FieldErrors, order: readonly string[]): void {
  const target = order.find((name) => errors[name]) ?? Object.keys(errors)[0];
  if (!target) return;
  if (typeof document === "undefined") return;
  const element = document.querySelector<HTMLElement>(`[name="${CSS.escape(target)}"]`);
  if (element) {
    element.focus({ preventScroll: false });
    element.scrollIntoView({ block: "center", behavior: "auto" });
    return;
  }
  document.querySelector<HTMLElement>("[data-resumen-errores]")?.focus();
}

/** Mensajes en lenguaje humano: nunca códigos HTTP, JWT ni UUID en pantalla. */
export function humanMessage(code: string | undefined): string {
  switch (code) {
    case undefined:
      return "";
    case "NETWORK":
    case "NO_SESSION":
      return "Sin conexión. La captura está guardada en el teléfono y se enviará sola.";
    case "TIMEOUT":
      return "El envío tardó demasiado. Se volverá a intentar automáticamente.";
    case "AUTH_REQUIRED":
      return "Vuelve a iniciar sesión para enviar lo que está pendiente.";
    case "429":
      return "Hay mucho tráfico ahora mismo. Se reintentará en unos segundos.";
    case "422":
    case "400":
      return "Falta corregir algún dato de esta captura.";
    case "413":
      return "La captura es demasiado grande. Revisa las observaciones.";
    case "403":
      return "Tu usuario no tiene permiso para enviar capturas.";
    default:
      if (code.startsWith("ACK_")) return "El envío no se pudo confirmar. Se reintentará automáticamente.";
      if (/^5\d\d$/.test(code)) return "El servidor no está disponible. Se reintentará automáticamente.";
      return "Pendiente de enviar. Se reintentará automáticamente.";
  }
}
