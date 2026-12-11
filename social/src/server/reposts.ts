import { respond } from "@solidjs/web";
import type { Prisma } from "./generated/client.mts";
import type { RepostResult } from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { fail } from "./fail";
import { isStaleRecordError } from "./prismaErrors";
import { postIdSchema, repostIntentSchema } from "./schemas";
import type { AuthUser } from "./user";

const MISSING_POST_ERROR: string = "That post is no longer available.";

/**
 * Toggle the viewer's repost of a post. The unique key on `Repost` makes the
 * write idempotent, and the stored repost counter never goes below zero. A
 * post deleted between the lookup and the write returns the documented
 * failure instead of a 500.
 */
export async function setRepost(
  postId: string,
  intent: string,
): Promise<RepostResult> {
  "use server";
  const viewer: AuthUser | null = await getSessionUser();
  if (viewer === null) {
    return fail("You need to be signed in to repost.");
  }
  const parsedId = postIdSchema.safeParse(postId);
  if (!parsedId.success) {
    return fail(MISSING_POST_ERROR);
  }
  const parsedIntent = repostIntentSchema.safeParse(intent);
  if (!parsedIntent.success) {
    return fail("That repost action is not supported.");
  }
  const id: string = parsedId.data;
  const mode: "repost" | "unrepost" = parsedIntent.data;
  let result: RepostResult;
  try {
    result = await prisma.$transaction(
      async (tx: Prisma.TransactionClient): Promise<RepostResult> => {
        const post: { id: string; repostCount: number } | null =
          await tx.post.findUnique({
            where: { id },
            select: { id: true, repostCount: true },
          });
        if (post === null) {
          return { ok: false, error: MISSING_POST_ERROR };
        }
        if (mode === "repost") {
          const created: { count: number } = await tx.repost.createMany({
            data: [{ userId: viewer.id, postId: post.id }],
            skipDuplicates: true,
          });
          if (created.count === 0) {
            return { ok: true, reposted: true, reposts: post.repostCount };
          }
          const updated: { repostCount: number } = await tx.post.update({
            where: { id: post.id },
            data: { repostCount: { increment: 1 } },
            select: { repostCount: true },
          });
          return { ok: true, reposted: true, reposts: updated.repostCount };
        }
        const removed: { count: number } = await tx.repost.deleteMany({
          where: { userId: viewer.id, postId: post.id },
        });
        if (removed.count === 0) {
          return { ok: true, reposted: false, reposts: post.repostCount };
        }
        if (post.repostCount <= 0) {
          return { ok: true, reposted: false, reposts: 0 };
        }
        const updated: { repostCount: number } = await tx.post.update({
          where: { id: post.id },
          data: { repostCount: { decrement: 1 } },
          select: { repostCount: true },
        });
        return { ok: true, reposted: false, reposts: updated.repostCount };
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
  return respond<RepostResult>(result, {
    revalidate: [
      "socialBookmarks",
      "socialFeed",
      "socialProfilePage",
      "socialPostThread",
    ],
  });
}
