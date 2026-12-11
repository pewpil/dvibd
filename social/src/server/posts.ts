import { formAction, query } from "@solidjs/router";
import { getRequestEvent, respond } from "@solidjs/web";
import { z } from "zod";
import type { PostKind, Prisma } from "./generated/client.mts";
import {
  MAX_STAT_LENGTH,
  type CreatePostResult,
  type FeedMode,
  type PostCard,
  type PostEditResult,
  type PostThreadPage,
  type RecordViewResult,
} from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { fail } from "./fail";
import { relativeTime } from "./format";
import { interactionState, type InteractionState } from "./likeState";
import { clientIp } from "./http";
import { isStaleRecordError } from "./prismaErrors";
import { checkRateLimit, type RateLimitResult } from "./rateLimit";
import {
  feedModeSchema,
  handleSchema,
  postIdSchema,
  statTextSchema,
  statusTypeSchema,
} from "./schemas";
import { syncPostTags } from "./postTags";
import type { AuthUser } from "./user";

const MISSING_POST_ERROR: string = "That post is no longer available.";

const updatePostTextSchema = z.object({
  postId: postIdSchema,
  text: statTextSchema,
});

const postThreadParamsSchema = z.object({
  handle: handleSchema,
  type: statusTypeSchema,
  id: postIdSchema,
});

const recordViewParamsSchema = z.object({
  handle: handleSchema,
  type: statusTypeSchema,
  postId: postIdSchema,
});

const THREAD_REPLY_LIMIT: number = 50;
const LIST_READ_LIMIT: number = 50;
const VIEW_WINDOW_SECONDS: number = 60;
const VIEW_ATTEMPT_LIMIT: number = 120;

function currentClientIp(): string {
  const event = getRequestEvent();
  return event === undefined ? "unknown" : clientIp(event.request);
}

function formText(form: FormData, name: string): string {
  const value: FormDataEntryValue | null = form.get(name);
  return typeof value === "string" ? value : "";
}

export const POST_INCLUDE = {
  author: {
    select: { username: true, displayName: true, avatarUrl: true },
  },
  _count: { select: { media: true } },
} satisfies Prisma.PostInclude;

export type PostRow = Prisma.PostGetPayload<{ include: typeof POST_INCLUDE }>;

export function toPostCard(
  post: PostRow,
  liked: boolean,
  saved: boolean,
  reposted: boolean,
): PostCard {
  return {
    id: post.id,
    name: post.author.displayName ?? post.author.username,
    handle: post.author.username,
    time: relativeTime(post.createdAt),
    avatar: post.author.avatarUrl ?? undefined,
    text: post.text,
    type: post.kind === "ARTICLE" ? "article" : "stat",
    media: post._count.media > 0 ? { count: post._count.media } : undefined,
    reply: post.replyCount,
    repost: post.repostCount,
    like: post.likeCount,
    liked: liked,
    save: post.saveCount,
    views: post.viewCount,
    edited: post.editedAt !== null,
    saved: saved,
    reposted: reposted,
  };
}

export const createPost = formAction(
  async (form: FormData): Promise<CreatePostResult> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return fail("You need to be signed in to post.");
    }
    const parsed = statTextSchema.safeParse(formText(form, "text"));
    if (!parsed.success) {
      return fail(`Posts must be 1 to ${MAX_STAT_LENGTH} characters.`);
    }
    let post: { id: string };
    try {
      post = await prisma.post.create({
        data: {
          authorId: user.id,
          kind: "STAT",
          text: parsed.data,
          isFallback: false,
        },
        select: { id: true },
      });
    } catch (error: unknown) {
      if (isStaleRecordError(error)) {
        return fail("That post is no longer available.");
      }
      throw error;
    }
    try {
      await syncPostTags(post.id, parsed.data);
    } catch (error: unknown) {
      console.error("Post tag sync failed.", error);
    }
    return respond<CreatePostResult>(
      { ok: true },
      {
        revalidate: [
          "socialFeed",
          "socialProfilePage",
          "socialTrending",
          "socialTagNames",
          "socialHappenings",
        ],
      },
    );
  },
  "socialCreatePost",
);

