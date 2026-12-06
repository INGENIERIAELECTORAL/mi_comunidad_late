import { expect, type Page } from "@playwright/test";
import { instalarSupabaseMock } from "./supabase-mock";
import { MOCK_INICIO_AMBOS_MODULOS } from "../../lib/api/mocks/inicio.mock";
import { ackPromocion, MOCK_CATALOGO_TERRITORIAL, MOCK_SECCION_ESTADO, MOCK_VINCULOS, OCR_MOCK } from "./contexto-mock";
import { jpegPrueba } from "./fotos";

/**
 * Supabase SIMULADO para las pruebas de fotografía privada (Entrega E y su
 * corrección): auth, RPC de captura/foto, Storage y /api/ocr/ine. Ninguna
 * petición sale del navegador.
 */
export const HOST = "https://mock-local.supabase.co";
export const RPC = `${HOST}/rest/v1/rpc/`;
export const BUCKET = "bc-capturas-privadas";
export const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

export type Foto = { foto_id: string; captura_id: string; tipo: string; mime: string; bytes: number; sha256: string | null; reemplazar: boolean; estado: "AUTORIZADA" | "CONFIRMADA"; subida: boolean };
export type Reg = {
  userId: string;
  recibir: string[];
  fotos: Map<string, Foto>;
  solicitudes: number;
  confirmaciones: number;
  subidas: { url: string; bytes: number; upsert: string | null }[];
  estados: number;
  /** Guiones ajustables por la prueba. */
  solicitarResponde: "ok" | "NO_AUTORIZADO" | "CONTRATO_INVALIDO";
  storageResponde: "ok" | "red" | "403" | "409";
  contenido: "PENDIENTE" | "VERIFICADO";
  /** Retraso de Storage en ms (para cortar la sesión a mitad de una subida). */
  storageRetrasoMs: number;
  /** Estado que el servidor "ya tiene" para la foto al confirmar (recuperada). */
  confirmarRecuperada: "CONFIRMADA" | "REEMPLAZADA" | "RECHAZADA" | null;
};

