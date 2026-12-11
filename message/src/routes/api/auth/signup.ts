import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import {
  createUser,
  startSession,
  UniqueUserError,
} from "../../../server/auth";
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
import { generateMessageDemoContent } from "../../../server/demoContent";
import type { AuthUser } from "../../../server/user";

const SIGNUP_WINDOW_SECONDS: number = 3600;
const SIGNUP_ATTEMPT_LIMIT: number = 5;

const signupSchema = z
  .object({
    displayName: z.string().min(1).max(64),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,30}$/),
    email: z.string().trim().toLowerCase().pipe(z.email()),
    password: z.string().min(8).max(64),
  })
  .strict();

// POST /api/auth/signup
export const POST: APIHandler = async (event: APIEvent): Promise<Response> => {
  const request: Request = event.request;

  if (!hasJsonContentType(request)) {
    return jsonError("Expected a JSON signup payload.", 415);
  }
  if (isCrossOrigin(request)) {
    return jsonError("Cross-origin signup requests are not allowed.", 403);
  }
  if (isJsonBodyTooLarge(request)) {
    return payloadTooLarge();
  }

  const ipLimit: RateLimitResult = await checkRateLimit(
    `message:signup:ip:${clientIp(request)}`,
    SIGNUP_ATTEMPT_LIMIT,
    SIGNUP_WINDOW_SECONDS,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  const body = await readJsonObject(request);
  if (!body.ok) {
    return body.reason === "too-large"
      ? payloadTooLarge()
      : jsonError("Invalid signup payload.", 400);
  }
  const parsed = signupSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonError("Invalid signup payload.", 400);
  }

  let user: AuthUser;
  try {
    user = await createUser({
      displayName: parsed.data.displayName,
      username: parsed.data.username,
      email: parsed.data.email,
      password: parsed.data.password,
    });
  } catch (error: unknown) {
    if (error instanceof UniqueUserError) {
      return jsonError("Username or email already taken.", 409);
    }
    throw error;
  }

  try {
    await generateMessageDemoContent(user.id);
  } catch (error: unknown) {
    console.error("Message demo content generation failed.", error);
  }

  await startSession(user.id);
  return noStoreJson({ user }, { status: 201 });
};