export const updatePostText = formAction(
  async (form: FormData): Promise<PostEditResult> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return fail("You need to be signed in to edit.");
    }
    const parsed = updatePostTextSchema.safeParse({
      postId: formText(form, "postId"),
      text: formText(form, "text"),
    });
    if (!parsed.success) {
      return fail(`Posts must be 1 to ${MAX_STAT_LENGTH} characters.`);
    }
    const post: {
      id: string;
      authorId: string;
      kind: PostKind;
    } | null = await prisma.post.findUnique({
      where: { id: parsed.data.postId },
      select: { id: true, authorId: true, kind: true },
    });
    if (post === null) {
      return fail(MISSING_POST_ERROR);
    }
    if (post.kind !== "STAT") {
      return fail("Only status posts can be edited.");
    }
    if (post.authorId !== user.id) {
      return fail("You can edit only your own posts.");
    }
    try {
      await prisma.post.update({
        where: { id: post.id },
        data: { text: parsed.data.text, editedAt: new Date() },
      });
    } catch (error: unknown) {
      if (isStaleRecordError(error)) {
        return fail(MISSING_POST_ERROR);
      }
      throw error;
    }
    try {
      await syncPostTags(post.id, parsed.data.text);
    } catch (error: unknown) {
      console.error("Post tag sync failed.", error);
    }
    return respond<PostEditResult>(
      { ok: true },
      {
        revalidate: [
          "socialFeed",
          "socialProfilePage",
          "socialBookmarks",
          "socialPostThread",
          "socialTrending",
          "socialTagNames",
          "socialHappenings",
        ],
      },
    );
  },
  "socialUpdatePostText",
);

export const createReply = formAction(
  async (form: FormData): Promise<CreatePostResult> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return fail("You need to be signed in to reply.");
    }
    const parsedText = statTextSchema.safeParse(formText(form, "text"));
    if (!parsedText.success) {
      return fail(`Replies must be 1 to ${MAX_STAT_LENGTH} characters.`);
    }
    const parsedParentId = postIdSchema.safeParse(formText(form, "parentId"));
    if (!parsedParentId.success) {
      return fail(MISSING_POST_ERROR);
    }
    const parent: { id: string } | null = await prisma.post.findFirst({
      where: { id: parsedParentId.data, kind: "STAT" },
      select: { id: true },
    });
    if (parent === null) {
      return fail(MISSING_POST_ERROR);
    }
    let reply: { id: string };
    try {
      reply = await prisma.$transaction(
        async (tx: Prisma.TransactionClient): Promise<{ id: string }> => {
          const created: { id: string } = await tx.post.create({
            data: {
              authorId: user.id,
              kind: "STAT",
              text: parsedText.data,
              parentId: parent.id,
              isFallback: false,
            },
            select: { id: true },
          });
          await tx.post.update({
            where: { id: parent.id },
            data: { replyCount: { increment: 1 } },
            select: { replyCount: true },
          });
          return created;
        },
      );
    } catch (error: unknown) {
      if (isStaleRecordError(error)) {
        return fail(MISSING_POST_ERROR);
      }
      throw error;
    }
    try {
      await syncPostTags(reply.id, parsedText.data);
    } catch (error: unknown) {
      console.error("Reply tag sync failed.", error);
    }
    return respond<CreatePostResult>(
      { ok: true },
      {
        revalidate: [
          "socialFeed",
          "socialProfilePage",
          "socialBookmarks",
          "socialPostThread",
          "socialTrending",
          "socialTagNames",
          "socialHappenings",
        ],
      },
    );
  },
  "socialCreateReply",
);

/**
 * Count one view on a status post. This is a positional server function, not
 * a form: the thread view calls it after the post is on screen.
 */
export async function recordView(
  handle: string,
  type: string,
  postId: string,
): Promise<RecordViewResult> {
  "use server";
  const viewLimit: RateLimitResult = await checkRateLimit(
    `social:view:ip:${currentClientIp()}`,
    VIEW_ATTEMPT_LIMIT,
    VIEW_WINDOW_SECONDS,
  );
  if (!viewLimit.allowed) {
    return respond<RecordViewResult>({ ok: false }, { revalidate: [] });
  }
  const parsed = recordViewParamsSchema.safeParse({ handle, type, postId });
  if (!parsed.success) {
    return respond<RecordViewResult>({ ok: false }, { revalidate: [] });
  }
  const username: string = parsed.data.handle;
  const id: string = parsed.data.postId;
  const row: {
    id: string;
    kind: PostKind;
    author: { username: string };
  } | null = await prisma.post.findUnique({
    where: { id },
    select: {
      id: true,
      kind: true,
      author: { select: { username: true } },
    },
  });
  if (
    row === null ||
    row.kind !== "STAT" ||
    row.author.username.toLowerCase() !== username.toLowerCase()
  ) {
    return respond<RecordViewResult>({ ok: false }, { revalidate: [] });
  }
  let updated: { viewCount: number };
  try {
    updated = await prisma.post.update({
      where: { id: row.id },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    });
  } catch (error: unknown) {
    if (isStaleRecordError(error)) {
      return respond<RecordViewResult>({ ok: false }, { revalidate: [] });
    }
    throw error;
  }
  return respond<RecordViewResult>(
    { ok: true, views: updated.viewCount },
    {
      revalidate: [
        "socialFeed",
        "socialProfilePage",
        "socialBookmarks",
        "socialPostThread",
      ],
    },
  );
}

