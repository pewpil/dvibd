import type { Context } from "hono";
import { Prisma } from "./generated/client.mts";
import { prisma } from "./db.ts";

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

type RateLimitWindow = {
  key: string;
  windowStart: Date;
  expiresAt: Date;
};

const MAX_KEY_LENGTH: number = 200;
const CLEANUP_PROBABILITY: number = 0.01;

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function boundKey(key: string): string {
  return key.length > MAX_KEY_LENGTH ? key.slice(0, MAX_KEY_LENGTH) : key;
}

export function resolveClientIp(c: Context): string {
  const netlifyIp: string = (
    c.req.header("x-nf-client-connection-ip") ?? ""
  ).trim();
  if (netlifyIp.length > 0) {
    return netlifyIp;
  }
  const forwardedFor: string = c.req.header("x-forwarded-for") ?? "";
  const firstForwarded: string = (forwardedFor.split(",")[0] ?? "").trim();
  if (firstForwarded.length > 0) {
    return firstForwarded;
  }
  return "unknown";
}

async function incrementWindow(target: RateLimitWindow): Promise<number> {
  const record: { count: number } = await prisma.rateLimit.upsert({
    where: {
      key_windowStart: {
        key: target.key,
        windowStart: target.windowStart,
      },
    },
    create: {
      key: target.key,
      windowStart: target.windowStart,
      expiresAt: target.expiresAt,
      count: 1,
    },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  return record.count;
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

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const boundedKey: string = boundKey(key);
  const windowMs: number = windowSeconds * 1000;
  const now: number = Date.now();
  const windowStartMs: number = Math.floor(now / windowMs) * windowMs;
  const target: RateLimitWindow = {
    key: boundedKey,
    windowStart: new Date(windowStartMs),
    expiresAt: new Date(windowStartMs + windowMs),
  };

  let count: number;
  try {
    count = await incrementWindow(target);
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
    count = await incrementWindow(target);
  }

  if (Math.random() < CLEANUP_PROBABILITY) {
    await purgeExpiredWindows();
  }

  if (count <= limit) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const remainingMs: number = target.expiresAt.getTime() - now;
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
  };
}
