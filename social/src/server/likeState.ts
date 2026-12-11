import "server-only";
import { prisma } from "./db";

export interface InteractionState {
  liked: Set<string>;
  saved: Set<string>;
  reposted: Set<string>;
}

function uniquePostIds(postIds: string[]): string[] {
  return Array.from(new Set(postIds));
}

export async function likedPostIds(
  postIds: string[],
  viewerId: string | null,
): Promise<Set<string>> {
  if (viewerId === null || postIds.length === 0) {
    return new Set<string>();
  }
  const uniqueIds: string[] = uniquePostIds(postIds);
  const rows: { postId: string }[] = await prisma.like.findMany({
    where: { userId: viewerId, postId: { in: uniqueIds } },
    select: { postId: true },
  });
  return new Set<string>(rows.map((row) => row.postId));
}

export async function savedPostIds(
  postIds: string[],
  viewerId: string | null,
): Promise<Set<string>> {
  if (viewerId === null || postIds.length === 0) {
    return new Set<string>();
  }
  const uniqueIds: string[] = uniquePostIds(postIds);
  const rows: { postId: string }[] = await prisma.bookmark.findMany({
    where: { userId: viewerId, postId: { in: uniqueIds } },
    select: { postId: true },
  });
  return new Set<string>(rows.map((row) => row.postId));
}

export async function repostedPostIds(
  postIds: string[],
  viewerId: string | null,
): Promise<Set<string>> {
  if (viewerId === null || postIds.length === 0) {
    return new Set<string>();
  }
  const uniqueIds: string[] = uniquePostIds(postIds);
  const rows: { postId: string }[] = await prisma.repost.findMany({
    where: { userId: viewerId, postId: { in: uniqueIds } },
    select: { postId: true },
  });
  return new Set<string>(rows.map((row) => row.postId));
}

/**
 * Viewer-specific interaction flags for a page of posts, in one round of
 * reads. Every set is empty when there is no viewer or no posts, so callers
 * can map cards without branching.
 */
export async function interactionState(
  postIds: string[],
  viewerId: string | null,
): Promise<InteractionState> {
  if (viewerId === null || postIds.length === 0) {
    return {
      liked: new Set<string>(),
      saved: new Set<string>(),
      reposted: new Set<string>(),
    };
  }
  const ids: string[] = uniquePostIds(postIds);
  const [liked, saved, reposted]: [Set<string>, Set<string>, Set<string>] =
    await Promise.all([
      likedPostIds(ids, viewerId),
      savedPostIds(ids, viewerId),
      repostedPostIds(ids, viewerId),
    ]);
  return { liked, saved, reposted };
}
