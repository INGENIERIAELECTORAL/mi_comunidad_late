import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { FOTO_MAX_BYTES_ACORDADO, limitesEfectivos, mensajeRechazoFoto, sha256Hex, validarFotoEvidencia } from "@/lib/fotos/validar";
import { confirmarFoto, solicitarFoto } from "@/lib/api/fotos";
import { clasificarErrorStorage } from "@/lib/fotos/storage-supabase";
import { fotoDeAcuseDefensa, fotosDeAcusePromocion } from "@/lib/fotos/acuse-fotos";
import { ErrorApi } from "@/lib/api/errores";
import { puertoMock } from "@/tests/apoyo/puerto-mock";

/* Imagen sintética: no es una credencial real. */
async function jpeg(w = 640, h = 400): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#eee"/></svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer());
}
async function png(): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="100%" height="100%" fill="#eee"/></svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
}

const LIMITES = { foto_max_bytes: 3_145_728, foto_mime_permitidos: ["image/jpeg"] };
const ID_C = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const ID_F = "9c858901-8a57-4791-81fe-4c455b099bc9";

test("E-img: un JPEG real pasa; se leen sus dimensiones y se calcula SHA-256 hex de 64", async () => {
  const b = await jpeg();
  const v = validarFotoEvidencia(b, LIMITES);
  assert.ok(v.ok);
  assert.equal(v.mime, "image/jpeg");
  assert.equal(v.width, 640);
  assert.equal(v.height, 400);
  const h = await sha256Hex(b);
  assert.match(h, /^[0-9a-f]{64}$/, "lo que exige p_sha256 ~ '^[0-9a-f]{64}$'");
  assert.equal(h, await sha256Hex(b), "determinista");
});

test("E-img: imagen inválida → NO_ES_JPEG (PNG, texto, vacía) aunque el archivo diga ser JPEG", async () => {
  assert.deepEqual(validarFotoEvidencia(await png(), LIMITES).ok, false);
  const p = validarFotoEvidencia(await png(), LIMITES);
  assert.ok(!p.ok && p.motivo === "NO_ES_JPEG" && p.detalle === "image/png");
  const t = validarFotoEvidencia(new TextEncoder().encode("no soy una imagen"), LIMITES);
  assert.ok(!t.ok && t.motivo === "NO_ES_JPEG");
  const vacia = validarFotoEvidencia(new Uint8Array(0), LIMITES);
  assert.ok(!vacia.ok && vacia.motivo === "VACIA");
  const rota = validarFotoEvidencia(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]), LIMITES);
  assert.ok(!rota.ok && rota.motivo === "DIMENSIONES_ILEGIBLES");
});

test("E-img: tamaño excesivo → DEMASIADO_GRANDE con el límite del servidor; sin límites se usa el acordado del bucket", async () => {
  const b = await jpeg();
  const grande = validarFotoEvidencia(b, { foto_max_bytes: 100, foto_mime_permitidos: ["image/jpeg"] });
  assert.ok(!grande.ok && grande.motivo === "DEMASIADO_GRANDE" && /> 100$/.test(grande.detalle ?? ""));
  assert.deepEqual(limitesEfectivos(null), { maxBytes: FOTO_MAX_BYTES_ACORDADO, mimes: ["image/jpeg"] });
  assert.equal(limitesEfectivos({ foto_max_bytes: null, foto_mime_permitidos: [] }).maxBytes, 3_145_728);
  const sinJpeg = validarFotoEvidencia(b, { foto_max_bytes: 3_145_728, foto_mime_permitidos: ["image/png"] });
  assert.ok(!sinJpeg.ok && sinJpeg.motivo === "MIME_NO_PERMITIDO");
  for (const m of ["VACIA", "DEMASIADO_GRANDE", "NO_ES_JPEG", "MIME_NO_PERMITIDO", "DIMENSIONES_ILEGIBLES"] as const) {
    assert.doesNotMatch(mensajeRechazoFoto(m), /guardad|verificad|subid/i);
  }
});

/* ---------------- RPC de foto: cuerpos literales del SQL instalado ---------------- */

const RUTA = `11111111-1111-4111-8111-111111111111/${ID_C}/${ID_F}.jpg`;

