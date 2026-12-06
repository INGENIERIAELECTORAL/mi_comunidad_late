import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validarVinculo, normalizarNombreVinculo } from "@/lib/vinculos/validacion";
import { validarPersona } from "@/lib/captura/persona";

/**
 * F · Los datos SINTÉTICOS de los scripts de integración deben pasar las
 * mismas validaciones que los reales (el SQL de captura_vinculo_guardar sólo
 * admite letras, espacio, punto, apóstrofo y guion en el nombre).
 */
const fuente = fs.readFileSync("scripts/integracion/escritura.ts", "utf8");
const constante = (nombre: string) => new RegExp(`const ${nombre} = "([^"]+)"`).exec(fuente)?.[1] ?? "";

test("F-sinteticos: el nombre del vínculo sintético no lleva dígitos y pasa validarVinculo; el anterior con fecha habría fallado", () => {
  const nombre = constante("NOMBRE_VINCULO");
  const tel = constante("TELEFONO_SINTETICO");
  assert.ok(nombre.length > 0 && tel.length > 0, "constantes presentes en el script");
  const r = validarVinculo(nombre, tel);
  assert.ok(r.ok, JSON.stringify(r));
  assert.doesNotMatch(nombre, /\d/);
  assert.equal(normalizarNombreVinculo("PRUEBA SINTETICA 202610111203 VINCULO"), null, "lo que rechazaba el SQL");
});

test("F-sinteticos: la persona sintética pasa validarPersona con clave única por UUID", () => {
  const marca = constante("MARCA");
  assert.doesNotMatch(marca, /\d/);
  const r = validarPersona({ nombre_completo: marca, clave_elector: "PRUEBA1A2B3C4D", celular: "", seccion_ine: "", domicilio_estado: "NO_PRESENTE", domicilio: "", ocr_original: null, ocr_calidad: "" });
  assert.ok(r.ok);
  assert.equal(r.persona.origen, "MANUAL");
});

