import { Hono, type Context, type Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { compare, genSalt, hash } from "bcrypt";
import { Prisma, type User } from "../generated/client.mts";
import { config } from "../config.ts";
import { prisma } from "../db.ts";
import { consumeRateLimit, resolveClientIp } from "../rateLimit.ts";

const ACCESS_TOKEN_TTL_SECONDS: number = 15 * 60;
const REFRESH_TOKEN_TTL_MS: number = 30 * 24 * 60 * 60 * 1000;
const REFRESH_COOKIE_MAX_AGE_SECONDS: number = 30 * 24 * 60 * 60;
const REFRESH_COOKIE_NAME: string = "dvibd.refresh";
const ACCESS_TOKEN_TYPE: string = "access";
const REFRESH_TOKEN_TYPE: string = "refresh";
const ACCESS_TOKEN_AUDIENCE: string = "dvibd-api";
const REFRESH_TOKEN_AUDIENCE: string = "dvibd-refresh";
const DUMMY_PASSWORD_HASH: string =
  "$2b$12$4N1rH5MTrqCHaDQ56bD49OjWlALpn1T4t/hP/9.zKqIK3FeVR3fna";

type RateLimitPolicy = {
  limit: number;
  windowSeconds: number;
};

type TokenClaims = {
  sub: string;
  jti: string | null;
};

const SIGNUP_IP_POLICY: RateLimitPolicy = { limit: 5, windowSeconds: 3600 };
const LOGIN_IP_POLICY: RateLimitPolicy = { limit: 10, windowSeconds: 900 };
const LOGIN_IDENTIFIER_POLICY: RateLimitPolicy = {
  limit: 10,
  windowSeconds: 900,
};
const REFRESH_IP_POLICY: RateLimitPolicy = { limit: 1000, windowSeconds: 3600 };

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,30}$/);

const signupSchema = z
  .object({
    username: usernameSchema,
    email: z.string().trim().toLowerCase().pipe(z.email()),
    password: z.string().min(8).max(64),
    displayName: z.string().min(1).max(50),
  })
  .strict();

const loginSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().min(1).max(320),
    password: z.string().min(1).max(64),
  })
  .strict();

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function issueAccessToken(userId: string): Promise<string> {
  return sign(
    {
      sub: userId,
      typ: ACCESS_TOKEN_TYPE,
      aud: ACCESS_TOKEN_AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS,
    },
    config.jwtSecret,
    "HS256",
  );
}

async function issueRefreshToken(userId: string): Promise<string> {
  const jti: string = crypto.randomUUID();
  const expiresAt: Date = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  const token: string = await sign(
    {
      sub: userId,
      jti,
      typ: REFRESH_TOKEN_TYPE,
      aud: REFRESH_TOKEN_AUDIENCE,
      exp: Math.floor(expiresAt.getTime() / 1000),
    },
    config.jwtSecret,
    "HS256",
  );
  await prisma.refreshToken.create({
    data: { jti, userId, expiresAt },
  });
  return token;
}

async function verifyTypedToken(
  rawToken: string,
  expectedType: string,
  expectedAudience: string,
): Promise<TokenClaims | null> {
  let payload: Record<string, unknown>;
  try {
    payload = (await verify(rawToken, config.jwtSecret, "HS256")) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
  if (
    payload["typ"] !== expectedType ||
    payload["aud"] !== expectedAudience
  ) {
    return null;
  }
  const sub: unknown = payload["sub"];
  if (typeof sub !== "string" || sub.length === 0) {
    return null;
  }
  const jti: unknown = payload["jti"];
  return {
    sub,
    jti: typeof jti === "string" && jti.length > 0 ? jti : null,
  };
}

async function verifyAccessToken(rawToken: string): Promise<string | null> {
  const claims: TokenClaims | null = await verifyTypedToken(
    rawToken,
    ACCESS_TOKEN_TYPE,
    ACCESS_TOKEN_AUDIENCE,
  );
  return claims === null ? null : claims.sub;
}

async function rotateRefreshToken(rawToken: string): Promise<string | null> {
  const claims: TokenClaims | null = await verifyTypedToken(
    rawToken,
    REFRESH_TOKEN_TYPE,
    REFRESH_TOKEN_AUDIENCE,
  );
  if (claims === null || claims.jti === null) {
    return null;
  }
  const record = await prisma.refreshToken.findUnique({
    where: { jti: claims.jti },
  });
  if (
    record === null ||
    record.userId !== claims.sub ||
    record.revokedAt !== null ||
    record.expiresAt <= new Date()
  ) {
    return null;
  }
  const consumed = await prisma.refreshToken.updateMany({
    where: { id: record.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (consumed.count !== 1) {
    return null;
  }
  return record.userId;
}

async function purgeExpiredRefreshTokens(): Promise<void> {
  try {
    const now: Date = new Date();
    const revokedBefore: Date = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await prisma.refreshToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: now } },
          { revokedAt: { lt: revokedBefore } },
        ],
      },
    });
  } catch {
    return;
  }
}

