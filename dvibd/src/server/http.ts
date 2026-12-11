import "server-only";

const JSON_MEDIA_TYPE: string = "application/json";
const SAFE_FETCH_SITES: ReadonlySet<string> = new Set<string>([
  "same-origin",
  "none",
]);
const UNKNOWN_CLIENT_IP: string = "unknown";

/** Default ceiling for a JSON request body, matched by `content-length`. */
export const MAX_JSON_BODY_BYTES: number = 262144;

export function hasJsonContentType(request: Request): boolean {
  const contentType: string | null = request.headers.get("content-type");
  if (contentType === null) {
    return false;
  }
  const mediaType: string =
    contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === JSON_MEDIA_TYPE;
}

export function isCrossOrigin(request: Request): boolean {
  const origin: string | null = request.headers.get("origin");
  if (origin !== null) {
    const requestOrigin: string = new URL(request.url).origin;
    if (origin !== requestOrigin) {
      return true;
    }
  }
  const fetchSite: string | null = request.headers.get("sec-fetch-site");
  if (
    fetchSite !== null &&
    !SAFE_FETCH_SITES.has(fetchSite.trim().toLowerCase())
  ) {
    return true;
  }
  return false;
}

export function noStoreJson(body: unknown, init?: ResponseInit): Response {
  const response: Response = Response.json(body, init);
  response.headers.set("cache-control", "no-store");
  return response;
}

export function jsonError(message: string, status: number): Response {
  return noStoreJson({ error: message }, { status });
}

export function clientIp(request: Request): string {
  const netlifyHeader: string | null = request.headers.get(
    "x-nf-client-connection-ip",
  );
  const netlifyIp: string = netlifyHeader?.trim() ?? "";
  if (netlifyIp.length > 0) {
    return netlifyIp;
  }
  const forwardedHeader: string | null = request.headers.get("x-forwarded-for");
  if (forwardedHeader !== null) {
    const first: string = forwardedHeader.split(",")[0]?.trim() ?? "";
    if (first.length > 0) {
      return first;
    }
  }
  return UNKNOWN_CLIENT_IP;
}

export function tooManyRequests(retryAfterSeconds: number): Response {
  const response: Response = noStoreJson(
    { error: "Too many requests. Please try again later." },
    { status: 429 },
  );
  response.headers.set("retry-after", String(retryAfterSeconds));
  return response;
}

/**
 * Cheap pre-read guard: a declared `content-length` over the limit is
 * rejected before the body is parsed. Chunked bodies have no declared length
 * and are only bounded by their reader.
 */
export function isJsonBodyTooLarge(
  request: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES,
): boolean {
  const contentLength: string | null = request.headers.get("content-length");
  if (contentLength === null) {
    return false;
  }
  const declaredLength: number = Number(contentLength);
  return Number.isFinite(declaredLength) && declaredLength > maxBytes;
}

export function payloadTooLarge(): Response {
  return jsonError("Payload too large.", 413);
}

export type JsonObjectRead =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; reason: "too-large" | "invalid" };

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read a JSON request body through a stream reader with a hard byte cap.
 * `content-length` is a hint a client can omit or lie about (chunked
 * transfer), so the cap is enforced while reading. The stream is cancelled
 * as soon as the cap is crossed and the body is never read twice. Only a
 * parsed JSON object is returned; arrays, primitives, and malformed JSON are
 * reported as invalid.
 */
export async function readJsonObject(
  request: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES,
): Promise<JsonObjectRead> {
  if (isJsonBodyTooLarge(request, maxBytes)) {
    return { ok: false, reason: "too-large" };
  }
  const body: ReadableStream<Uint8Array> | null = request.body;
  if (body === null) {
    return { ok: false, reason: "invalid" };
  }

  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = body.getReader();
  } catch {
    return { ok: false, reason: "invalid" };
  }

  const buffer: Uint8Array = new Uint8Array(maxBytes);
  let total: number = 0;
  try {
    while (true) {
      const result: ReadableStreamReadResult<Uint8Array> = await reader.read();
      if (result.done) {
        break;
      }
      if (total + result.value.byteLength > maxBytes) {
        try {
          await reader.cancel("Payload too large.");
        } catch {
          // The stream may already be closed or errored.
        }
        return { ok: false, reason: "too-large" };
      }
      buffer.set(result.value, total);
      total += result.value.byteLength;
    }
  } catch {
    return { ok: false, reason: "invalid" };
  } finally {
    reader.releaseLock();
  }

  let parsed: unknown;
  try {
    const text: string = new TextDecoder().decode(buffer.subarray(0, total));
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!isJsonObject(parsed)) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, value: parsed };
}
