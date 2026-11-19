import type { APIEvent } from "@solidjs/start/server";
import { setCookie } from "h3";
import { z } from "zod";
import { compare } from "bcrypt";
import type { User } from "../../../server/generated/client.mts";
import { prisma } from "../../../server/db";
import { noStoreJson } from "../../../server/http";
import {
  checkRateLimit,
  clientIp,
  tooManyRequests,
  type RateLimitResult,
} from "../../../server/rateLimit";
import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  issueAccessToken,
  issueRefreshToken,
} from "../../../server/tokens";
import { USER_SELECT, toSafeUser } from "../../../server/user";

const LOGIN_WINDOW_SECONDS: number = 900;
const LOGIN_ATTEMPT_LIMIT: number = 10;

const DUMMY_PASSWORD_HASH: string =
  "$2b$12$et8L5./P8opj7PMdSigf.eq7fdC8DdhIeiDl5d1Nd3HbRhxzGTaUS";

const loginSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().min(1).max(320),
    password: z.string().min(1).max(64),
  })
  .strict();

// POST /login
export async function POST(event: APIEvent): Promise<Response> {
  const ipLimit: RateLimitResult = await checkRateLimit(
    `social:login:ip:${clientIp(event.request)}`,
    LOGIN_ATTEMPT_LIMIT,
    LOGIN_WINDOW_SECONDS,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await event.request.json();
  } catch {
    return noStoreJson({ error: "Invalid login payload." }, { status: 400 });
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return noStoreJson({ error: "Invalid login payload." }, { status: 400 });
  }

  const identifier: string = parsed.data.identifier;
  const identifierLimit: RateLimitResult = await checkRateLimit(
    `social:login:identifier:${identifier}`,
    LOGIN_ATTEMPT_LIMIT,
    LOGIN_WINDOW_SECONDS,
  );
  if (!identifierLimit.allowed) {
    return tooManyRequests(identifierLimit.retryAfterSeconds);
  }

  let found: User | null;
  if (identifier.includes("@")) {
    found = await prisma.user.findUnique({ where: { email: identifier } });
    if (found === null) {
      found = await prisma.user.findUnique({ where: { username: identifier } });
    }
  } else {
    found = await prisma.user.findUnique({ where: { username: identifier } });
  }

  const passwordHash: string = found?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const matches: boolean = await compare(parsed.data.password, passwordHash);
  if (!found || !matches) {
    return noStoreJson({ error: "Invalid credentials." }, { status: 401 });
  }

  const accessToken: string = await issueAccessToken(found.id);
  const refreshToken: string = await issueRefreshToken(found.id);
  setCookie(event.nativeEvent, SESSION_COOKIE, refreshToken, SESSION_COOKIE_OPTIONS);

  return noStoreJson({ user: toSafeUser(found), accessToken: accessToken });
}
