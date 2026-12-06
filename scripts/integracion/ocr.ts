import sharp from "sharp";
import { entrar, escribirInforme, imprimir, leerConfig, type Fila } from "@/scripts/integracion/comun";
import { ocrResultSchema } from "@/lib/schemas/ocr";

/**
 * F3 · OCR con Gemini REAL a través de la ruta de la aplicación (/api/ocr/ine),
 * nunca directamente contra Google: la clave vive sólo en el servidor.
 *
 *   npm run dev    (o la URL de Vercel Preview)   → en otra terminal:
 *   OCR_BASE_URL=http://localhost:3000 npm run integracion:ocr
 *
 * Usa un JPEG SINTÉTICO (texto «NO ES UNA CREDENCIAL REAL»), nunca un
 * documento real. Comprueba: 401 sin JWT, 200 con JWT y cuerpo que pasa
 * `ocrResultSchema`, tiempo de respuesta, y 415 con un archivo que no es imagen.
 * El resultado del OCR sobre una imagen sintética será mayormente nulo/ILEGIBLE;
 * lo que se verifica es el contrato y la disponibilidad del modelo configurado.
 */
async function main() {
  const base = (process.env.OCR_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const cfg = leerConfig();
  if ("faltan" in cfg) {
    console.error("Faltan variables en .env.local →", cfg.faltan.join(", "));
    process.exit(2);
  }
  const filas: Fila[] = [];
  const notas = [`Servidor probado: ${base}. La clave de Gemini no sale del servidor; este script no la conoce.`];
  const { supabase } = await entrar(cfg);
  const { data } = await supabase.auth.getSession();
  const jwt = data.session?.access_token ?? "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="100%" height="100%" fill="#f3e8ff"/><text x="80" y="300" font-size="90" font-family="sans-serif" fill="#4C1D95">TARJETA DE PRUEBA</text><text x="80" y="450" font-size="60" font-family="sans-serif" fill="#1A1024">NO ES UNA CREDENCIAL REAL</text></svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();

  async function pedir(paso: string, headers: Record<string, string>, body: FormData, esperado: number[], validar = false) {
    const t0 = Date.now();
    try {
      const r = await fetch(`${base}/api/ocr/ine`, { method: "POST", headers: { Origin: base, ...headers }, body });
      let detalle = `HTTP ${r.status}`;
      let ok = esperado.includes(r.status);
      if (validar && r.status === 200) {
        const cuerpo = (await r.json()) as unknown;
        const p = ocrResultSchema.safeParse(cuerpo);
        ok = ok && p.success;
        detalle += p.success ? ` · ocr_calidad=${String(p.data.ocr_calidad)} · clave=${p.data.clave_elector ? "leída" : "null"} (contenido no impreso)` : " · cuerpo NO pasa ocrResultSchema";
      }
      filas.push({ paso, rpc: "POST /api/ocr/ine", resultado: ok ? "OK" : "FALLO", ms: Date.now() - t0, detalle });
    } catch (e) {
      filas.push({ paso, rpc: "POST /api/ocr/ine", resultado: "FALLO", ms: Date.now() - t0, detalle: e instanceof Error ? e.message : "error" });
    }
  }

  const conImagen = () => {
    const fd = new FormData();
    fd.append("image", new Blob([jpeg], { type: "image/jpeg" }), "prueba.jpg");
    return fd;
  };
  await pedir("Sin JWT → 401", {}, conImagen(), [401]);
  await pedir("JWT de pruebas + JPEG sintético → 200 y contrato", { Authorization: `Bearer ${jwt}` }, conImagen(), [200], true);
  const fdTexto = new FormData();
  fdTexto.append("image", new Blob([Buffer.from("no soy una imagen")], { type: "text/plain" }), "x.txt");
  await pedir("Archivo no imagen → 415/400", { Authorization: `Bearer ${jwt}` }, fdTexto, [400, 415]);
  await pedir("Mismo JPEG otra vez (sin recomprimir) → 200/429", { Authorization: `Bearer ${jwt}` }, conImagen(), [200, 429], false);

  await supabase.auth.signOut();
  imprimir(filas);
  console.info(`\nInforme: ${escribirInforme("ocr", "Integración real — OCR Gemini vía /api/ocr/ine", filas, notas)}`);
  process.exit(filas.some((f) => f.resultado === "FALLO") ? 1 : 0);
}

void main();