/**
 * The home and discover feed: root posts only (`parentId: null`), newest
 * first, capped at 50. "Following" narrows to the viewer's own posts and the
 * people the viewer follows, and is empty for a signed-out visitor.
 */
export const getFeed = query(async (mode: FeedMode): Promise<PostCard[]> => {
  "use server";
  const parsedMode = feedModeSchema.safeParse(mode);
  if (!parsedMode.success) {
    return [];
  }
  const feedMode: FeedMode = parsedMode.data;
  const viewer: AuthUser | null = await getSessionUser();
  let rows: PostRow[];
  if (feedMode === "following") {
    if (viewer === null) {
      return [];
    }
    rows = await prisma.post.findMany({
      where: {
        parentId: null,
        OR: [
          { authorId: viewer.id },
          { author: { followers: { some: { followerId: viewer.id } } } },
        ],
      },
      include: POST_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: LIST_READ_LIMIT,
    });
  } else {
    rows = await prisma.post.findMany({
      where: { parentId: null },
      include: POST_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: LIST_READ_LIMIT,
    });
  }
  const state: InteractionState = await interactionState(
    rows.map((row) => row.id),
    viewer === null ? null : viewer.id,
  );
  return rows.map((row) =>
    toPostCard(
      row,
      state.liked.has(row.id),
      state.saved.has(row.id),
      state.reposted.has(row.id),
    ),
  );
}, "socialFeed");

export const getBookmarks = query(async (): Promise<PostCard[]> => {
  "use server";
  const viewer: AuthUser | null = await getSessionUser();
  if (viewer === null) {
    return [];
  }
  const rows: { post: PostRow }[] = await prisma.bookmark.findMany({
    where: { userId: viewer.id },
    orderBy: { createdAt: "desc" },
    include: { post: { include: POST_INCLUDE } },
    take: LIST_READ_LIMIT,
  });
  const state: InteractionState = await interactionState(
    rows.map((row) => row.post.id),
    viewer.id,
  );
  return rows.map((row) =>
    toPostCard(
      row.post,
      state.liked.has(row.post.id),
      state.saved.has(row.post.id),
      state.reposted.has(row.post.id),
    ),
  );
}, "socialBookmarks");

export const getPostThread = query(
  async (
    handle: string,
    type: string,
    id: string,
  ): Promise<PostThreadPage | null> => {
    "use server";
    const parsed = postThreadParamsSchema.safeParse({ handle, type, id });
    if (!parsed.success) {
      return null;
    }
    const username: string = parsed.data.handle;
    const postId: string = parsed.data.id;
    const row: PostRow | null = await prisma.post.findUnique({
      where: { id: postId },
      include: POST_INCLUDE,
    });
    if (row === null) {
      return null;
    }
    if (row.kind !== "STAT") {
      return null;
    }
    if (row.author.username.toLowerCase() !== username.toLowerCase()) {
      return null;
    }
    const replyRows: PostRow[] = await prisma.post.findMany({
      where: { parentId: row.id },
      include: POST_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: THREAD_REPLY_LIMIT,
    });
    const replies: PostRow[] = replyRows.reverse();
    const viewer: AuthUser | null = await getSessionUser();
    const state: InteractionState = await interactionState(
      [row.id, ...replies.map((reply) => reply.id)],
      viewer === null ? null : viewer.id,
    );
    return {
      post: toPostCard(
        row,
        state.liked.has(row.id),
        state.saved.has(row.id),
        state.reposted.has(row.id),
      ),
      replies: replies.map((reply) =>
        toPostCard(
          reply,
          state.liked.has(reply.id),
          state.saved.has(reply.id),
          state.reposted.has(reply.id),
        ),
      ),
    };
  },
  "socialPostThread",
);
