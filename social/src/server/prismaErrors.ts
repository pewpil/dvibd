import "server-only";
import { Prisma } from "./generated/client.mts";

const STALE_RECORD_CODES: ReadonlySet<string> = new Set<string>([
  "P2003", // a foreign key points at a row that no longer exists
  "P2025", // the row to update or delete no longer exists
]);

/**
 * True for Prisma's "the row behind this write is gone" errors. A
 * read-then-write race (the post is deleted between the lookup and the
 * write) maps to the documented unavailable result instead of a 500.
 */
export function isStaleRecordError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    STALE_RECORD_CODES.has(error.code)
  );
}
