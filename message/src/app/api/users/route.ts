import { currentUser, unauthorized } from "../../../server/api";
import { searchUsers } from "../../../server/conversations";
import { checkRateLimit, tooManyRequests } from "../../../server/rateLimit";
import type { MessageUserDTO } from "../../../types/message";

// GET /api/users
export async function GET(request: Request): Promise<Response> {
  const user = await currentUser();
  if (user === null) {
    return unauthorized();
  }

  const searchLimit = await checkRateLimit(
    `message:users:search:${user.id}`,
    120,
    60,
  );
  if (!searchLimit.allowed) {
    return tooManyRequests(searchLimit.retryAfterSeconds);
  }

  const query: string = (
    new URL(request.url).searchParams.get("query") ?? ""
  ).trim();
  if (query.length > 100) {
    return Response.json({ error: "Search query is too long." }, { status: 400 });
  }
  const users: MessageUserDTO[] = await searchUsers(user.id, query);
  return Response.json({ users: users });
}
