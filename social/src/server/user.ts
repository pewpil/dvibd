import "server-only";
import type { Prisma } from "./generated/client.mts";

/** The user columns every auth response is allowed to expose. */
export const USER_SELECT = {
  id: true,
  username: true,
  email: true,
  displayName: true,
  headline: true,
  bio: true,
  website: true,
  avatarUrl: true,
  coverUrl: true,
  isFallback: true,
  createdAt: true,
  lastSeenAt: true,
} satisfies Prisma.UserSelect;

/**
 * The server-side auth user. `createdAt` and `lastSeenAt` are `Date` values;
 * JSON responses serialize them to ISO strings, which is the shape in
 * `src/types/auth.ts`.
 */
export interface AuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  headline: string | null;
  bio: string | null;
  website: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  isFallback: boolean;
  createdAt: Date;
  lastSeenAt: Date | null;
}

/**
 * Project a user row onto the safe auth shape. A full `User` is accepted, so
 * `passwordHash` and every other internal column are dropped here and never
 * reach a response.
 */
export function toAuthUser(user: AuthUser): AuthUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    headline: user.headline,
    bio: user.bio,
    website: user.website,
    avatarUrl: user.avatarUrl,
    coverUrl: user.coverUrl,
    isFallback: user.isFallback,
    createdAt: user.createdAt,
    lastSeenAt: user.lastSeenAt,
  };
}
