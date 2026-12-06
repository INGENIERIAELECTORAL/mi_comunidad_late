import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

/**
 * Resuelve el alias `@/` fuera del bundler, para que las pruebas ejecuten
 * exactamente los mismos módulos que la aplicación.
 */
const root = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    /**
     * `server-only` lanza a propósito cuando se importa fuera de un Server
     * Component. Next lo resuelve por la condición `react-server`; el ejecutor
     * de pruebas de Node no tiene esa condición, así que aquí se apunta al
     * módulo vacío que el propio paquete publica para ese caso.
     *
     * Esto NO relaja la garantía: quien impide que un módulo de servidor entre
     * en el navegador es el build de Next y el guardián arquitectónico, no el
     * ejecutor de pruebas. Sin este alias, sencillamente no se podrían probar
     * los módulos de servidor.
     */
    if (specifier === "server-only") {
      return nextResolve(pathToFileURL(path.join(root, "node_modules/server-only/empty.js")).href, context);
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(root, specifier.slice(2));
      for (const candidate of [`${target}.ts`, `${target}.tsx`, `${target}/index.ts`, target]) {
        try {
          return nextResolve(pathToFileURL(candidate).href, context);
        } catch {
          /* siguiente candidato */
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
