import type { Page } from "@playwright/test";
import { VERSION_AVISO } from "../../lib/privacidad/reconocimiento";

/**
 * Simula una persona capturista que ya leyó el aviso de privacidad en este
 * teléfono (Entrega E). Las pruebas de A–D ejercitan la captura, no el aviso;
 * la puerta del aviso se prueba en `entrega-e.spec.ts`.
 */
export async function avisoYaLeido(page: Page, userId = "00000000-0000-4000-8000-0000000000u1") {
  await page.addInitScript(
    ({ clave, valor }) => {
      try {
        localStorage.setItem(clave, valor);
      } catch {
        /* sin almacén */
      }
    },
    { clave: `ldp:aviso:${userId}`, valor: JSON.stringify({ version: VERSION_AVISO, en: "2026-01-01T00:00:00.000Z" }) },
  );
}
