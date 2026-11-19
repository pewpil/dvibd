import { cookies } from "next/headers";
import { z } from "zod";
import { genSalt, hash } from "bcrypt";
import { Prisma } from "../../../../server/generated/client.mts";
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
import { USER_SELECT, type SafeUser } from "../../../../server/user";
import { generateMessageDemoContent } from "../../../../server/demoContent";

const signupSchema = z
  .object({
    displayName: z.string().min(1).max(64),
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

function fail(message: string, status: number): Response {
  return Response.json(
    { error: message },
    { status: status, headers: { "cache-control": "no-store" } },
  );
}

// POST /api/signup
export async function POST(request: Request): Promise<Response> {
  if (!hasJsonContentType(request)) {
    return fail("Expected a JSON signup payload.", 415);
  }
  if (isCrossOrigin(request)) {
    return fail("Cross-origin signup requests are not allowed.", 403);
  }

  const ipLimit = await checkRateLimit(
    `message:signup:ip:${clientIp(request)}`,
    5,
    3600,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid signup payload.", 400);
  }
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return fail("Invalid signup payload.", 400);
  }

  const username: string = parsed.data.username;
  const email: string = parsed.data.email;

  const salt: string = await genSalt(12);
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
      return fail("Username or email already taken.", 409);
    }
    throw error;
  }

  try {
    await generateMessageDemoContent(user.id);
  } catch {}

  const accessToken: string = await issueAccessToken(user.id);
  const refreshToken: string = await issueRefreshToken(user.id);
  const cookieStore: Awaited<ReturnType<typeof cookies>> = await cookies();
  cookieStore.set(SESSION_COOKIE, refreshToken, SESSION_COOKIE_OPTIONS);

  return Response.json(
    { user: user, accessToken: accessToken },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}
