import type { APIEvent, APIHandler } from "filesystem-routing/api";
import {
  currentUser,
  forbidden,
  idParam,
  isCrossOrigin,
  jsonError,
  noStoreJson,
  unauthorized,
} from "../../../../server/api";
import { canAccessConversation } from "../../../../server/conversations";
import { markRead } from "../../../../server/messages";
import type { AuthUser } from "../../../../server/user";

// POST /api/conversations/[id]/read
export const POST: APIHandler = async (
  event: APIEvent,
): Promise<Response> => {
  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  if (isCrossOrigin(event.request)) {
    return jsonError("Cross-origin requests are not allowed.", 403);
  }
  const conversationId: string | null = idParam(event);
  if (conversationId === null) {
    return forbidden();
  }

  const allowed: boolean = await canAccessConversation(
    user.id,
    conversationId,
  );
  if (!allowed) {
    return forbidden();
  }
  const marked: boolean = await markRead(user.id, conversationId);
  if (!marked) {
    return forbidden();
  }
  return noStoreJson({ ok: true });
};
