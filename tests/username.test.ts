import assert from "node:assert/strict";
import test from "node:test";
import { normalizeUsuario, resolveLoginEmail, usernameMessage } from "@/lib/auth/username";

/**
 * HALLAZGO F-01 — el capturista entra con `Usuario`, no con `Correo`.
 *
 * La conversión a la identidad técnica de Supabase es una función pura: no hay
 * SELECT de perfiles ni una llamada extra en el camino de entrada.
 */

const DOMINIO = "captura.ejemplo.mx";

test("un usuario simple se convierte en el email técnico configurado", () => {
  const resultado = resolveLoginEmail("jhortiales", DOMINIO);
  assert.equal(resultado.ok, true);
  assert.equal(resultado.ok && resultado.email, "jhortiales@captura.ejemplo.mx");
  assert.equal(resultado.ok && resultado.via, "USUARIO");
});

test("el teclado móvil no rompe la entrada: espacios y mayúsculas se normalizan", () => {
  // Es el caso real de campo: el autocompletado añade un espacio al final y
  // el teclado capitaliza la primera letra sin que el capturista lo note.
  assert.equal(normalizeUsuario("  Jhortiales "), "jhortiales");
  const resultado = resolveLoginEmail(" J Hortiales ", DOMINIO);
  assert.equal(resultado.ok, true);
  assert.equal(resultado.ok && resultado.email, "jhortiales@captura.ejemplo.mx");
});

test("una cuenta administrativa con correo entra por la misma pantalla", () => {
  const resultado = resolveLoginEmail("Coordinacion@Ingenieria.MX", DOMINIO);
  assert.equal(resultado.ok, true);
  assert.equal(resultado.ok && resultado.email, "coordinacion@ingenieria.mx");
  assert.equal(resultado.ok && resultado.via, "CORREO_DIRECTO");
});

test("sin dominio configurado NO se inventa uno productivo", () => {
  // Decisión administrativa, no técnica: la aplicación lo dice y se detiene.
  const resultado = resolveLoginEmail("jhortiales", undefined);
  assert.equal(resultado.ok, false);
  assert.equal(!resultado.ok && resultado.reason, "DOMINIO_NO_CONFIGURADO");
});

test("un dominio mal escrito se rechaza en lugar de componer una dirección rota", () => {
  for (const malo of ["ejemplo", "ejemplo.", "-ejemplo.mx", "ejemplo .mx"]) {
    const resultado = resolveLoginEmail("jhortiales", malo);
    assert.equal(resultado.ok, false, malo);
    assert.equal(!resultado.ok && resultado.reason, "DOMINIO_INVALIDO", malo);
  }
});

test("un usuario vacío o con caracteres imposibles no llega a Supabase", () => {
  assert.equal(!resolveLoginEmail("   ", DOMINIO).ok, true);
  assert.equal((resolveLoginEmail("   ", DOMINIO) as { reason: string }).reason, "USUARIO_VACIO");
  for (const malo of ["a", "-jhortiales", "jhortiales-", "jhorti/ales", "jhorti\\ales", "j@h@ortiales"]) {
    assert.equal(resolveLoginEmail(malo, DOMINIO).ok, false, malo);
  }
});

test("los mensajes de la pantalla no exponen jerga ni códigos", () => {
  for (const reason of ["USUARIO_VACIO", "USUARIO_INVALIDO", "DOMINIO_NO_CONFIGURADO", "DOMINIO_INVALIDO"] as const) {
    const mensaje = usernameMessage(reason);
    assert.ok(mensaje.length > 0);
    assert.ok(!/[A-Z]{4,}_/.test(mensaje), mensaje);
    assert.ok(!/\b(4\d\d|5\d\d|null|undefined|JWT|UUID)\b/.test(mensaje), mensaje);
  }
});

test("el adaptador no depende de la red ni de una tabla de perfiles", () => {
  // Contrato de coste: abrir la pantalla de entrada cuesta CERO llamadas extra.
  // Si algún día alguien añade un fetch aquí, esta prueba deja de tener sentido
  // y el guardián arquitectónico lo detiene antes.
  const antes = Date.now();
  for (let index = 0; index < 10_000; index += 1) resolveLoginEmail(`usuario${index}`, DOMINIO);
  assert.ok(Date.now() - antes < 1_000);
});