function readBearerToken(c: Context): string | null {
  const header: string | undefined = c.req.header("authorization");
  if (header === undefined) {
    return null;
  }
  const match: RegExpMatchArray | null = /^Bearer\s+(.+)$/i.exec(header);
  if (match === null) {
    return null;
  }
  const token: string | undefined = match[1];
  if (token === undefined) {
    return null;
  }
  const trimmed: string = token.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function setRefreshCookie(c: Context, token: string): void {
  setCookie(c, REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.isProduction || config.isHostedRuntime,
    sameSite: "Lax",
    path: "/",
    maxAge: REFRESH_COOKIE_MAX_AGE_SECONDS,
  });
}

function clearRefreshCookie(c: Context): void {
  if (getCookie(c, REFRESH_COOKIE_NAME) === undefined) {
    return;
  }
  deleteCookie(c, REFRESH_COOKIE_NAME, {
    secure: config.isProduction || config.isHostedRuntime,
    sameSite: "Lax",
    path: "/",
  });
}

function isCookieRequestTrusted(c: Context): boolean {
  const origin: string | undefined = c.req.header("origin");
  if (origin !== undefined && origin.length > 0) {
    const requestOrigin: string = new URL(c.req.url).origin;
    if (origin !== requestOrigin && origin !== config.corsOrigin) {
      return false;
    }
  }
  const fetchSite: string | undefined = c.req.header("sec-fetch-site");
  if (
    fetchSite !== undefined &&
    fetchSite.length > 0 &&
    fetchSite !== "same-origin" &&
    fetchSite !== "none"
  ) {
    return false;
  }
  return true;
}

function resolveRefreshToken(c: Context): string | null {
  const cookieToken: string | undefined = getCookie(c, REFRESH_COOKIE_NAME);
  if (cookieToken === undefined || cookieToken.length === 0) {
    return null;
  }
  return cookieToken;
}

async function enforceRateLimit(
  c: Context,
  key: string,
  policy: RateLimitPolicy,
): Promise<Response | null> {
  const result = await consumeRateLimit(key, policy.limit, policy.windowSeconds);
  if (result.allowed) {
    return null;
  }
  return c.json(
    { error: "Too many requests. Try again later." },
    429,
    { "Retry-After": String(result.retryAfterSeconds) },
  );
}

const noStore = async (c: Context, next: Next): Promise<void> => {
  await next();
  c.header("Cache-Control", "no-store");
};

const signupIpLimit = async (
  c: Context,
  next: Next,
): Promise<Response | void> => {
  const denied: Response | null = await enforceRateLimit(
    c,
    `dvibd:signup:ip:${resolveClientIp(c)}`,
    SIGNUP_IP_POLICY,
  );
  if (denied !== null) {
    return denied;
  }
  await next();
};

const loginIpLimit = async (
  c: Context,
  next: Next,
): Promise<Response | void> => {
  const denied: Response | null = await enforceRateLimit(
    c,
    `dvibd:login:ip:${resolveClientIp(c)}`,
    LOGIN_IP_POLICY,
  );
  if (denied !== null) {
    return denied;
  }
  await next();
};

const refreshIpLimit = async (
  c: Context,
  next: Next,
): Promise<Response | void> => {
  const denied: Response | null = await enforceRateLimit(
    c,
    `dvibd:refresh:ip:${resolveClientIp(c)}`,
    REFRESH_IP_POLICY,
  );
  if (denied !== null) {
    return denied;
  }
  await next();
};

const signupValidator = zValidator("json", signupSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: "Invalid signup payload." }, 400);
  }
});

const loginValidator = zValidator("json", loginSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: "Invalid login payload." }, 400);
  }
});

const router: Hono = new Hono();

router.use("*", noStore);

