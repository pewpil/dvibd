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
import { joinChannel } from "../../../../server/conversations";
import type { AuthUser } from "../../../../server/user";
import type { ConversationDTO } from "../../../../types/message";

// POST /api/conversations/[id]/join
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

  const conversation: ConversationDTO | null = await joinChannel(
    user.id,
    conversationId,
  );
  if (conversation === null) {
    return forbidden();
  }
  return noStoreJson({ conversation: conversation });
};
