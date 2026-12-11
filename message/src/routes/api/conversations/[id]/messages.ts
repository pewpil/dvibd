import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import {
  currentUser,
  forbidden,
  hasJsonContentType,
  idParam,
  isCrossOrigin,
  jsonError,
  noStoreJson,
  unauthorized,
} from "../../../../server/api";
import { canAccessConversation } from "../../../../server/conversations";
import {
  checkRateLimit,
  tooManyRequests,
  type RateLimitResult,
} from "../../../../server/rateLimit";
import { getMessages, sendMessage } from "../../../../server/messages";
import type { AuthUser } from "../../../../server/user";
import type { MessageDTO, MessagesResponse } from "../../../../types/message";

const MAX_SEND_PAYLOAD_BYTES: number = 1048576;

const beforeSchema = z.coerce.date();

const sendSchema = z
  .object({
    text: z.string().optional(),
    uploadIds: z.array(z.string().min(1)).max(5).optional(),
  })
  .strict();

// GET /api/conversations/[id]/messages
export const GET: APIHandler = async (
  event: APIEvent,
): Promise<Response> => {
  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  const conversationId: string | null = idParam(event);
  if (conversationId === null) {
    return forbidden();
  }

  const url: URL = new URL(event.request.url);
  const beforeRaw: string | null = url.searchParams.get("before");
  let before: Date | undefined = undefined;
  if (beforeRaw !== null) {
    const parsedDate = beforeSchema.safeParse(beforeRaw);
    if (!parsedDate.success) {
      return jsonError("Invalid before cursor.", 400);
    }
    before = parsedDate.data;
  }

  const response: MessagesResponse | null = await getMessages(
    user.id,
    conversationId,
    before,
  );
  if (response === null) {
    return forbidden();
  }
  return noStoreJson(response);
};

// POST /api/conversations/[id]/messages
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

  const contentLength: string | null = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared: number = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_SEND_PAYLOAD_BYTES) {
      return jsonError("Message payload is too large.", 413);
    }
  }

  const sendLimit: RateLimitResult = await checkRateLimit(
    `message:messages:send:${user.id}`,
    120,
    60,
  );
  if (!sendLimit.allowed) {
    return tooManyRequests(sendLimit.retryAfterSeconds);
  }

  const conversationId: string | null = idParam(event);
  if (conversationId === null) {
    return forbidden();
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid message payload.", 400);
  }
  if (typeof body === "object" && body !== null) {
    const candidate: { uploadIds?: unknown } = body as { uploadIds?: unknown };
    if (Array.isArray(candidate.uploadIds) && candidate.uploadIds.length > 5) {
      return jsonError("A message can include at most 5 attachments.", 400);
    }
  }
  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Invalid message payload.", 400);
  }

  const allowed: boolean = await canAccessConversation(
    user.id,
    conversationId,
  );
  if (!allowed) {
    return forbidden();
  }

  const message: MessageDTO | null = await sendMessage(
    user.id,
    conversationId,
    parsed.data.text ?? "",
    parsed.data.uploadIds ?? [],
  );
  if (message === null) {
    return jsonError(
      "Message could not be sent. Check the text and attachments.",
      400,
    );
  }
  return noStoreJson({ message: message }, { status: 201 });
};
