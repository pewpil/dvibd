import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { config } from "./config";

const IS_PRODUCTION: boolean = process.env.NODE_ENV === "production";

export const SESSION_COOKIE: string = IS_PRODUCTION
  ? "__Host-message.session"
  : "message.session";

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: IS_PRODUCTION,
  path: "/",
} as const;

const ACCESS_TOKEN_TTL_SECONDS: number = 15 * 60;
const REFRESH_TOKEN_TTL_MS: number = 30 * 24 * 60 * 60 * 1000;
const TOKEN_AUDIENCE: string = "message";
const TOKEN_ALGORITHM: string = "HS256";

export type TokenType = "access" | "refresh";

export interface VerifiedAccessToken {
  userId: string;
}

export interface VerifiedRefreshToken {
  userId: string;
  jti: string;
}

export interface SignedRefreshToken {
  token: string;
  jti: string;
  expiresAt: Date;
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(config.jwtSecret);
}

async function verifyTypedToken(
  rawToken: string,
  typ: TokenType,
): Promise<JWTPayload | null> {
  try {
    const { payload }: { payload: JWTPayload } = await jwtVerify(
      rawToken,
      secretKey(),
      { algorithms: [TOKEN_ALGORITHM], audience: TOKEN_AUDIENCE },
    );
    if (payload.typ !== typ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function verifyAccessToken(
  rawToken: string,
): Promise<VerifiedAccessToken | null> {
  const payload: JWTPayload | null = await verifyTypedToken(rawToken, "access");
  if (payload === null || typeof payload.sub !== "string") {
    return null;
  }
  return { userId: payload.sub };
}

export async function verifyRefreshToken(
  rawToken: string,
): Promise<VerifiedRefreshToken | null> {
  const payload: JWTPayload | null = await verifyTypedToken(rawToken, "refresh");
  if (
    payload === null ||
    typeof payload.sub !== "string" ||
    typeof payload.jti !== "string"
  ) {
    return null;
  }
  return { userId: payload.sub, jti: payload.jti };
}

export async function issueAccessToken(userId: string): Promise<string> {
  return await new SignJWT({ typ: "access" })
    .setProtectedHeader({ alg: TOKEN_ALGORITHM })
    .setSubject(userId)
    .setAudience(TOKEN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS)
    .sign(secretKey());
}

export async function signRefreshToken(
  userId: string,
): Promise<SignedRefreshToken> {
  const jti: string = crypto.randomUUID();
  const expiresAt: Date = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  const token: string = await new SignJWT({ typ: "refresh" })
    .setProtectedHeader({ alg: TOKEN_ALGORITHM })
    .setSubject(userId)
    .setJti(jti)
    .setAudience(TOKEN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secretKey());
  return { token: token, jti: jti, expiresAt: expiresAt };
}
