import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import {
  currentUser,
  hasJsonContentType,
  isCrossOrigin,
  isJsonBodyTooLarge,
  jsonError,
  noStoreJson,
  payloadTooLarge,
  unauthorized,
} from "../../../server/api";
import { createDirectConversation } from "../../../server/conversations";
import {
  checkRateLimit,
  tooManyRequests,
  type RateLimitResult,
} from "../../../server/rateLimit";
import type { AuthUser } from "../../../server/user";

const directSchema = z
  .object({
    username: z.string().min(1).max(32),
  })
  .strict();

// POST /api/conversations/direct
export const POST: APIHandler = async (
  event: APIEvent,
): Promise<Response> => {
  const request: Request = event.request;

  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  if (isCrossOrigin(request)) {
    return jsonError("Cross-origin requests are not allowed.", 403);
  }
  if (!hasJsonContentType(request)) {
    return jsonError("Expected a JSON payload.", 415);
  }
  if (isJsonBodyTooLarge(request)) {
    return payloadTooLarge();
  }

  const directLimit: RateLimitResult = await checkRateLimit(
    `message:conversations:direct:${user.id}`,
    20,
    60,
  );
  if (!directLimit.allowed) {
    return tooManyRequests(directLimit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid direct conversation payload.", 400);
  }
  const parsed = directSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Invalid direct conversation payload.", 400);
  }

  const conversationId: string | null = await createDirectConversation(
    user.id,
    parsed.data.username,
  );
  if (conversationId === null) {
    return jsonError("This conversation cannot be started.", 400);
  }
  return noStoreJson({ conversationId: conversationId }, { status: 201 });
};
