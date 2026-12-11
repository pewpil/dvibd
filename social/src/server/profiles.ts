import { query } from "@solidjs/router";
import type { PostCard, ProfilePage } from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { interactionState, type InteractionState } from "./likeState";
import { POST_INCLUDE, toPostCard, type PostRow } from "./posts";
import { handleSchema } from "./schemas";
import type { AuthUser } from "./user";

const PROFILE_READ_LIMIT: number = 50;

interface ProfileUser {
  id: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  website: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
}

/**
 * A profile and its four tabs. Each tab has its own newest-50 window:
 * `posts` holds the author's root posts (`parentId: null`), `replies` the
 * author's replies, `media` the authored posts with media, and `likes` the
 * posts the author liked. A user with more than 50 posts of one kind still
 * sees the other tabs, unlike a single partitioned authored window.
 */
export const getProfilePage = query(
  async (handle: string): Promise<ProfilePage | null> => {
    "use server";
    const parsedHandle = handleSchema.safeParse(handle);
    if (!parsedHandle.success) {
      return null;
    }
    const username: string = parsedHandle.data;
    const user: ProfileUser | null = await prisma.user.findFirst({
      where: { username: { equals: username, mode: "insensitive" } },
      select: {
        id: true,
        username: true,
        displayName: true,
        bio: true,
        website: true,
        avatarUrl: true,
        coverUrl: true,
      },
    });
    if (user === null) {
      return null;
    }
    const viewer: AuthUser | null = await getSessionUser();
    const existingFollow: Promise<{ followerId: string } | null> =
      viewer !== null && viewer.id !== user.id
        ? prisma.follow.findUnique({
            where: {
              followerId_followeeId: {
                followerId: viewer.id,
                followeeId: user.id,
              },
            },
            select: { followerId: true },
          })
        : Promise.resolve(null);
    const [
      following,
      followers,
      authoredPosts,
      authoredReplies,
      authoredMedia,
      authorLikes,
      existing,
    ]: [
      number,
      number,
      PostRow[],
      PostRow[],
      PostRow[],
      { post: PostRow }[],
      { followerId: string } | null,
    ] = await Promise.all([
      prisma.follow.count({ where: { followerId: user.id } }),
      prisma.follow.count({ where: { followeeId: user.id } }),
      prisma.post.findMany({
        where: { authorId: user.id, parentId: null },
        include: POST_INCLUDE,
        orderBy: { createdAt: "desc" },
        take: PROFILE_READ_LIMIT,
      }),
      prisma.post.findMany({
        where: { authorId: user.id, parentId: { not: null } },
        include: POST_INCLUDE,
        orderBy: { createdAt: "desc" },
        take: PROFILE_READ_LIMIT,
      }),
      prisma.post.findMany({
        where: { authorId: user.id, media: { some: {} } },
        include: POST_INCLUDE,
        orderBy: { createdAt: "desc" },
        take: PROFILE_READ_LIMIT,
      }),
      prisma.like.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        include: { post: { include: POST_INCLUDE } },
        take: PROFILE_READ_LIMIT,
      }),
      existingFollow,
    ]);
    const isFollowing: boolean = existing !== null;
    const state: InteractionState = await interactionState(
      [
        ...authoredPosts.map((row) => row.id),
        ...authoredReplies.map((row) => row.id),
        ...authoredMedia.map((row) => row.id),
        ...authorLikes.map((row) => row.post.id),
      ],
      viewer === null ? null : viewer.id,
    );
    const card = (row: PostRow): PostCard =>
      toPostCard(
        row,
        state.liked.has(row.id),
        state.saved.has(row.id),
        state.reposted.has(row.id),
      );
    return {
      profile: {
        name: user.displayName ?? user.username,
        handle: user.username,
        avatar: user.avatarUrl ?? "/profile-picture.svg",
        cover: user.coverUrl ?? "/profile-cover.svg",
        bio: user.bio ?? "",
        website: user.website ?? "",
        following: following,
        followers: followers,
        isFollowing: isFollowing,
      },
      posts: authoredPosts.map(card),
      replies: authoredReplies.map(card),
      media: authoredMedia.map(card),
      likes: authorLikes.map(
        (row: { post: PostRow }): PostCard => card(row.post),
      ),
    };
  },
  "socialProfilePage",
);