test("F-sinteticos: el script exige las dos señales de autorización y comprueba 409 exacto", () => {
  assert.match(fuente, /INTEGRACION_PERMITIR_ESCRITURA/);
  assert.match(fuente, /--confirmo-autorizacion-expresa/);
  assert.match(fuente, /status === 409/);
  assert.match(fuente, /recuperada === true/);
  assert.match(fuente, /finally \{\s*await supabase\.auth\.signOut/, "la sesión se cierra aunque algo falle");
  assert.doesNotMatch(fuente, /captura_vinculo_estado|vinculoEstado/, "el promotor sintético queda activo");
  assert.match(fuente, /reintento\.cambio === "SIN_CAMBIOS"/, "se comprueba el alta idempotente");
});

/* ================================================================
 * F · Veredicto de integracion:escritura — OMITIDO sin bandera ≠ éxito
 * ================================================================ */
import { evaluarVeredicto } from "@/scripts/integracion/veredicto";
import type { Fila } from "@/scripts/integracion/comun";

const ok = (paso: string): Fila => ({ paso, rpc: "x", resultado: "OK", ms: 1, detalle: "" });
const omitido = (paso: string, motivo: string): Fila => ({ paso, rpc: "x", resultado: "OMITIDO", ms: 0, detalle: motivo });
const fallo = (paso: string): Fila => ({ paso, rpc: "x", resultado: "FALLO", ms: 1, detalle: "boom" });
const COMPLETO: Fila[] = [ok("1 Alta de vínculo sintético"), ok("1 Alta idempotente conserva UUID y versión"), ok("2 Captura sintética"), ok("2 Reenvío idéntico (idempotencia)"), ok("2 Acuse por consulta"), ok("3 Solicitar ruta de foto"), ok("3 Resubida idéntica → exactamente HTTP 409"), ok("3 Confirmar foto"), ok("4 recibir_captura RG"), ok("4 estado_capturas")];
const SIN = { sinFoto: false, sinDefensa: false };

test("F-veredicto: todo OK → éxito; un FALLO en cualquier fila → no superado", () => {
  assert.deepEqual(evaluarVeredicto(COMPLETO, SIN), { exito: true, motivos: [] });
  const v = evaluarVeredicto([...COMPLETO, fallo("3 Resubida idéntica → exactamente HTTP 409")], SIN);
  assert.equal(v.exito, false);
  assert.match(v.motivos[0]!, /FALLO en «3 Resubida/);
});

test("F-veredicto: un bloque obligatorio OMITIDO por dependencia o por falta de datos del ámbito NO es éxito", () => {
  const sinFoto = [...COMPLETO.filter((f) => !f.paso.startsWith("3 ")), omitido("3 Foto", "depende de una captura con acuse (paso 2)")];
  const v = evaluarVeredicto(sinFoto, SIN);
  assert.equal(v.exito, false);
  assert.match(v.motivos.join("\n"), /Bloque obligatorio 3 .* OMITIDO sin bandera/);

  const sinDefensa = [...COMPLETO.filter((f) => !f.paso.startsWith("4 ")), omitido("4 Defensa", "no se encontró una zona autorizada sin registros RG")];
  assert.equal(evaluarVeredicto(sinDefensa, SIN).exito, false);

  const sinPromocion = [...COMPLETO.filter((f) => !f.paso.startsWith("2 ") && !f.paso.startsWith("3 ")), omitido("2 Captura Promoción", "la cuenta no tiene CAPTURAR en PROMOCION"), omitido("3 Foto", "depende del paso 2")];
  const vp = evaluarVeredicto(sinPromocion, SIN);
  assert.equal(vp.exito, false);
  assert.match(vp.motivos.join("\n"), /Bloque obligatorio 2/);
});

test("F-veredicto: la omisión sólo es aceptable con su bandera; Promoción no tiene bandera", () => {
  const sinFoto = [...COMPLETO.filter((f) => !f.paso.startsWith("3 ")), omitido("3 Foto", "--sin-foto")];
  assert.equal(evaluarVeredicto(sinFoto, { sinFoto: true, sinDefensa: false }).exito, true);
  assert.equal(evaluarVeredicto(sinFoto, { sinFoto: false, sinDefensa: true }).exito, false, "la bandera equivocada no exime");
  const sinDefensa = [...COMPLETO.filter((f) => !f.paso.startsWith("4 ")), omitido("4 Defensa", "--sin-defensa")];
  assert.equal(evaluarVeredicto(sinDefensa, { sinFoto: false, sinDefensa: true }).exito, true);
  const sinPromocion = COMPLETO.filter((f) => !f.paso.startsWith("2 "));
  assert.equal(evaluarVeredicto(sinPromocion, { sinFoto: true, sinDefensa: true }).exito, false, "sin ninguna fila del bloque 2 tampoco cuenta como ejecutado");
});

test("F-veredicto: una aserción esencial fallida deja OMITIDOS los dependientes y el veredicto es no superado (nunca se continúa a ciegas)", () => {
  const filas = [...COMPLETO.filter((f) => !f.paso.startsWith("2 Acuse") && !f.paso.startsWith("3 ")), fallo("2 El reenvío devuelve recuperada:true con el mismo captura_id"), omitido("2 Acuse por consulta", "aserción esencial de idempotencia fallida: no se continúa"), omitido("3 Foto", "depende de una captura con acuse (paso 2)")];
  const v = evaluarVeredicto(filas, SIN);
  assert.equal(v.exito, false);
  assert.ok(v.motivos.some((m) => m.startsWith("FALLO")));
  assert.ok(v.motivos.some((m) => /Bloque obligatorio 3/.test(m)));
  // El script encadena las aserciones esenciales con PasoEsencialFallido y no sigue tras ellas.
  assert.match(fuente, /class PasoEsencialFallido/);
  assert.match(fuente, /if \(!idem\)/);
  assert.match(fuente, /if \(status !== 409\)\s+throw new PasoEsencialFallido/);
  assert.match(fuente, /if \(!confOk\)\s+throw new PasoEsencialFallido/);
  assert.match(fuente, /if \(!ackOk\)\s+throw new PasoEsencialFallido/);
  assert.match(fuente, /evaluarVeredicto\(filas/);
  assert.doesNotMatch(fuente, /process\.exit\(filas\.some/, "el código de salida ya no depende sólo de los FALLO");
});
