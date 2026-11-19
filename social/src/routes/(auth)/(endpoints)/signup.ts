import type { APIEvent } from "@solidjs/start/server";
import { setCookie } from "h3";
import { z } from "zod";
import { genSalt, hash } from "bcrypt";
import { Prisma } from "../../../server/generated/client.mts";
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
import { USER_SELECT, toSafeUser, type SafeUser } from "../../../server/user";
import { generateDemoContent } from "../../../server/demoContent";
import { MAX_DISPLAY_NAME_LENGTH } from "../../../types/social";

const SIGNUP_WINDOW_SECONDS: number = 3600;
const SIGNUP_ATTEMPT_LIMIT: number = 5;
const PASSWORD_HASH_ROUNDS: number = 12;

const signupSchema = z
  .object({
    displayName: z.string().min(1).max(MAX_DISPLAY_NAME_LENGTH),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,30}$/),
    email: z.string().trim().toLowerCase().pipe(z.email()),
    password: z.string().min(8).max(64),
  })
  .strict();

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

// POST /signup
export async function POST(event: APIEvent): Promise<Response> {
  const ipLimit: RateLimitResult = await checkRateLimit(
    `social:signup:ip:${clientIp(event.request)}`,
    SIGNUP_ATTEMPT_LIMIT,
    SIGNUP_WINDOW_SECONDS,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await event.request.json();
  } catch {
    return noStoreJson({ error: "Invalid signup payload." }, { status: 400 });
  }
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return noStoreJson({ error: "Invalid signup payload." }, { status: 400 });
  }

  const username: string = parsed.data.username;
  const email: string = parsed.data.email;

  const salt: string = await genSalt(PASSWORD_HASH_ROUNDS);
  const passwordHash: string = await hash(parsed.data.password, salt);

  let user: SafeUser;
  try {
    user = await prisma.user.create({
      data: {
        displayName: parsed.data.displayName,
        username: username,
        email: email,
        passwordHash: passwordHash,
      },
      select: USER_SELECT,
    });
  } catch (error: unknown) {
    if (isUniqueViolation(error)) {
      return noStoreJson(
        { error: "Username or email already taken." },
        { status: 409 },
      );
    }
    throw error;
  }

  try {
    await generateDemoContent(user.id);
  } catch (error: unknown) {
    console.error("Demo content generation failed.", error);
  }

  const accessToken: string = await issueAccessToken(user.id);
  const refreshToken: string = await issueRefreshToken(user.id);
  setCookie(event.nativeEvent, SESSION_COOKIE, refreshToken, SESSION_COOKIE_OPTIONS);

  return noStoreJson({ user: user, accessToken: accessToken }, { status: 201 });
}
