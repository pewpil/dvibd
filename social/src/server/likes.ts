import { respond } from "@solidjs/web";
import type { Prisma } from "./generated/client.mts";
import type { LikeResult } from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { fail } from "./fail";
import { isStaleRecordError } from "./prismaErrors";
import { likeIntentSchema, postIdSchema } from "./schemas";
import type { AuthUser } from "./user";

const MISSING_POST_ERROR: string = "That post is no longer available.";

/**
 * Toggle the viewer's like on a post. The unique key on `Like` makes the
 * write idempotent, and the stored counter never goes below zero. A post
 * deleted between the lookup and the write returns the documented failure
 * instead of a 500.
 */
export async function setLike(
  postId: string,
  intent: string,
): Promise<LikeResult> {
  "use server";
  const viewer: AuthUser | null = await getSessionUser();
  if (viewer === null) {
    return fail("You need to be signed in to like posts.");
  }
  const parsedId = postIdSchema.safeParse(postId);
  if (!parsedId.success) {
    return fail(MISSING_POST_ERROR);
  }
  const parsedIntent = likeIntentSchema.safeParse(intent);
  if (!parsedIntent.success) {
    return fail("That like action is not supported.");
  }
  const id: string = parsedId.data;
  const mode: "like" | "unlike" = parsedIntent.data;
  let result: LikeResult;
  try {
    result = await prisma.$transaction(
      async (tx: Prisma.TransactionClient): Promise<LikeResult> => {
        const post: { id: string; likeCount: number } | null =
          await tx.post.findUnique({
            where: { id },
            select: { id: true, likeCount: true },
          });
        if (post === null) {
          return { ok: false, error: MISSING_POST_ERROR };
        }
        if (mode === "like") {
          const created: { count: number } = await tx.like.createMany({
            data: [{ userId: viewer.id, postId: post.id }],
            skipDuplicates: true,
          });
          if (created.count === 0) {
            return { ok: true, liked: true, likes: post.likeCount };
          }
          const updated: { likeCount: number } = await tx.post.update({
            where: { id: post.id },
            data: { likeCount: { increment: 1 } },
            select: { likeCount: true },
          });
          return { ok: true, liked: true, likes: updated.likeCount };
        }
        const removed: { count: number } = await tx.like.deleteMany({
          where: { userId: viewer.id, postId: post.id },
        });
        if (removed.count === 0) {
          return { ok: true, liked: false, likes: post.likeCount };
        }
        if (post.likeCount <= 0) {
          return { ok: true, liked: false, likes: 0 };
        }
        const updated: { likeCount: number } = await tx.post.update({
          where: { id: post.id },
          data: { likeCount: { decrement: 1 } },
          select: { likeCount: true },
        });
        return { ok: true, liked: false, likes: updated.likeCount };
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
  return respond<LikeResult>(result, {
    revalidate: [
      "socialFeed",
      "socialProfilePage",
      "socialBookmarks",
      "socialPostThread",
    ],
  });
}
