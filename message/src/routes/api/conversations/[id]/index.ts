import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import {
  currentUser,
  forbidden,
  hasJsonContentType,
  idParam,
  isCrossOrigin,
  isJsonBodyTooLarge,
  jsonError,
  noStoreJson,
  notFound,
  payloadTooLarge,
  unauthorized,
} from "../../../../server/api";
import { setMute } from "../../../../server/conversations";
import type { AuthUser } from "../../../../server/user";

const muteSchema = z
  .object({
    isMuted: z.boolean(),
  })
  .strict();

// PATCH /api/conversations/[id]
export const PATCH: APIHandler = async (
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

  const conversationId: string | null = idParam(event);
  if (conversationId === null) {
    return notFound();
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid mute payload.", 400);
  }
  const parsed = muteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Invalid mute payload.", 400);
  }

  const updated: boolean = await setMute(
    user.id,
    conversationId,
    parsed.data.isMuted,
  );
  if (!updated) {
    return forbidden();
  }
  return noStoreJson({ ok: true });
};
