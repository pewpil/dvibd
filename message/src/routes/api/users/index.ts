import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { z } from "zod";
import {
  currentUser,
  jsonError,
  noStoreJson,
  unauthorized,
} from "../../../server/api";
import { searchUsers } from "../../../server/conversations";
import {
  checkRateLimit,
  tooManyRequests,
  type RateLimitResult,
} from "../../../server/rateLimit";
import type { AuthUser } from "../../../server/user";
import type { MessageUserDTO } from "../../../types/message";

const searchQuerySchema = z.string().max(100);

// GET /api/users
export const GET: APIHandler = async (
  event: APIEvent,
): Promise<Response> => {
  const user: AuthUser | null = await currentUser();
  if (user === null) {
    return unauthorized();
  }

  const searchLimit: RateLimitResult = await checkRateLimit(
    `message:users:search:${user.id}`,
    120,
    60,
  );
  if (!searchLimit.allowed) {
    return tooManyRequests(searchLimit.retryAfterSeconds);
  }

  const rawQuery: string = (
    new URL(event.request.url).searchParams.get("query") ?? ""
  ).trim();
  const parsedQuery = searchQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return jsonError("Search query is too long.", 400);
  }
  const users: MessageUserDTO[] = await searchUsers(user.id, parsedQuery.data);
  return noStoreJson({ users: users });
};
