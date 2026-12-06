export type TimedFetchOptions = {
  timeoutMs: number;
  signal?: AbortSignal | undefined;
  fetchImpl?: typeof fetch;
};

export class RequestTimeoutError extends Error {
  override readonly name = "RequestTimeoutError";
  constructor() {
    super("REQUEST_TIMEOUT");
  }
}

export class RequestAbortedError extends Error {
  override readonly name = "RequestAbortedError";
  constructor() {
    super("REQUEST_ABORTED");
  }
}

/**
 * `fetch` con timeout y cancelación (hallazgo ALTO A-03).
 *
 * Distingue explícitamente "se agotó el tiempo" de "el usuario canceló", porque
 * la cola trata cada caso distinto: el timeout vuelve a PENDIENTE con backoff,
 * la cancelación no consume intento.
 */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  options: TimedFetchOptions,
): Promise<Response> {
  const impl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);

  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    return await impl(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new RequestTimeoutError();
    if (options.signal?.aborted) throw new RequestAbortedError();
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * Timeout para clientes que no exponen `AbortSignal` (por ejemplo el SDK de Gemini).
 * Libera el temporizador siempre y deja constancia de que la petición remota
 * puede seguir viva aunque nosotros ya no la esperemos.
 */
export async function withDeadline<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new RequestTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
