import type { APIEvent, APIHandler } from "filesystem-routing/api";
import {
  currentUser,
  forbidden,
  idParam,
  noStoreJson,
  unauthorized,
} from "../../../../server/api";
import { getConversationInfo } from "../../../../server/conversations";
import type { AuthUser } from "../../../../server/user";
import type { ConversationInfoDTO } from "../../../../types/message";

// GET /api/conversations/[id]/info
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
  const info: ConversationInfoDTO | null = await getConversationInfo(
    user.id,
    conversationId,
  );
  if (info === null) {
    return forbidden();
  }
  return noStoreJson(info);
};