// POST /auth/signup
router.post("/signup", signupIpLimit, signupValidator, async (c) => {
  type PublicUser = Omit<User, "passwordHash" | "refreshTokens">;

  const body = c.req.valid("json");

  const salt: string = await genSalt(12);
  const passwordHash: string = await hash(body.password, salt);

  let user: PublicUser;
  try {
    user = await prisma.user.create({
      data: {
        username: body.username,
        email: body.email,
        passwordHash,
        displayName: body.displayName,
      },
      select: {
        id: true,
        username: true,
        email: true,
        displayName: true,
        headline: true,
        lastSeenAt: true,
        bio: true,
        website: true,
        avatarUrl: true,
        coverUrl: true,
        isFallback: true,
        createdAt: true,
      },
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return c.json({ error: "Username or email already taken." }, 409);
    }
    throw error;
  }

  const accessToken: string = await issueAccessToken(user.id);
  const refreshToken: string = await issueRefreshToken(user.id);
  setRefreshCookie(c, refreshToken);

  return c.json({ ...user, accessToken }, 201);
});

// POST /auth/login
router.post("/login", loginIpLimit, loginValidator, async (c) => {
  type Account = Omit<User, "passwordHash" | "refreshTokens">;

  const body = c.req.valid("json");

  const denied: Response | null = await enforceRateLimit(
    c,
    `dvibd:login:id:${body.identifier}`,
    LOGIN_IDENTIFIER_POLICY,
  );
  if (denied !== null) {
    return denied;
  }

  let found: User | null;
  if (body.identifier.includes("@")) {
    found = await prisma.user.findUnique({
      where: { email: body.identifier },
    });
    if (found === null) {
      found = await prisma.user.findUnique({
        where: { username: body.identifier },
      });
    }
  } else {
    found = await prisma.user.findUnique({
      where: { username: body.identifier },
    });
  }

  const passwordHash: string = found?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const matches: boolean = await compare(body.password, passwordHash);
  if (found === null || !matches) {
    return c.json({ error: "Invalid credentials." }, 401);
  }

  const accessToken: string = await issueAccessToken(found.id);
  const refreshToken: string = await issueRefreshToken(found.id);
  const account: Account = {
    id: found.id,
    username: found.username,
    email: found.email,
    displayName: found.displayName,
    headline: found.headline,
    lastSeenAt: found.lastSeenAt,
    bio: found.bio,
    website: found.website,
    avatarUrl: found.avatarUrl,
    coverUrl: found.coverUrl,
    isFallback: found.isFallback,
    createdAt: found.createdAt,
  };
  setRefreshCookie(c, refreshToken);

  return c.json({ ...account, accessToken });
});

// POST /auth/refresh
router.post("/refresh", refreshIpLimit, async (c) => {
  const token: string | null = resolveRefreshToken(c);
  if (token === null) {
    return c.json({ error: "Invalid or expired refresh token." }, 401);
  }
  if (!isCookieRequestTrusted(c)) {
    return c.json({ error: "Invalid request origin." }, 403);
  }

  const userId: string | null = await rotateRefreshToken(token);
  if (userId === null) {
    return c.json({ error: "Invalid or expired refresh token." }, 401);
  }

  await purgeExpiredRefreshTokens();

  const accessToken: string = await issueAccessToken(userId);
  const refreshToken: string = await issueRefreshToken(userId);
  setRefreshCookie(c, refreshToken);

  return c.json({ accessToken });
});

// POST /auth/logout
router.post("/logout", async (c) => {
  const token: string | null = resolveRefreshToken(c);
  if (token !== null) {
    if (!isCookieRequestTrusted(c)) {
      return c.json({ error: "Invalid request origin." }, 403);
    }
    const claims: TokenClaims | null = await verifyTypedToken(
      token,
      REFRESH_TOKEN_TYPE,
      REFRESH_TOKEN_AUDIENCE,
    );
    if (claims !== null && claims.jti !== null) {
      await prisma.refreshToken.deleteMany({ where: { jti: claims.jti } });
    }
  }
  clearRefreshCookie(c);

  return c.json({ message: "Logged out." });
});

// GET /auth/me
router.get("/me", async (c) => {
  const token: string | null = readBearerToken(c);
  if (token === null) {
    return c.json({ error: "Invalid token." }, 401);
  }
  const userId: string | null = await verifyAccessToken(token);
  if (userId === null) {
    return c.json({ error: "Invalid token." }, 401);
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      email: true,
      displayName: true,
      headline: true,
      lastSeenAt: true,
      bio: true,
      website: true,
      avatarUrl: true,
      coverUrl: true,
      isFallback: true,
      createdAt: true,
    },
  });
  if (user === null) {
    return c.json({ error: "User not found." }, 404);
  }
  return c.json(user);
});

export default router;
