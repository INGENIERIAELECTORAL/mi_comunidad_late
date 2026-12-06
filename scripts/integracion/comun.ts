import fs from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PuertoRpc, ResultadoCrudo } from "@/lib/api/transporte";
import { resolveLoginEmail } from "@/lib/auth/username";

/**
 * Utilidades compartidas por las comprobaciones de integración REAL contra el
 * proyecto «almoloya-del-rio». Se ejecutan desde Node con la MISMA
 * capa de API y los MISMOS validadores que usa la aplicación (`lib/api/*`,
 * `lib/schemas/*`): lo que aquí pasa es lo que pasa en el navegador.
 *
 * Credenciales: `.env.local` (ignorado por git). Sólo clave publicable + una
 * cuenta de PRUEBAS. Nunca sb_secret_, service_role ni tokens del worker.
 * Nunca se imprimen nombres, claves de elector, teléfonos ni rutas de fotos:
 * sólo códigos, conteos y tiempos.
 */
export function cargarEnvLocal(archivo = ".env.local"): void {
  const ruta = path.join(process.cwd(), archivo);
  if (!fs.existsSync(ruta)) return;
  for (const linea of fs.readFileSync(ruta, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (!m || linea.trim().startsWith("#")) continue;
    const [, k, vCrudo] = m;
    const v = vCrudo!.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
    if (process.env[k!] === undefined) process.env[k!] = v;
  }
}

export type Config = { url: string; publishable: string; dominio: string | undefined; usuario: string; contrasena: string; permitirEscritura: boolean };

export function leerConfig(): Config | { faltan: string[] } {
  cargarEnvLocal();
  const faltan: string[] = [];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const usuario = process.env.INTEGRACION_USUARIO ?? "";
  const contrasena = process.env.INTEGRACION_CONTRASENA ?? "";
  if (url !== "https://cneofpngqsxmcelqrpki.supabase.co") faltan.push("NEXT_PUBLIC_SUPABASE_URL (proyecto almoloya-del-rio)");
  if (!publishable.startsWith("sb_publishable_") || /xxxx|reemplazar/i.test(publishable)) faltan.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (clave publicable real)");
  if (/sb_secret_|service_role/i.test(publishable)) faltan.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY contiene una clave privada: PROHIBIDO");
  if (!usuario) faltan.push("INTEGRACION_USUARIO");
  if (!contrasena) faltan.push("INTEGRACION_CONTRASENA");
  if (faltan.length > 0) return { faltan };
  return { url, publishable, dominio: process.env.NEXT_PUBLIC_AUTH_USERNAME_DOMAIN || undefined, usuario, contrasena, permitirEscritura: process.env.INTEGRACION_PERMITIR_ESCRITURA === "1" };
}

export async function entrar(cfg: Config): Promise<{ supabase: SupabaseClient; userId: string; puerto: PuertoRpc }> {
  const supabase = createClient(cfg.url, cfg.publishable, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const r = resolveLoginEmail(cfg.usuario, cfg.dominio);
  if (!r.ok) throw new Error(`USUARIO_INVALIDO:${r.reason}`);
  const { data, error } = await supabase.auth.signInWithPassword({ email: r.email, password: cfg.contrasena });
  if (error || !data.session?.user?.id) throw new Error(`AUTH:${error?.message ?? "sin sesión"}`);
  const puerto: PuertoRpc = {
    async llamar(esquema, nombre, args, timeoutMs): Promise<ResultadoCrudo> {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const q = esquema === "public" ? supabase.rpc(nombre, args) : supabase.schema(esquema).rpc(nombre, args);
        const { data: d, error: e } = await q.abortSignal(controller.signal);
        return { data: d, error: e };
      } finally {
        clearTimeout(t);
      }
    },
    async haySesion() {
      const { data: s } = await supabase.auth.getSession();
      return Boolean(s.session?.access_token);
    },
  };
  return { supabase, userId: data.session.user.id, puerto };
}

export type Fila = { paso: string; rpc: string; resultado: "OK" | "FALLO" | "OMITIDO"; ms: number; detalle: string };

export async function medir<T>(filas: Fila[], paso: string, rpc: string, fn: () => Promise<T>, resumen: (v: T) => string): Promise<T | undefined> {
  const t0 = Date.now();
  try {
    const v = await fn();
    filas.push({ paso, rpc, resultado: "OK", ms: Date.now() - t0, detalle: resumen(v) });
    return v;
  } catch (e) {
    const codigo = e instanceof Error && "codigo" in e ? String((e as { codigo: unknown }).codigo) : e instanceof Error ? e.name : "ERROR";
    const detalle = e instanceof Error && "detalle" in e && (e as { detalle: unknown }).detalle ? `:${String((e as { detalle: unknown }).detalle)}` : "";
    filas.push({ paso, rpc, resultado: "FALLO", ms: Date.now() - t0, detalle: `${codigo}${detalle}` });
    return undefined;
  }
}

export function escribirInforme(nombre: string, titulo: string, filas: Fila[], notas: string[]): string {
  const dir = path.join(process.cwd(), "docs", "integracion");
  fs.mkdirSync(dir, { recursive: true });
  const fecha = new Date().toISOString();
  const md = [
    `# ${titulo}`,
    "",
    `Fecha: ${fecha}. Proyecto: ${process.env.NEXT_PUBLIC_SUPABASE_URL ?? "?"}. Clave: publicable. Cuenta: de pruebas (no se imprime).`,
    "",
    "| Paso | RPC | Resultado | ms | Detalle (sin datos personales) |",
    "|---|---|---|---|---|",
    ...filas.map((f) => `| ${f.paso} | \`${f.rpc}\` | ${f.resultado} | ${f.ms} | ${f.detalle} |`),
    "",
    ...notas.map((n) => `- ${n}`),
    "",
  ].join("\n");
  const ruta = path.join(dir, `${nombre}_${fecha.slice(0, 19).replace(/[:T]/g, "-")}.md`);
  fs.writeFileSync(ruta, md);
  return ruta;
}

export function imprimir(filas: Fila[]) {
  for (const f of filas) console.info(`${f.resultado.padEnd(7)} ${String(f.ms).padStart(5)} ms  ${f.paso} (${f.rpc}) ${f.detalle}`);
}
