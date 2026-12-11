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
import { leaveChannel } from "../../../../server/conversations";
import type { AuthUser } from "../../../../server/user";

// POST /api/conversations/[id]/leave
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

  const left: boolean = await leaveChannel(user.id, conversationId);
  if (!left) {
    return forbidden();
  }
  return noStoreJson({ ok: true });
};
