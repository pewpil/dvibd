import { respond } from "@solidjs/web";
import type { Prisma } from "./generated/client.mts";
import type { BookmarkResult } from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { fail } from "./fail";
import { isStaleRecordError } from "./prismaErrors";
import { postIdSchema, saveIntentSchema } from "./schemas";
import type { AuthUser } from "./user";

const MISSING_POST_ERROR: string = "That post is no longer available.";

/**
 * Toggle the viewer's bookmark on a post. The unique key on `Bookmark` makes
 * the write idempotent, and the stored save counter never goes below zero. A
 * post deleted between the lookup and the write returns the documented
 * failure instead of a 500.
 */
export async function setBookmark(
  postId: string,
  intent: string,
): Promise<BookmarkResult> {
  "use server";
  const viewer: AuthUser | null = await getSessionUser();
  if (viewer === null) {
    return fail("You need to be signed in to save posts.");
  }
  const parsedId = postIdSchema.safeParse(postId);
  if (!parsedId.success) {
    return fail(MISSING_POST_ERROR);
  }
  const parsedIntent = saveIntentSchema.safeParse(intent);
  if (!parsedIntent.success) {
    return fail("That bookmark action is not supported.");
  }
  const id: string = parsedId.data;
  const mode: "save" | "unsave" = parsedIntent.data;
  let result: BookmarkResult;
  try {
    result = await prisma.$transaction(
      async (tx: Prisma.TransactionClient): Promise<BookmarkResult> => {
        const post: { id: string; saveCount: number } | null =
          await tx.post.findUnique({
            where: { id },
            select: { id: true, saveCount: true },
          });
        if (post === null) {
          return { ok: false, error: MISSING_POST_ERROR };
        }
        if (mode === "save") {
          const created: { count: number } = await tx.bookmark.createMany({
            data: [{ userId: viewer.id, postId: post.id }],
            skipDuplicates: true,
          });
          if (created.count === 0) {
            return { ok: true, saved: true, saves: post.saveCount };
          }
          const updated: { saveCount: number } = await tx.post.update({
            where: { id: post.id },
            data: { saveCount: { increment: 1 } },
            select: { saveCount: true },
          });
          return { ok: true, saved: true, saves: updated.saveCount };
        }
        const removed: { count: number } = await tx.bookmark.deleteMany({
          where: { userId: viewer.id, postId: post.id },
        });
        if (removed.count === 0) {
          return { ok: true, saved: false, saves: post.saveCount };
        }
        if (post.saveCount <= 0) {
          return { ok: true, saved: false, saves: 0 };
        }
        const updated: { saveCount: number } = await tx.post.update({
          where: { id: post.id },
          data: { saveCount: { decrement: 1 } },
          select: { saveCount: true },
        });
        return { ok: true, saved: false, saves: updated.saveCount };
      },
    );
  } catch (error: unknown) {
    if (isStaleRecordError(error)) {
      return fail(MISSING_POST_ERROR);
    }
    throw error;
  }
  if (!result.ok) {
    return fail(result.error);
  }
  return respond<BookmarkResult>(result, {
    revalidate: [
      "socialBookmarks",
      "socialFeed",
      "socialProfilePage",
      "socialPostThread",
    ],
  });
}