test("E-rpc: captura_foto_solicitar → AUTORIZADA con bucket y ruta DEL SERVIDOR; recuperada CONFIRMADA; FOTO_EN_CURSO/FOTO_YA_CONFIRMADA son estados, no errores; NO_AUTORIZADO sí es error", async () => {
  const args = { p_captura_id: ID_C, p_foto_id: ID_F, p_tipo: "INE_FRENTE" as const, p_mime: "image/jpeg", p_bytes: 1000, p_sha256: "a".repeat(64), p_reemplazar: false };
  const ok = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: true, recuperada: false, foto_id: ID_F, bucket: "bc-capturas-privadas", object_path: RUTA, estado: "AUTORIZADA", version: 1, max_bytes: 3145728, upsert: false }, error: null } }), args);
  assert.deepEqual(ok, { kind: "AUTORIZADA", foto_id: ID_F, bucket: "bc-capturas-privadas", object_path: RUTA, version: 1, recuperada: false, max_bytes: 3145728 });

  const rec = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: true, recuperada: true, foto_id: ID_F, bucket: "bc-capturas-privadas", object_path: RUTA, estado: "CONFIRMADA", version: 1 }, error: null } }), args);
  assert.equal(rec.kind, "YA_CONFIRMADA_MISMA");
  const reem = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: true, recuperada: true, foto_id: ID_F, bucket: "bc-capturas-privadas", object_path: RUTA, estado: "REEMPLAZADA", version: 1 }, error: null } }), args);
  assert.equal(reem.kind, "REEMPLAZADA_MISMA");
  const rech = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: true, recuperada: true, foto_id: ID_F, bucket: "bc-capturas-privadas", object_path: RUTA, estado: "RECHAZADA", version: 1 }, error: null } }), args);
  assert.equal(rech.kind, "RECHAZADA_MISMA");

  const recA = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: true, recuperada: true, foto_id: ID_F, bucket: "bc-capturas-privadas", object_path: RUTA, estado: "AUTORIZADA", version: 1 }, error: null } }), args);
  assert.ok(recA.kind === "AUTORIZADA" && recA.recuperada, "misma foto, ruta ya concedida: se reutiliza");

  const curso = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: false, codigo: "FOTO_EN_CURSO", foto_id: "otra", bucket: "b", object_path: "p", version: 1 }, error: null } }), args);
  assert.equal(curso.kind, "OTRA_EN_CURSO");
  const conf = await solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: false, codigo: "FOTO_YA_CONFIRMADA", foto_id: "otra", version: 1 }, error: null } }), args);
  assert.equal(conf.kind, "OTRA_YA_CONFIRMADA");

  await assert.rejects(solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: false, codigo: "NO_AUTORIZADO" }, error: null } }), args), (e: unknown) => e instanceof ErrorApi && e.codigo === "NO_AUTORIZADO");
  await assert.rejects(solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: false, codigo: "CONTRATO_INVALIDO", detalle: "bytes" }, error: null } }), args), (e: unknown) => e instanceof ErrorApi && e.codigo === "CONTRATO_INVALIDO" && e.detalle === "bytes");
  await assert.rejects(solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: { ok: true, foto_id: ID_F, version: 1 }, error: null } }), args), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA", "sin bucket/ruta del servidor no hay autorización");
  await assert.rejects(solicitarFoto(puertoMock({ "public.captura_foto_solicitar": { data: null, error: null } }, { sesion: false }), args), (e: unknown) => e instanceof ErrorApi && e.codigo === "SIN_SESION");
});

