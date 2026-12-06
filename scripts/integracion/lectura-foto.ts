import { entrar, escribirInforme, imprimir, leerConfig, medir, type Fila } from "@/scripts/integracion/comun";
import { estadoCapturasPromocion } from "@/lib/api/public";
import { fotosDeAcusePromocion } from "@/lib/fotos/acuse-fotos";

/**
 * F4 · Consulta posterior del acuse de una captura (sólo lectura) para ver si
 * el worker bc_verificar_fotos ya marcó la foto como VERIFICADO.
 *
 *   npm run integracion:lectura-foto -- <captura_id>
 */
async function main() {
  const capturaId = process.argv.find((a) => /^[0-9a-f-]{36}$/i.test(a));
  if (!capturaId) {
    console.error("Uso: npm run integracion:lectura-foto -- <captura_id>");
    process.exit(2);
  }
  const cfg = leerConfig();
  if ("faltan" in cfg) {
    console.error("Faltan variables en .env.local →", cfg.faltan.join(", "));
    process.exit(2);
  }
  const filas: Fila[] = [];
  const { puerto, supabase } = await entrar(cfg);
  await medir(filas, "Acuse con fotos[]", "public.captura_estado", () => estadoCapturasPromocion(puerto, [capturaId]), (r) => (fotosDeAcusePromocion(r.capturas[0]) ?? []).map((f) => `${f.tipo}:${f.estado}:${f.verificacion}`).join(" ") || "sin acuse o sin fotos");
  await supabase.auth.signOut();
  imprimir(filas);
  console.info(`\nInforme: ${escribirInforme("lectura-foto", "Integración real — verificación posterior de foto (lectura)", filas, ["Sólo lectura. 'VERIFICADO' proviene de fotos[].contenido del acuse; la app no invoca el worker."])}`);
}

void main();
