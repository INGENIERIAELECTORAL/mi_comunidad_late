import fs from "node:fs";
import path from "node:path";

/**
 * GATE DE RUNTIME.
 *
 * Comprueba que el Node que está ejecutando esto es el que el proyecto declara,
 * y que sabe hacer lo que los demás scripts necesitan.
 *
 * Existe por un fallo real detectado en esta pasada: `engines.node` declaraba
 * `>=22.15.0`, pero varios scripts ejecutan TypeScript directamente
 * (`node --test tests/*.test.ts`, `check-db-contract`, `bench-image`) y el
 * borrado de tipos de Node **sólo está activo por defecto desde 22.18.0**.
 *
 * Con Node 22.15, 22.16 o 22.17 —todos dentro del rango declarado— `npm test`
 * ni siquiera arrancaba. El rango prometía una reproducibilidad que no existía,
 * y el fallo sólo habría aparecido en la máquina de otra persona.
 *
 * Un rango abierto tiene además un segundo problema: Vercel resuelve
 * `>=22.15.0` a la ÚLTIMA LTS disponible, no a la 22. Se habría compilado y
 * desplegado sobre una major distinta de la probada sin que nadie lo notara.
 */
const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const declarado = pkg.engines?.node;

const problemas = [];
const ok = (nombre, detalle = "") => console.log(`PASS  ${nombre}${detalle ? ` — ${detalle}` : ""}`);
const fail = (nombre, detalle = "") => {
  console.error(`FAIL  ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  problemas.push(nombre);
};

/* ---------------------------------------------------------------- */
/* 1. El rango declarado tiene que ser explícito y cerrado           */
/* ---------------------------------------------------------------- */

if (!declarado) {
  fail("package.json declara engines.node");
} else {
  ok("package.json declara engines.node", declarado);

  // Un rango sin techo permite saltar a una major futura sin avisar.
  const tieneTecho = /<\s*\d/.test(declarado) || /^\d+\.x$/.test(declarado) || /^\^?\d+\./.test(declarado);
  if (tieneTecho) ok("el rango de Node está acotado a una major");
  else fail("el rango de Node está acotado a una major", `"${declarado}" puede saltar a una major futura`);
}

/* ---------------------------------------------------------------- */
/* 2. El Node en ejecución tiene que cumplir el rango                */
/* ---------------------------------------------------------------- */

const [major, minor, patch] = process.versions.node.split(".").map(Number);

/** Comparador mínimo suficiente para los rangos que este proyecto admite. */
function satisface(rango, v) {
  const partes = rango.split(/\s+/).filter(Boolean);
  for (const parte of partes) {
    const m = /^(>=|<=|<|>|\^|~)?v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.x)?$/.exec(parte.replace(/\.x$/, ""));
    if (!m) return false;
    const [, op, ma, mi = "0", pa = "0"] = m;
    const objetivo = [Number(ma), Number(mi), Number(pa)];
    const cmp = compara(v, objetivo);
    if (op === ">=" && cmp < 0) return false;
    if (op === ">" && cmp <= 0) return false;
    if (op === "<=" && cmp > 0) return false;
    if (op === "<" && cmp >= 0) return false;
    if ((op === "^" || op === undefined) && v[0] !== objetivo[0]) return false;
  }
  return true;
}

function compara(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  }
  return 0;
}

if (declarado) {
  if (satisface(declarado, [major, minor, patch])) {
    ok("el Node en ejecución cumple engines.node", process.version);
  } else {
    fail("el Node en ejecución cumple engines.node", `${process.version} no satisface "${declarado}"`);
  }
}

/* ---------------------------------------------------------------- */
/* 3. Node tiene que saber ejecutar TypeScript sin flags             */
/* ---------------------------------------------------------------- */

// Borrado de tipos activo por defecto: 22.18.0+ en la línea 22, 23.6.0+ después.
const stripPorDefecto = (major === 22 && (minor > 18 || (minor === 18 && patch >= 0))) || major >= 23;

if (stripPorDefecto) {
  ok("Node ejecuta TypeScript sin flags", "borrado de tipos activo por defecto");
} else {
  fail(
    "Node ejecuta TypeScript sin flags",
    `${process.version} no borra tipos por defecto: npm test, check:db-contract y bench:image no arrancarían`,
  );
}

/* ---------------------------------------------------------------- */
/* 4. Coherencia con .nvmrc                                          */
/* ---------------------------------------------------------------- */

const nvmrcPath = path.join(root, ".nvmrc");
if (fs.existsSync(nvmrcPath)) {
  const nvmrc = fs.readFileSync(nvmrcPath, "utf8").trim().replace(/^v/, "");
  const nvmMajor = Number(nvmrc.split(".")[0]);
  if (nvmMajor === major) ok(".nvmrc coincide con la major en ejecución", nvmrc);
  else fail(".nvmrc coincide con la major en ejecución", `.nvmrc=${nvmrc}, ejecutando ${process.version}`);
} else {
  fail(".nvmrc existe");
}

/* ---------------------------------------------------------------- */

if (problemas.length > 0) {
  console.error(`\nRuntime INCORRECTO: ${problemas.length} problema(s).`);
  console.error("Instala la versión de Node declarada en .nvmrc antes de continuar.");
  process.exit(1);
}
console.log(`\nRuntime verificado: ${process.version}, npm ${process.env.npm_config_user_agent ?? ""}`.trim());
