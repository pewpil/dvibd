import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { endSession } from "../../../server/auth";
import {
  isCrossOrigin,
  jsonError,
  noStoreJson,
} from "../../../server/http";

// POST /api/auth/logout
export const POST: APIHandler = async (event: APIEvent): Promise<Response> => {
  if (isCrossOrigin(event.request)) {
    return jsonError("Cross-origin logout requests are not allowed.", 403);
  }

  await endSession();
  return noStoreJson({ ok: true });
};
