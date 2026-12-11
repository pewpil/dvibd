import "server-only";
import type { APIEvent } from "filesystem-routing/api";
import { z } from "zod";
import { getSessionUser } from "./auth";
import { jsonError } from "./http";
import type { AuthUser } from "./user";

export {
  clientIp,
  hasJsonContentType,
  isCrossOrigin,
  isJsonBodyTooLarge,
  noStoreJson,
  payloadTooLarge,
  tooManyRequests,
} from "./http";
export { jsonError };

/** The signed-in user for the current request, or null without a session. */
export async function currentUser(): Promise<AuthUser | null> {
  return await getSessionUser();
}

export function unauthorized(): Response {
  return jsonError("Sign in required.", 401);
}

export function forbidden(): Response {
  return jsonError("You do not have access to this conversation.", 403);
}

export function notFound(): Response {
  return jsonError("Conversation not found.", 404);
}

const ID_PARAM_SCHEMA = z.object({ id: z.string().min(1).max(64) });

/**
 * Read and validate the `[id]` route parameter. Returns null when the event
 * carries no valid id, which callers answer as a missing resource.
 */
export function idParam(event: APIEvent): string | null {
  const parsed = ID_PARAM_SCHEMA.safeParse(event.params);
  return parsed.success ? parsed.data.id : null;
}
