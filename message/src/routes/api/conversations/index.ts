import type { APIHandler } from "filesystem-routing/api";
import {
  currentUser,
  noStoreJson,
  unauthorized,
} from "../../../server/api";
import { getWorkspace } from "../../../server/conversations";
import type { AuthUser } from "../../../server/user";
import type { WorkspaceDTO } from "../../../types/message";

// GET /api/conversations
export const GET: APIHandler = async (): Promise<Response> => {
  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }
  const workspace: WorkspaceDTO = await getWorkspace(user.id);
  return noStoreJson(workspace);
};
