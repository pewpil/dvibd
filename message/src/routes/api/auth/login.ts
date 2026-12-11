import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import { authenticate, startSession } from "../../../server/auth";
import {
  clientIp,
  hasJsonContentType,
  isCrossOrigin,
  isJsonBodyTooLarge,
  jsonError,
  noStoreJson,
  payloadTooLarge,
  readJsonObject,
  tooManyRequests,
} from "../../../server/http";
import { checkRateLimit, type RateLimitResult } from "../../../server/rateLimit";
import type { AuthUser } from "../../../server/user";

const LOGIN_WINDOW_SECONDS: number = 900;
const LOGIN_ATTEMPT_LIMIT: number = 10;

const loginSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().min(1).max(320),
    password: z.string().min(1).max(64),
  })
  .strict();

// POST /api/auth/login
export const POST: APIHandler = async (event: APIEvent): Promise<Response> => {
  const request: Request = event.request;

  if (!hasJsonContentType(request)) {
    return jsonError("Expected a JSON login payload.", 415);
  }
  if (isCrossOrigin(request)) {
    return jsonError("Cross-origin login requests are not allowed.", 403);
  }
  if (isJsonBodyTooLarge(request)) {
    return payloadTooLarge();
  }

  const ipLimit: RateLimitResult = await checkRateLimit(
    `message:login:ip:${clientIp(request)}`,
    LOGIN_ATTEMPT_LIMIT,
    LOGIN_WINDOW_SECONDS,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  const body = await readJsonObject(request);
  if (!body.ok) {
    return body.reason === "too-large"
      ? payloadTooLarge()
      : jsonError("Invalid login payload.", 400);
  }
  const parsed = loginSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonError("Invalid login payload.", 400);
  }

  const user: AuthUser | null = await authenticate(
    parsed.data.identifier,
    parsed.data.password,
  );
  if (user === null) {
    // Tradeoff: the IP limit above is the pre-auth throttle. This counter
    // only increments after a failed password, so a correct password is
    // never locked out by failed attempts against the account. scrypt cost
    // and the IP window are the brute-force controls; distributed IPs can
    // still keep guessing. x-nf-client-connection-ip is trusted on Netlify;
    // the X-Forwarded-For fallback is best-effort.
    const identifierLimit: RateLimitResult = await checkRateLimit(
      `message:login:identifier:${parsed.data.identifier}`,
      LOGIN_ATTEMPT_LIMIT,
      LOGIN_WINDOW_SECONDS,
    );
    if (!identifierLimit.allowed) {
      return tooManyRequests(identifierLimit.retryAfterSeconds);
    }
    return jsonError("Invalid credentials.", 401);
  }

  await startSession(user.id);
  return noStoreJson({ user });
};
