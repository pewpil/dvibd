import { cookies } from "next/headers";
import { z } from "zod";
import { compare } from "bcrypt";
import type { User } from "../../../../server/generated/client.mts";
import { prisma } from "../../../../server/db";
import { hasJsonContentType, isCrossOrigin } from "../../../../server/api";
import {
  checkRateLimit,
  clientIp,
  tooManyRequests,
} from "../../../../server/rateLimit";
import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  issueAccessToken,
  issueRefreshToken,
} from "../../../../server/tokens";
import { toSafeUser } from "../../../../server/user";

const DUMMY_PASSWORD_HASH: string =
  "$2b$12$NS.E1F6lmG8zmQmALtqou.cpUbJ6Z8w9WOi1lnUMhMeZqxFbsTJE2";

const loginSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().min(1).max(320),
    password: z.string().min(1).max(64),
  })
  .strict();

async function findUserByIdentifier(identifier: string): Promise<User | null> {
  if (identifier.includes("@")) {
    const byEmail: User | null = await prisma.user.findUnique({
      where: { email: identifier },
    });
    if (byEmail !== null) {
      return byEmail;
    }
  }
  return await prisma.user.findUnique({ where: { username: identifier } });
}

function fail(message: string, status: number): Response {
  return Response.json(
    { error: message },
    { status: status, headers: { "cache-control": "no-store" } },
  );
}

// POST /api/login
export async function POST(request: Request): Promise<Response> {
  if (!hasJsonContentType(request)) {
    return fail("Expected a JSON login payload.", 415);
  }
  if (isCrossOrigin(request)) {
    return fail("Cross-origin login requests are not allowed.", 403);
  }

  const ipLimit = await checkRateLimit(
    `message:login:ip:${clientIp(request)}`,
    10,
    900,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid login payload.", 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return fail("Invalid login payload.", 400);
  }

  const identifier: string = parsed.data.identifier;
  const identifierLimit = await checkRateLimit(
    `message:login:identifier:${identifier}`,
    10,
    900,
  );
  if (!identifierLimit.allowed) {
    return tooManyRequests(identifierLimit.retryAfterSeconds);
  }

  const found: User | null = await findUserByIdentifier(identifier);

  const passwordHash: string = found?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const matches: boolean = await compare(parsed.data.password, passwordHash);
  if (!found || !matches) {
    return fail("Invalid credentials.", 401);
  }

  const accessToken: string = await issueAccessToken(found.id);
  const refreshToken: string = await issueRefreshToken(found.id);
  const cookieStore: Awaited<ReturnType<typeof cookies>> = await cookies();
  cookieStore.set(SESSION_COOKIE, refreshToken, SESSION_COOKIE_OPTIONS);

  return Response.json(
    { user: toSafeUser(found), accessToken: accessToken },
    { headers: { "cache-control": "no-store" } },
  );
}
