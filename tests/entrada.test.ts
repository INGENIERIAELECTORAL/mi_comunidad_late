import assert from "node:assert/strict";
import test from "node:test";
import { maxLengthHtml, normalizarEntrada, progresoEntrada, REGLAS } from "@/lib/ui/entrada";

/**
 * ENTRADA CONTROLADA.
 *
 * Lo que se prueba aquí es lo que pasa cuando alguien teclea con prisa, pega
 * desde WhatsApp o deja que el teclado del teléfono autocomplete. Los tres
 * casos acaban en el mismo sitio, así que se normalizan en el mismo sitio.
 */

/* ------------------------------------------------------------------ */
/* Teléfono                                                            */
/* ------------------------------------------------------------------ */

test("el teléfono conserva sólo dígitos y se corta en 10", () => {
  assert.equal(normalizarEntrada("telefono", "8112345678"), "8112345678");
  assert.equal(normalizarEntrada("telefono", "81 1234 5678"), "8112345678");
  assert.equal(normalizarEntrada("telefono", "(81) 1234-5678"), "8112345678");
  assert.equal(normalizarEntrada("telefono", "81.1234.5678"), "8112345678");
  assert.equal(normalizarEntrada("telefono", "8112345678999"), "8112345678");
});

test("un teléfono pegado con prefijo internacional no se corrompe en silencio", () => {
  // Caso real de WhatsApp. Lo que se conserva son los 10 primeros dígitos:
  // preferimos un dato visiblemente raro a uno silenciosamente truncado por la
  // cola, y el capturista lo ve en pantalla y lo corrige.
  assert.equal(normalizarEntrada("telefono", "+52 81 1234 5678"), "5281123456");
});

test("el teléfono no acepta letras", () => {
  assert.equal(normalizarEntrada("telefono", "81a1b2c3d4e5f6g7h8"), "8112345678");
  assert.equal(normalizarEntrada("telefono", "no tengo"), "");
});

/* ------------------------------------------------------------------ */
/* CURP y Clave de Elector                                             */
/* ------------------------------------------------------------------ */

test("CURP y Clave de Elector se pasan a mayúsculas y se limpian", () => {
  for (const tipo of ["curp", "clave_elector"] as const) {
    assert.equal(normalizarEntrada(tipo, "abcdef01234567hi89"), "ABCDEF01234567HI89");
    assert.equal(normalizarEntrada(tipo, "ABCDEF 012345 67HI89"), "ABCDEF01234567HI89");
    assert.equal(normalizarEntrada(tipo, "abcdef-012345-67hi89"), "ABCDEF01234567HI89");
  }
});

test("CURP y Clave de Elector se cortan en 18", () => {
  for (const tipo of ["curp", "clave_elector"] as const) {
    assert.equal(normalizarEntrada(tipo, "A".repeat(40)).length, 18);
  }
});

test("un pegado con salto de línea y espacios finales queda limpio", () => {
  assert.equal(normalizarEntrada("clave_elector", "  ABCDEF123456789012\n "), "ABCDEF123456789012");
});

/* ------------------------------------------------------------------ */
/* Código postal                                                       */
/* ------------------------------------------------------------------ */

test("el código postal conserva sólo dígitos y se corta en 5", () => {
  assert.equal(normalizarEntrada("codigo_postal", "64000"), "64000");
  assert.equal(normalizarEntrada("codigo_postal", "64-000"), "64000");
  assert.equal(normalizarEntrada("codigo_postal", "640001234"), "64000");
  assert.equal(normalizarEntrada("codigo_postal", "CP 64000"), "64000");
});

/* ------------------------------------------------------------------ */
/* Lo que NO se toca                                                   */
/* ------------------------------------------------------------------ */

test("el texto libre no se normaliza: sección, número exterior e interior siguen libres", () => {
  // En campo aparecen «S/N», «12-A», «KM 4.5», «MZ 3 LT 7». Imponerles una
  // regla rígida bloquearía capturas legítimas, que es peor que un formato feo.
  for (const valor of ["S/N", "12-A", "KM 4.5", "MZ 3 LT 7", "2126", "  Depto 4 "]) {
    assert.equal(normalizarEntrada("texto", valor), valor);
  }
});

