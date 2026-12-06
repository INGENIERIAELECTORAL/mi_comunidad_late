import { GoogleGenAI } from "@google/genai";
import { verifyCapturista } from "@/lib/auth/server";
import { cuentaPuedeCapturar } from "@/lib/auth/cuenta";
import { assertAllowedOrigin } from "@/lib/security/origin";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { getServerEnv } from "@/lib/env";
import { ImageRejection, readSingleImagePart } from "@/lib/image/server";
import { safeLog } from "@/lib/logging/safe-log";
import { OcrInvalidResponseError, runOcr, type InteractionsClient } from "@/lib/ocr/gemini";
import { RequestTimeoutError } from "@/lib/net/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const OCR_TIMEOUT_MS = 25_000;
const NO_STORE = { "Cache-Control": "no-store" } as const;

function json(body: unknown, status: number, extraHeaders: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...NO_STORE, ...extraHeaders } });
}

let genai: GoogleGenAI | undefined;

function getClient(apiKey: string): InteractionsClient {
  genai ??= new GoogleGenAI({ apiKey });
  return genai as unknown as InteractionsClient;
}

function upstreamStatus(error: unknown): number | null {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return null;
}

/**
 * OCR transitorio (heredado del donador). La fotografía NUNCA se guarda: ni en
 * Supabase, ni en disco, ni en logs. El Base64 se construye sólo aquí, en
 * memoria, para el SDK, y la referencia se suelta al terminar. Gemini y su
 * clave viven únicamente en este proceso de servidor.
 */
export async function POST(request: Request) {
  const started = Date.now();
  let bytesReceived = 0;
  try {
    assertAllowedOrigin(request);
    const user = await verifyCapturista(request);
    const env = getServerEnv();
    enforceRateLimit(`ocr:${user.authId}`, env.OCR_RATE_LIMIT_PER_MINUTE);

    // Sólo cuentas activas con permiso CAPTURAR pueden gastar lecturas.
    const cuenta = await cuentaPuedeCapturar(user.authId, user.token);
    if (!cuenta.permitido) {
      safeLog({ event: "ocr_rejected", errorCode: `CUENTA_${cuenta.motivo}` });
      return json({ error: cuenta.motivo === "NO_VERIFICABLE" ? "ACCOUNT_UNVERIFIABLE" : "FORBIDDEN" }, cuenta.motivo === "NO_VERIFICABLE" ? 503 : 403, cuenta.motivo === "NO_VERIFICABLE" ? { "Retry-After": "5" } : {});
    }

    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.split(";", 1)[0]?.trim().startsWith("multipart/form-data")) {
      return json({ error: "CONTENT_TYPE" }, 415);
    }

    const checked = await readSingleImagePart(request);
    bytesReceived = checked.bytes.byteLength;

    let base64 = Buffer.from(checked.bytes).toString("base64");
    let result;
    try {
      result = await runOcr(getClient(env.GEMINI_API_KEY), {
        model: env.GEMINI_MODEL,
        image: { mime: checked.mime, base64 },
        timeoutMs: OCR_TIMEOUT_MS,
      });
    } finally {
      base64 = "";
    }

    safeLog({
      event: "ocr_ok",
      status: result.ocr_calidad ?? "SIN_CALIDAD",
      bytes: bytesReceived,
      durationMs: Date.now() - started,
    });
    return json(result, 200);
  } catch (error) {
    if (error instanceof Response) return error;

    if (error instanceof ImageRejection) {
      safeLog({ event: "ocr_rejected", errorCode: error.code, bytes: bytesReceived, durationMs: Date.now() - started });
      return json({ error: error.code }, error.status);
    }
    if (error instanceof RequestTimeoutError) {
      safeLog({ event: "ocr_error", errorCode: "TIMEOUT", durationMs: Date.now() - started });
      return json({ error: "OCR_TIMEOUT" }, 504, { "Retry-After": "5" });
    }
    if (error instanceof OcrInvalidResponseError) {
      safeLog({ event: "ocr_error", errorCode: error.message, durationMs: Date.now() - started });
      return json({ error: "OCR_INVALID_RESPONSE" }, 502);
    }

    const status = upstreamStatus(error);
    if (status === 429) {
      safeLog({ event: "ocr_error", errorCode: "UPSTREAM_429", durationMs: Date.now() - started });
      return json({ error: "OCR_BUSY" }, 429, { "Retry-After": "5" });
    }
    safeLog({
      event: "ocr_error",
      errorCode: status ? `UPSTREAM_${status}` : "TEMPORARY",
      durationMs: Date.now() - started,
    });
    return json({ error: "OCR_TEMPORARY_ERROR" }, 503, { "Retry-After": "5" });
  }
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}