test("E-rpc: captura_foto_confirmar → CONFIRMADA con verificacion_contenido PENDIENTE; FOTO_PENDIENTE; FOTO_RECHAZADA con motivo; recuperada RECHAZADA", async () => {
  const c = await confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: true, recuperada: false, foto_id: ID_F, estado: "CONFIRMADA", bytes_verificados: 1000, mime_verificado: "image/jpeg", verificacion_contenido: "PENDIENTE", hora_servidor: "x" }, error: null } }), ID_F);
  assert.deepEqual(c, { kind: "CONFIRMADA", foto_id: ID_F, bytes_verificados: 1000, mime_verificado: "image/jpeg", verificacion_contenido: "PENDIENTE", recuperada: false });
  const p = await confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: false, codigo: "FOTO_PENDIENTE", foto_id: ID_F, estado: "AUTORIZADA", hora_servidor: "x" }, error: null } }), ID_F);
  assert.equal(p.kind, "PENDIENTE");
  const r = await confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: false, codigo: "FOTO_RECHAZADA", detalle: "TAMANO_FUERA_DE_LIMITE" }, error: null } }), ID_F);
  assert.deepEqual(r, { kind: "RECHAZADA", foto_id: ID_F, motivo: "TAMANO_FUERA_DE_LIMITE" });
  const ya = await confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: true, recuperada: true, foto_id: ID_F, estado: "CONFIRMADA", bytes_verificados: 1, rechazo_motivo: null }, error: null } }), ID_F);
  assert.deepEqual(ya, { kind: "YA_CONFIRMADA", foto_id: ID_F, bytes_verificados: 1 });
  const re = await confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: true, recuperada: true, foto_id: ID_F, estado: "REEMPLAZADA", bytes_verificados: 1, rechazo_motivo: null }, error: null } }), ID_F);
  assert.deepEqual(re, { kind: "REEMPLAZADA", foto_id: ID_F, bytes_verificados: 1 }, "REEMPLAZADA no es CONFIRMADA");
  await assert.rejects(confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: true, recuperada: true, foto_id: ID_F, estado: "AUTORIZADA" }, error: null } }), ID_F), (e: unknown) => e instanceof ErrorApi && e.codigo === "RESPUESTA_INVALIDA", "un estado recuperado distinto no se inventa");
  const rr = await confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: false, recuperada: true, foto_id: ID_F, estado: "RECHAZADA", bytes_verificados: 5, rechazo_motivo: "MIME_NO_PERMITIDO" }, error: null } }), ID_F);
  assert.deepEqual(rr, { kind: "RECHAZADA", foto_id: ID_F, motivo: "MIME_NO_PERMITIDO" });
  await assert.rejects(confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: { ok: false, codigo: "NO_AUTORIZADO" }, error: null } }), ID_F), (e: unknown) => e instanceof ErrorApi && e.codigo === "NO_AUTORIZADO");
  await assert.rejects(confirmarFoto(puertoMock({ "public.captura_foto_confirmar": { data: null, error: { message: "Failed to fetch" } } }), ID_F), (e: unknown) => e instanceof ErrorApi && e.codigo === "RED");
});

test("E-storage: clasificación del error de storage-js: 409 ya existe, 401 sesión, 413 tamaño, 403 denegada, red incierta", () => {
  assert.deepEqual(clasificarErrorStorage({ statusCode: "409", message: "The resource already exists" }), { kind: "YA_EXISTE" });
  assert.deepEqual(clasificarErrorStorage({ status: 409, code: "ResourceAlreadyExists" }), { kind: "YA_EXISTE" });
  assert.deepEqual(clasificarErrorStorage({ statusCode: "401", message: "invalid JWT" }), { kind: "AUTH" });
  assert.deepEqual(clasificarErrorStorage({ statusCode: "413", message: "The object exceeded the maximum allowed size" }), { kind: "DEMASIADO_GRANDE" });
  assert.deepEqual(clasificarErrorStorage({ statusCode: "403", message: "new row violates row-level security policy" }), { kind: "DENEGADA", codigo: "403" });
  assert.deepEqual(clasificarErrorStorage({ status: 400, code: "InvalidMimeType" }), { kind: "DENEGADA", codigo: "InvalidMimeType" });
  assert.deepEqual(clasificarErrorStorage({ message: "Failed to fetch", name: "StorageUnknownError" }), { kind: "INCIERTA", codigo: "RED" });
  assert.deepEqual(clasificarErrorStorage({ statusCode: "503" }), { kind: "INCIERTA", codigo: "503" });
});

test("E-acuse: Promoción expone fotos[].contenido (única fuente de 'verificada'); Defensa sólo foto PENDIENTE/CONFIRMADA/RECHAZADA/SIN_FOTO", () => {
  const f = fotosDeAcusePromocion({ captura_id: ID_C, fotos: [{ tipo: "INE_FRENTE", foto_id: ID_F, version: 1, estado: "CONFIRMADA", contenido: "VERIFICADO" }, { tipo: "OTRA", foto_id: "x", version: 1, estado: "AUTORIZADA", contenido: "PENDIENTE" }] });
  assert.equal(f?.length, 2);
  assert.equal(f?.[0]?.verificacion, "VERIFICADO");
  assert.equal(f?.[1]?.verificacion, "PENDIENTE");
  assert.deepEqual(fotosDeAcusePromocion({ captura_id: ID_C }), null);
  assert.equal(fotosDeAcusePromocion({ fotos: [{ foto_id: ID_F, tipo: "OTRA", estado: "CONFIRMADA", contenido: "RARO" }] })?.[0]?.verificacion, "DESCONOCIDA");
  assert.equal(fotoDeAcuseDefensa({ foto: "CONFIRMADA" }), "CONFIRMADA");
  assert.equal(fotoDeAcuseDefensa({ foto: "VERIFICADO" }), null, "Defensa no dice nada de verificación");
  assert.equal(fotoDeAcuseDefensa({}), null);
});
