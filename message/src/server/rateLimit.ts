import "server-only";
import { Prisma } from "./generated/client.mts";
import { prisma } from "./db";

export { tooManyRequests } from "./http";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface RateLimitWindow {
  windowStart: Date;
  expiresAt: Date;
  retryAfterSeconds: number;
}

const MAX_KEY_LENGTH: number = 200;
const CLEANUP_PROBABILITY: number = 0.01;

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function windowFor(windowSeconds: number, now: number): RateLimitWindow {
  const windowMs: number = Math.max(1, Math.floor(windowSeconds)) * 1000;
  const windowStartMs: number = Math.floor(now / windowMs) * windowMs;
  const expiresAtMs: number = windowStartMs + windowMs;
  const retryAfterSeconds: number = Math.max(
    1,
    Math.ceil((expiresAtMs - now) / 1000),
  );
  return {
    windowStart: new Date(windowStartMs),
    expiresAt: new Date(expiresAtMs),
    retryAfterSeconds,
  };
}

async function increment(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const cappedKey: string = key.slice(0, MAX_KEY_LENGTH);
  const window: RateLimitWindow = windowFor(windowSeconds, Date.now());
  const row: { count: number } = await prisma.rateLimit.upsert({
    where: {
      key_windowStart: { key: cappedKey, windowStart: window.windowStart },
    },
    create: {
      key: cappedKey,
      windowStart: window.windowStart,
      count: 1,
      expiresAt: window.expiresAt,
    },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  return {
    allowed: row.count <= limit,
    retryAfterSeconds: window.retryAfterSeconds,
  };
}

async function purgeExpiredWindows(): Promise<void> {
  try {
    await prisma.rateLimit.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
  } catch {
    return;
  }
}

export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  let result: RateLimitResult;
  try {
    result = await increment(key, limit, windowSeconds);
  } catch (error: unknown) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
    // Two first requests for the same window can race on the unique key;
    // the loser retries as an increment.
    result = await increment(key, limit, windowSeconds);
  }

  if (Math.random() < CLEANUP_PROBABILITY) {
    await purgeExpiredWindows();
  }

  return result;
}