export async function entrar(page: Page, o: { userId?: string } = {}): Promise<Reg> {
  const userId = o.userId ?? "00000000-0000-4000-8000-0000000000u1";
  const reg: Reg = { userId, recibir: [], fotos: new Map(), solicitudes: 0, confirmaciones: 0, subidas: [], estados: 0, solicitarResponde: "ok", storageResponde: "ok", contenido: "PENDIENTE", storageRetrasoMs: 0, confirmarRecuperada: null };
  await instalarSupabaseMock(page, {
    login: "ok",
    userId,
    rpc: { captura_inicio: { body: MOCK_INICIO_AMBOS_MODULOS }, captura_catalogo_territorial: { body: MOCK_CATALOGO_TERRITORIAL }, captura_vinculos_snapshot: { body: MOCK_VINCULOS }, promocion_seccion_estado: { body: MOCK_SECCION_ESTADO } },
  });
  await page.route(`${RPC}promocion_recibir_captura`, (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_solicitud: { captura_id: string } };
    reg.recibir.push(b.p_solicitud.captura_id);
    return r.fulfill(json(ackPromocion(b.p_solicitud.captura_id)));
  });
  const fotosDe = (capturaId: string) =>
    [...reg.fotos.values()].filter((f) => f.captura_id === capturaId).map((f) => ({ tipo: f.tipo, foto_id: f.foto_id, version: 1, estado: f.estado, contenido: f.estado === "CONFIRMADA" ? reg.contenido : "PENDIENTE" }));
  await page.route(`${RPC}captura_estado`, (r) => {
    reg.estados += 1;
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_captura_ids: string[] };
    const capturas = b.p_captura_ids.filter((id) => reg.recibir.includes(id)).map((id) => ({ ...ackPromocion(id), recuperada: true, fotos: fotosDe(id) }));
    return r.fulfill(json({ ok: true, hora_servidor: "x", capturas }));
  });
  await page.route(`${RPC}captura_foto_solicitar`, (r) => {
    reg.solicitudes += 1;
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_captura_id: string; p_foto_id: string; p_tipo: string; p_mime: string; p_bytes: number; p_sha256: string | null; p_reemplazar: boolean };
    if (!reg.recibir.includes(b.p_captura_id)) return r.fulfill(json({ ok: false, codigo: "NO_AUTORIZADO" }));
    if (reg.solicitarResponde === "NO_AUTORIZADO") return r.fulfill(json({ ok: false, codigo: "NO_AUTORIZADO" }));
    if (reg.solicitarResponde === "CONTRATO_INVALIDO") return r.fulfill(json({ ok: false, codigo: "CONTRATO_INVALIDO", detalle: "bytes" }));
    if (b.p_mime !== "image/jpeg" || b.p_bytes < 1 || b.p_bytes > 3145728) return r.fulfill(json({ ok: false, codigo: "CONTRATO_INVALIDO", detalle: b.p_mime !== "image/jpeg" ? "mime" : "bytes" }));
    const previa = reg.fotos.get(b.p_foto_id);
    const path = `${userId}/${b.p_captura_id}/${b.p_foto_id}.jpg`;
    if (previa) return r.fulfill(json({ ok: true, recuperada: true, foto_id: previa.foto_id, bucket: BUCKET, object_path: path, estado: previa.estado, version: 1 }));
    reg.fotos.set(b.p_foto_id, { ...b, foto_id: b.p_foto_id, captura_id: b.p_captura_id, tipo: b.p_tipo, mime: b.p_mime, bytes: b.p_bytes, sha256: b.p_sha256, reemplazar: b.p_reemplazar, estado: "AUTORIZADA", subida: false });
    return r.fulfill(json({ ok: true, recuperada: false, foto_id: b.p_foto_id, bucket: BUCKET, object_path: path, estado: "AUTORIZADA", version: 1, max_bytes: 3145728, upsert: false }));
  });
  await page.route(`${HOST}/storage/v1/object/**`, async (r) => {
    const url = new URL(r.request().url());
    const bytes = r.request().postDataBuffer()?.byteLength ?? 0;
    reg.subidas.push({ url: url.pathname, bytes, upsert: r.request().headers()["x-upsert"] ?? null });
    if (reg.storageRetrasoMs > 0) await new Promise((x) => setTimeout(x, reg.storageRetrasoMs));
    const m = /\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(url.pathname);
    const fotoId = m ? decodeURIComponent(m[2]!).split("/").at(-1)!.replace(/\.jpg$/, "") : "";
    const f = reg.fotos.get(fotoId);
    if (reg.storageResponde === "red") return r.abort("connectionfailed");
    if (reg.storageResponde === "403") return r.fulfill(json({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }, 403));
    if (!f || m?.[1] !== BUCKET) return r.fulfill(json({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }, 403));
    if (f.subida || reg.storageResponde === "409") {
      f.subida = true; // 409 = el objeto ya existe en Storage (una subida anterior sí llegó)
      return r.fulfill(json({ statusCode: "409", error: "Duplicate", message: "The resource already exists" }, 409));
    }
    f.subida = true;
    return r.fulfill(json({ Key: `${BUCKET}/${m![2]}`, Id: "mock-object" }));
  });
  await page.route(`${RPC}captura_foto_confirmar`, (r) => {
    reg.confirmaciones += 1;
    const b = JSON.parse(r.request().postData() ?? "{}") as { p_foto_id: string };
    const f = reg.fotos.get(b.p_foto_id);
    if (!f) return r.fulfill(json({ ok: false, codigo: "NO_AUTORIZADO" }));
    if (reg.confirmarRecuperada === "REEMPLAZADA") return r.fulfill(json({ ok: true, recuperada: true, foto_id: f.foto_id, estado: "REEMPLAZADA", bytes_verificados: f.bytes, rechazo_motivo: null }));
    if (reg.confirmarRecuperada === "RECHAZADA") return r.fulfill(json({ ok: false, recuperada: true, foto_id: f.foto_id, estado: "RECHAZADA", bytes_verificados: f.bytes, rechazo_motivo: "PROPIETARIO_DISTINTO" }));
    if (reg.confirmarRecuperada === "CONFIRMADA") return r.fulfill(json({ ok: true, recuperada: true, foto_id: f.foto_id, estado: "CONFIRMADA", bytes_verificados: f.bytes, rechazo_motivo: null }));
    if (f.estado === "CONFIRMADA") return r.fulfill(json({ ok: true, recuperada: true, foto_id: f.foto_id, estado: "CONFIRMADA", bytes_verificados: f.bytes, rechazo_motivo: null }));
    if (!f.subida) return r.fulfill(json({ ok: false, codigo: "FOTO_PENDIENTE", foto_id: f.foto_id, estado: "AUTORIZADA", hora_servidor: "x" }));
    f.estado = "CONFIRMADA";
    return r.fulfill(json({ ok: true, recuperada: false, foto_id: f.foto_id, estado: "CONFIRMADA", bytes_verificados: f.bytes, mime_verificado: "image/jpeg", verificacion_contenido: "PENDIENTE", hora_servidor: "x" }));
  });
  await page.route("**/api/ocr/ine", async (r) => {
    await new Promise((x) => setTimeout(x, 200));
    return r.fulfill(json(OCR_MOCK));
  });
  await page.goto("/login");
  await page.getByLabel("Usuario").fill("coordinacion");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL("**/inicio");
  return reg;
}

export async function elegirContexto(page: Page) {
  await page.goto("/promocion/capturar");
  await page.getByRole("button", { name: "0151", exact: true }).click();
  await page.getByRole("button", { name: /VÍNCULO MOCK UNO/ }).click();
  await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption("ENLACE");
  await page.getByRole("button", { name: /^Enlace 2:/ }).click();
  await page.waitForURL("**/captura/ocr");
}

export async function reconocerAviso(page: Page) {
  await expect(page.getByTestId("boton-guardar")).toBeVisible(); // la pantalla ya leyó el contexto
  const bloque = page.getByTestId("reconocimiento-aviso");
  if (await bloque.count()) {
    await page.getByTestId("leido-aviso").check();
    await page.getByTestId("aceptar-aviso").click();
    await expect(bloque).toHaveCount(0);
  }
}

export async function fotoLeida(page: Page) {
  await page.locator('input[type="file"]').first().setInputFiles({ name: "ine.jpg", mimeType: "image/jpeg", buffer: await jpegPrueba(1600, 1000) });
  await expect(page.locator(".previsualizacion")).toBeVisible();
  await page.getByTestId("boton-leer").click();
  await expect(page.getByTestId("estado-ocr")).toContainText("Revisa los datos");
}

export async function guardar(page: Page) {
  await page.getByLabel(/Clave de Elector/).fill("MOCKAB12345678H901");
  await page.getByTestId("boton-guardar").click();
  await expect(page.getByTestId("confirmacion-captura")).toBeVisible();
}