test("el texto libre no tiene longitud fija ni contador", () => {
  assert.equal(REGLAS.texto.longitud, null);
  assert.equal(progresoEntrada("texto", "lo que sea"), null);
});

/* ------------------------------------------------------------------ */
/* Progreso                                                            */
/* ------------------------------------------------------------------ */

test("el progreso aparece sólo cuando hay algo escrito", () => {
  assert.equal(progresoEntrada("clave_elector", ""), null);
  assert.deepEqual(progresoEntrada("clave_elector", "ABCDEF123456789"), { texto: "15/18", completo: false });
  assert.deepEqual(progresoEntrada("clave_elector", "ABCDEF123456789012"), { texto: "18/18", completo: true });
});

test("el progreso del teléfono y del código postal usa su propia longitud", () => {
  assert.deepEqual(progresoEntrada("telefono", "81123"), { texto: "5/10", completo: false });
  assert.deepEqual(progresoEntrada("telefono", "8112345678"), { texto: "10/10", completo: true });
  assert.deepEqual(progresoEntrada("codigo_postal", "640"), { texto: "3/5", completo: false });
  assert.deepEqual(progresoEntrada("codigo_postal", "64000"), { texto: "5/5", completo: true });
});

/* ------------------------------------------------------------------ */
/* El detalle que rompe los pegados                                    */
/* ------------------------------------------------------------------ */

test("los campos con formato NO llevan maxlength en el HTML", () => {
  // Si lo llevaran, el navegador recortaría ANTES de que pudiéramos limpiar.
  // Pegar «81 1234 5678» en un campo con maxlength=10 dejaría «81 1234 56»,
  // que al quitar separadores queda en 8 dígitos: un teléfono equivocado y
  // nadie se entera.
  for (const tipo of ["telefono", "curp", "clave_elector", "codigo_postal"] as const) {
    assert.equal(maxLengthHtml(tipo, 10), undefined, tipo);
  }
  // El texto libre sí respeta el máximo que pida la pantalla.
  assert.equal(maxLengthHtml("texto", 350), 350);
  assert.equal(maxLengthHtml("texto"), undefined);
});

test("simulación del pegado real: el recorte lo hace el normalizador, no el navegador", () => {
  const pegado = "81 1234 5678";
  // Con maxlength=10 el navegador habría entregado esto:
  const loQueHabriaLlegadoConMaxLength = pegado.slice(0, 10);
  assert.equal(normalizarEntrada("telefono", loQueHabriaLlegadoConMaxLength), "81123456");
  // Sin maxlength, llega entero y sale bien:
  assert.equal(normalizarEntrada("telefono", pegado), "8112345678");
});

/* ------------------------------------------------------------------ */
/* Teclados                                                            */
/* ------------------------------------------------------------------ */

test("cada tipo pide el teclado adecuado en el teléfono", () => {
  assert.equal(REGLAS.telefono.inputMode, "tel");
  assert.equal(REGLAS.codigo_postal.inputMode, "numeric");
  // CURP y Clave llevan letras: un teclado numérico obligaría a cambiar de capa
  // en cada carácter alfabético.
  assert.equal(REGLAS.curp.inputMode, "text");
  assert.equal(REGLAS.clave_elector.inputMode, "text");
});

test("normalizar es idempotente: aplicarlo dos veces no cambia nada", () => {
  const casos: Array<[Parameters<typeof normalizarEntrada>[0], string]> = [
    ["telefono", "(81) 1234-5678"],
    ["curp", "abcdef 012345 67hi89"],
    ["clave_elector", "abcdef-012345-67hi89"],
    ["codigo_postal", "CP 64-000"],
    ["texto", "S/N"],
  ];
  for (const [tipo, valor] of casos) {
    const una = normalizarEntrada(tipo, valor);
    assert.equal(normalizarEntrada(tipo, una), una, tipo);
  }
});
