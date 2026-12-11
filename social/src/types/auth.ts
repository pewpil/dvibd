/**
 * The JSON-safe user shape returned by `/api/auth/*` and by server functions
 * that expose the signed-in user. Dates cross the wire as ISO 8601 strings.
 *
 * This module is safe to import from client code: it has no Prisma, server,
 * or Node dependencies.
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
  createdAt: string;
  lastSeenAt: string | null;
}
