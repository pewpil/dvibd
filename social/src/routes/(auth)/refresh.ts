import type { APIEvent } from "@solidjs/start/server";
import { getCookie, setCookie } from "h3";
import { noStoreJson } from "../../server/http";
import {
  checkRateLimit,
  clientIp,
  tooManyRequests,
  type RateLimitResult,
} from "../../server/rateLimit";
import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  issueAccessToken,
  issueRefreshToken,
  rotateRefreshToken,
} from "../../server/tokens";

const REFRESH_WINDOW_SECONDS: number = 3600;
const REFRESH_ATTEMPT_LIMIT: number = 60;

// POST /refresh
export async function POST(event: APIEvent): Promise<Response> {
  const ipLimit: RateLimitResult = await checkRateLimit(
    `social:refresh:ip:${clientIp(event.request)}`,
    REFRESH_ATTEMPT_LIMIT,
    REFRESH_WINDOW_SECONDS,
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(ipLimit.retryAfterSeconds);
  }

  const raw: string | undefined = getCookie(event.nativeEvent, SESSION_COOKIE);
  if (raw === undefined) {
    return noStoreJson(
      { error: "Invalid or expired refresh token." },
      { status: 401 },
    );
  }
  const userId: string | null = await rotateRefreshToken(raw);
  if (userId === null) {
    return noStoreJson(
      { error: "Invalid or expired refresh token." },
      { status: 401 },
    );
  }

  const accessToken: string = await issueAccessToken(userId);
  const refreshToken: string = await issueRefreshToken(userId);
  setCookie(event.nativeEvent, SESSION_COOKIE, refreshToken, SESSION_COOKIE_OPTIONS);

  return noStoreJson({ accessToken: accessToken });
}
