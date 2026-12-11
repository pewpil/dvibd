/**
 * Domain server functions against the real server runtime and the disposable
 * `dvibd_social_test` database.
 *
 * Queries and plain server functions are called inside a real request event
 * with the viewer's captured session cookie (`callServer`). Form actions go
 * through the real `/_server` transport (`invokeFormAction`), including the
 * revalidation headers they declare. Every fixture is created by the test.
 */
import { describe, expect, it } from "vitest";
import type { CreatePostResult, NotificationPreferences } from "../types/social";
import { prisma } from "./db";
import { generateDemoContent } from "./demoContent";
import { getSuggestedProfiles } from "./discover";
import { setLike } from "./likes";
import { setBookmark } from "./bookmarks";
import { setRepost } from "./reposts";
// Loading the module registers its `setFollow` form action for the transport.
import "./follows";
import {
  getBookmarks,
  getFeed,
  getPostThread,
} from "./posts";
import { getProfilePage } from "./profiles";
import { getNotifications } from "./notifications";
import { readNotificationPreferences } from "./notificationPreferences";
import {
  getNotificationPreferences,
  getSettingsPage,
} from "./settings";
import {
  callServer,
  createPostFixture,
  createUserFixture,
  invokeFormAction,
  seedFallbackFixtures,
  sessionCookie,
} from "./test-helpers";

function form(entries: Record<string, string>): FormData {
  const data: FormData = new FormData();
  for (const [name, value] of Object.entries(entries)) {
    data.set(name, value);
  }
  return data;
}

function ids<T extends { id: string }>(rows: T[]): string[] {
  return rows.map((row: T): string => row.id);
}

describe("getFeed", () => {
  it("shows only root posts, newest first, to a signed-out visitor", async () => {
    const author = await createUserFixture({ username: "ada" });
    const replier = await createUserFixture({ username: "grace" });
    const older = await createPostFixture({
      authorId: author.id,
      text: "older root",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    const newer = await createPostFixture({
      authorId: author.id,
      text: "newer root",
      kind: "ARTICLE",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    });
    const reply = await createPostFixture({
      authorId: replier.id,
      text: "a reply",
      parentId: older.id,
      createdAt: new Date("2026-01-03T00:00:00Z"),
    });

    const { value: feed } = await callServer(() => getFeed("discover"));
    expect(ids(feed)).toEqual([newer.id, older.id]);
    expect(ids(feed)).not.toContain(reply.id);
    expect(feed[0].type).toBe("article");
    expect(feed[1].type).toBe("stat");
    expect(feed[0].liked).toBe(false);
    expect(feed[0].saved).toBe(false);
    expect(feed[0].reposted).toBe(false);
  });

  it("returns an empty following feed for a signed-out visitor", async () => {
    await createPostFixture({
      authorId: (await createUserFixture({ username: "ada" })).id,
    });
    const { value: feed } = await callServer(() => getFeed("following"));
    expect(feed).toEqual([]);
  });

  it("narrows following to the viewer and the people they follow, with viewer flags", async () => {
    const viewer = await createUserFixture({ username: "viewer" });
    const followed = await createUserFixture({ username: "followed" });
    const stranger = await createUserFixture({ username: "stranger" });
    const followedPost = await createPostFixture({
      authorId: followed.id,
      text: "from a followed account",
      createdAt: new Date("2026-02-01T00:00:00Z"),
    });
    const strangerPost = await createPostFixture({
      authorId: stranger.id,
      text: "from a stranger",
      createdAt: new Date("2026-02-02T00:00:00Z"),
    });
    const ownPost = await createPostFixture({
      authorId: viewer.id,
      text: "my own post",
      createdAt: new Date("2026-02-03T00:00:00Z"),
    });
    const cookie: string = await sessionCookie(viewer.id);
    await invokeFormAction(
      "setFollow",
      form({ handle: "followed", intent: "follow" }),
      cookie,
    );
    await callServer(() => setLike(followedPost.id, "like"), cookie);
    await callServer(() => setRepost(strangerPost.id, "repost"), cookie);

    const { value: following } = await callServer(
      () => getFeed("following"),
      cookie,
    );
    expect(ids(following)).toEqual([ownPost.id, followedPost.id]);
    expect(ids(following)).not.toContain(strangerPost.id);
    expect(following[1].liked).toBe(true);
    expect(following[1].reposted).toBe(false);

    const { value: discovery } = await callServer(
      () => getFeed("discover"),
      cookie,
    );
    const strangerCard = discovery.find(
      (card) => card.id === strangerPost.id,
    );
    expect(strangerCard?.reposted).toBe(true);
    expect(strangerCard?.liked).toBe(false);
  });
});

describe("createPost", () => {
  it("rejects a signed-out submission without writing a post", async () => {
    const { value } = await invokeFormAction<CreatePostResult>(
      "createPost",
      form({ text: "hello" }),
    );
    expect(value).toEqual({
      ok: false,
      error: "You need to be signed in to post.",
    });
    expect(await prisma.post.count()).toBe(0);
  });

  it("creates a root status post and declares its revalidation scope", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);
    const { value, response } = await invokeFormAction<CreatePostResult>(
      "createPost",
      form({ text: "  hello realm  " }),
      cookie,
    );
    expect(value).toEqual({ ok: true });
    const revalidate: string = response.headers.get("x-revalidate") ?? "";
    expect(revalidate).toContain("socialFeed");
    expect(revalidate).toContain("socialProfilePage");

    const posts = await prisma.post.findMany();
    expect(posts).toHaveLength(1);
    expect(posts[0].authorId).toBe(user.id);
    expect(posts[0].kind).toBe("STAT");
    expect(posts[0].parentId).toBeNull();
    expect(posts[0].text).toBe("hello realm");
    expect(posts[0].isFallback).toBe(false);
  });

  it("rejects empty text with the validation message", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);
    const { value } = await invokeFormAction<CreatePostResult>(
      "createPost",
      form({ text: "   " }),
      cookie,
    );
    expect(value).toEqual({
      ok: false,
      error: "Posts must be 1 to 256 characters.",
    });
    expect(await prisma.post.count()).toBe(0);
  });
});

describe("createReply", () => {
  it("rejects a missing parent and a non-status parent", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);
    const article = await createPostFixture({
      authorId: user.id,
      kind: "ARTICLE",
      text: "long form",
    });
    const missing: CreatePostResult = (
      await invokeFormAction<CreatePostResult>(
        "createReply",
        form({ parentId: "post_missing", text: "hi" }),
        cookie,
      )
    ).value;
    expect(missing).toEqual({
      ok: false,
      error: "That post is no longer available.",
    });
    const nonStatus: CreatePostResult = (
      await invokeFormAction<CreatePostResult>(
        "createReply",
        form({ parentId: article.id, text: "hi" }),
        cookie,
      )
    ).value;
    expect(nonStatus).toEqual({
      ok: false,
      error: "That post is no longer available.",
    });
    expect(await prisma.post.count()).toBe(1);
  });

  it("creates the reply and increments the parent reply count", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);
    const parent = await createPostFixture({
      authorId: user.id,
      text: "parent",
    });

    const { value } = await invokeFormAction<CreatePostResult>(
      "createReply",
      form({ parentId: parent.id, text: "first reply" }),
      cookie,
    );
    expect(value).toEqual({ ok: true });

    const updatedParent = await prisma.post.findUniqueOrThrow({
      where: { id: parent.id },
    });
    expect(updatedParent.replyCount).toBe(1);
    const reply = await prisma.post.findFirstOrThrow({
      where: { parentId: parent.id },
    });
    expect(reply.authorId).toBe(user.id);
    expect(reply.kind).toBe("STAT");
    expect(reply.text).toBe("first reply");
  });
});

describe("updatePostText", () => {
  it("rejects unknown posts, articles, and posts owned by someone else", async () => {
    const owner = await createUserFixture({ username: "owner" });
    const other = await createUserFixture({ username: "other" });
    const cookie: string = await sessionCookie(other.id);
    const article = await createPostFixture({
      authorId: owner.id,
      kind: "ARTICLE",
      text: "article",
    });
    const owned = await createPostFixture({
      authorId: owner.id,
      text: "owned by owner",
    });

    const missing = (
      await invokeFormAction<CreatePostResult>(
        "updatePostText",
        form({ postId: "post_missing", text: "new" }),
        cookie,
      )
    ).value;
    expect(missing).toEqual({
      ok: false,
      error: "That post is no longer available.",
    });

    const notArticle = (
      await invokeFormAction<CreatePostResult>(
        "updatePostText",
        form({ postId: article.id, text: "new" }),
        cookie,
      )
    ).value;
    expect(notArticle).toEqual({
      ok: false,
      error: "Only status posts can be edited.",
    });

    const notOwner = (
      await invokeFormAction<CreatePostResult>(
        "updatePostText",
        form({ postId: owned.id, text: "new" }),
        cookie,
      )
    ).value;
    expect(notOwner).toEqual({
      ok: false,
      error: "You can edit only your own posts.",
    });
  });

  it("updates the text and stamps editedAt", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);
    const post = await createPostFixture({
      authorId: user.id,
      text: "before",
    });

    const { value } = await invokeFormAction<CreatePostResult>(
      "updatePostText",
      form({ postId: post.id, text: "after" }),
      cookie,
    );
    expect(value).toEqual({ ok: true });

    const updated = await prisma.post.findUniqueOrThrow({
      where: { id: post.id },
    });
    expect(updated.text).toBe("after");
    expect(updated.editedAt).not.toBeNull();

    const { value: feed } = await callServer(() => getFeed("discover"));
    const card = feed.find((entry) => entry.id === post.id);
    expect(card?.edited).toBe(true);
  });
});

describe("setLike", () => {
  it("rejects a signed-out viewer, an invalid intent, and a missing post", async () => {
    const user = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({ authorId: user.id });

    const signedOut = (await callServer(() => setLike(post.id, "like"))).value;
    expect(signedOut).toEqual({
      ok: false,
      error: "You need to be signed in to like posts.",
    });

    const cookie: string = await sessionCookie(user.id);
    const badIntent = (
      await callServer(() => setLike(post.id, "heart"), cookie)
    ).value;
    expect(badIntent).toEqual({
      ok: false,
      error: "That like action is not supported.",
    });

    const missing = (
      await callServer(() => setLike("post_missing", "like"), cookie)
    ).value;
    expect(missing).toEqual({
      ok: false,
      error: "That post is no longer available.",
    });
  });

  it("is idempotent and never drops the stored counter below zero", async () => {
    const user = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({
      authorId: user.id,
      likeCount: 0,
    });
    const cookie: string = await sessionCookie(user.id);

    const first = (await callServer(() => setLike(post.id, "like"), cookie)).value;
    expect(first).toEqual({ ok: true, liked: true, likes: 1 });
    const again = (await callServer(() => setLike(post.id, "like"), cookie)).value;
    expect(again).toEqual({ ok: true, liked: true, likes: 1 });
    expect(await prisma.like.count({ where: { postId: post.id } })).toBe(1);

    const removed = (await callServer(() => setLike(post.id, "unlike"), cookie)).value;
    expect(removed).toEqual({ ok: true, liked: false, likes: 0 });
    const removedAgain = (await callServer(() => setLike(post.id, "unlike"), cookie)).value;
    expect(removedAgain).toEqual({ ok: true, liked: false, likes: 0 });

    // A stale row with a zero counter must not go negative.
    await prisma.like.create({ data: { userId: user.id, postId: post.id } });
    const floor = (await callServer(() => setLike(post.id, "unlike"), cookie)).value;
    expect(floor).toEqual({ ok: true, liked: false, likes: 0 });
    const stored = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(stored.likeCount).toBe(0);
  });
});

describe("setBookmark", () => {
  it("is idempotent and keeps the saved counter at the zero floor", async () => {
    const user = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({ authorId: user.id });
    const cookie: string = await sessionCookie(user.id);

    const saved = (await callServer(() => setBookmark(post.id, "save"), cookie)).value;
    expect(saved).toEqual({ ok: true, saved: true, saves: 1 });
    const twice = (await callServer(() => setBookmark(post.id, "save"), cookie)).value;
    expect(twice).toEqual({ ok: true, saved: true, saves: 1 });
    expect(await prisma.bookmark.count({ where: { postId: post.id } })).toBe(1);

    const unsaved = (await callServer(() => setBookmark(post.id, "unsave"), cookie)).value;
    expect(unsaved).toEqual({ ok: true, saved: false, saves: 0 });
    const again = (await callServer(() => setBookmark(post.id, "unsave"), cookie)).value;
    expect(again).toEqual({ ok: true, saved: false, saves: 0 });

    await prisma.bookmark.create({ data: { userId: user.id, postId: post.id } });
    const floor = (await callServer(() => setBookmark(post.id, "unsave"), cookie)).value;
    expect(floor).toEqual({ ok: true, saved: false, saves: 0 });
    const stored = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(stored.saveCount).toBe(0);
  });
});

describe("setRepost", () => {
  it("is idempotent and keeps the repost counter at the zero floor", async () => {
    const user = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({ authorId: user.id });
    const cookie: string = await sessionCookie(user.id);

    const reposted = (await callServer(() => setRepost(post.id, "repost"), cookie)).value;
    expect(reposted).toEqual({ ok: true, reposted: true, reposts: 1 });
    const twice = (await callServer(() => setRepost(post.id, "repost"), cookie)).value;
    expect(twice).toEqual({ ok: true, reposted: true, reposts: 1 });
    expect(await prisma.repost.count({ where: { postId: post.id } })).toBe(1);

    const undone = (await callServer(() => setRepost(post.id, "unrepost"), cookie)).value;
    expect(undone).toEqual({ ok: true, reposted: false, reposts: 0 });
    const again = (await callServer(() => setRepost(post.id, "unrepost"), cookie)).value;
    expect(again).toEqual({ ok: true, reposted: false, reposts: 0 });

    await prisma.repost.create({ data: { userId: user.id, postId: post.id } });
    const floor = (await callServer(() => setRepost(post.id, "unrepost"), cookie)).value;
    expect(floor).toEqual({ ok: true, reposted: false, reposts: 0 });
    const stored = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(stored.repostCount).toBe(0);
  });

  it("rejects a signed-out viewer and a missing post", async () => {
    const user = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({ authorId: user.id });
    const signedOut = (await callServer(() => setRepost(post.id, "repost"))).value;
    expect(signedOut).toEqual({
      ok: false,
      error: "You need to be signed in to repost.",
    });
    const cookie: string = await sessionCookie(user.id);
    const missing = (
      await callServer(() => setRepost("post_missing", "repost"), cookie)
    ).value;
    expect(missing).toEqual({
      ok: false,
      error: "That post is no longer available.",
    });
  });
});

describe("getBookmarks", () => {
  it("returns nothing for a signed-out visitor", async () => {
    const { value } = await callServer(() => getBookmarks());
    expect(value).toEqual([]);
  });

  it("reflects saved, liked, and reposted state, newest bookmark first", async () => {
    const viewer = await createUserFixture({ username: "viewer" });
    const author = await createUserFixture({ username: "author" });
    const older = await createPostFixture({
      authorId: author.id,
      text: "older saved",
    });
    const newer = await createPostFixture({
      authorId: author.id,
      text: "newer saved",
    });
    await prisma.bookmark.createMany({
      data: [
        {
          userId: viewer.id,
          postId: older.id,
          createdAt: new Date("2026-03-01T00:00:00Z"),
        },
        {
          userId: viewer.id,
          postId: newer.id,
          createdAt: new Date("2026-03-02T00:00:00Z"),
        },
      ],
    });
    await prisma.like.create({ data: { userId: viewer.id, postId: older.id } });
    await prisma.repost.create({
      data: { userId: viewer.id, postId: newer.id },
    });
    const cookie: string = await sessionCookie(viewer.id);

    const { value } = await callServer(() => getBookmarks(), cookie);
    expect(ids(value)).toEqual([newer.id, older.id]);
    expect(value[0].saved).toBe(true);
    expect(value[0].reposted).toBe(true);
    expect(value[1].saved).toBe(true);
    expect(value[1].liked).toBe(true);
  });
});

describe("setFollow and suggested profiles", () => {
  it("rejects signed-out, empty, self, missing, and unsupported follow requests", async () => {
    const user = await createUserFixture({ username: "ada" });
    const signedOut = (
      await invokeFormAction<{ ok: boolean }>(
        "setFollow",
        form({ handle: "grace", intent: "follow" }),
      )
    ).value;
    expect(signedOut).toMatchObject({
      ok: false,
      error: "You need to be signed in to follow people.",
    });

    const cookie: string = await sessionCookie(user.id);
    const empty = (
      await invokeFormAction<{ ok: boolean; error?: string }>(
        "setFollow",
        form({ handle: "  @  ", intent: "follow" }),
        cookie,
      )
    ).value;
    expect(empty.error).toBe("A profile handle is required.");

    const self = (
      await invokeFormAction<{ ok: boolean; error?: string }>(
        "setFollow",
        form({ handle: "ADA", intent: "follow" }),
        cookie,
      )
    ).value;
    expect(self.error).toBe("You cannot follow yourself.");

    const missing = (
      await invokeFormAction<{ ok: boolean; error?: string }>(
        "setFollow",
        form({ handle: "nobody", intent: "follow" }),
        cookie,
      )
    ).value;
    expect(missing.error).toBe("That account could not be found.");

    const badIntent = (
      await invokeFormAction<{ ok: boolean; error?: string }>(
        "setFollow",
        form({ handle: "grace", intent: "like" }),
        cookie,
      )
    ).value;
    expect(badIntent.error).toBe("That follow action is not supported.");
  });

  it("follows and unfollows idempotently with a case-insensitive handle", async () => {
    const viewer = await createUserFixture({ username: "viewer" });
    const target = await createUserFixture({ username: "grace" });
    const cookie: string = await sessionCookie(viewer.id);

    const followed = await invokeFormAction<{ ok: boolean; following?: boolean }>(
      "setFollow",
      form({ handle: "GRACE", intent: "follow" }),
      cookie,
    );
    expect(followed.value).toEqual({ ok: true, following: true });
    expect(followed.response.headers.get("x-revalidate")).toContain(
      "socialSuggestedProfiles",
    );
    const again = await invokeFormAction<{ ok: boolean; following?: boolean }>(
      "setFollow",
      form({ handle: "@grace", intent: "follow" }),
      cookie,
    );
    expect(again.value).toEqual({ ok: true, following: true });
    expect(
      await prisma.follow.count({ where: { followerId: viewer.id } }),
    ).toBe(1);

    const unfollowed = await invokeFormAction<{
      ok: boolean;
      following?: boolean;
    }>(
      "setFollow",
      form({ handle: "grace", intent: "unfollow" }),
      cookie,
    );
    expect(unfollowed.value).toEqual({ ok: true, following: false });
    expect(
      await prisma.follow.count({
        where: { followerId: viewer.id, followeeId: target.id },
      }),
    ).toBe(0);
  });

  it("suggests people other than the viewer and the people already followed", async () => {
    const viewer = await createUserFixture({ username: "viewer" });
    const followed = await createUserFixture({ username: "followed" });
    await createUserFixture({ username: "alpha" });
    await createUserFixture({ username: "beta" });
    await createUserFixture({ username: "gamma" });
    const cookie: string = await sessionCookie(viewer.id);
    await invokeFormAction(
      "setFollow",
      form({ handle: "followed", intent: "follow" }),
      cookie,
    );

    const { value: signedOut } = await callServer(() =>
      getSuggestedProfiles(),
    );
    expect(signedOut).toHaveLength(3);

    const { value: signedIn } = await callServer(
      () => getSuggestedProfiles(),
      cookie,
    );
    expect(signedIn).toHaveLength(3);
    const handles: string[] = signedIn.map(
      (profile: { handle: string }): string => profile.handle,
    );
    expect(handles).not.toContain("viewer");
    expect(handles).not.toContain("followed");
    expect(signedIn.every((profile: { isFollowing?: boolean }): boolean =>
      profile.isFollowing === false,
    )).toBe(true);
    expect(followed.username).toBe("followed");
  });
});

describe("getPostThread", () => {
  it("rejects an empty handle, wrong type, missing id, missing post, handle mismatch, and article", async () => {
    const author = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({ authorId: author.id });
    const article = await createPostFixture({
      authorId: author.id,
      kind: "ARTICLE",
      text: "article",
    });

    expect((await callServer(() => getPostThread("", "status", post.id))).value).toBeNull();
    expect((await callServer(() => getPostThread("ada", "article", post.id))).value).toBeNull();
    expect((await callServer(() => getPostThread("ada", "status", ""))).value).toBeNull();
    expect((await callServer(() => getPostThread("ada", "status", "post_missing"))).value).toBeNull();
    expect((await callServer(() => getPostThread("grace", "status", post.id))).value).toBeNull();
    expect((await callServer(() => getPostThread("ada", "status", article.id))).value).toBeNull();
  });

  it("returns the post with replies oldest-first", async () => {
    const author = await createUserFixture({ username: "ada" });
    const post = await createPostFixture({
      authorId: author.id,
      text: "thread root",
      createdAt: new Date("2026-04-01T00:00:00Z"),
    });
    const oldest = await createPostFixture({
      authorId: author.id,
      text: "oldest reply",
      parentId: post.id,
      createdAt: new Date("2026-04-01T01:00:00Z"),
    });
    const middle = await createPostFixture({
      authorId: author.id,
      text: "middle reply",
      parentId: post.id,
      createdAt: new Date("2026-04-01T02:00:00Z"),
    });
    const newest = await createPostFixture({
      authorId: author.id,
      text: "newest reply",
      parentId: post.id,
      createdAt: new Date("2026-04-01T03:00:00Z"),
    });

    const { value } = await callServer(() =>
      getPostThread("@ADA", "STATUS", post.id),
    );
    expect(value?.post.id).toBe(post.id);
    expect(value?.replies.map((reply) => reply.id)).toEqual([
      oldest.id,
      middle.id,
      newest.id,
    ]);
  });
});

describe("getProfilePage", () => {
  it("returns null for a missing handle", async () => {
    const { value } = await callServer(() => getProfilePage("nobody"));
    expect(value).toBeNull();
  });

  it("fills every tab from authored and liked posts and flags viewer state", async () => {
    const profile = await createUserFixture({
      username: "ada",
      displayName: "Ada",
    });
    const viewer = await createUserFixture({ username: "viewer" });
    const rootNew = await createPostFixture({
      authorId: profile.id,
      text: "new root",
      createdAt: new Date("2026-05-03T00:00:00Z"),
    });
    const rootOld = await createPostFixture({
      authorId: profile.id,
      text: "old root",
      createdAt: new Date("2026-05-01T00:00:00Z"),
    });
    const reply = await createPostFixture({
      authorId: profile.id,
      text: "a reply",
      parentId: rootOld.id,
      createdAt: new Date("2026-05-02T00:00:00Z"),
    });
    const mediaPost = await createPostFixture({
      authorId: profile.id,
      text: "with media",
      createdAt: new Date("2026-05-04T00:00:00Z"),
    });
    await prisma.postMedia.create({
      data: { postId: mediaPost.id, index: 0 },
    });
    const likedByProfile = await createPostFixture({
      authorId: viewer.id,
      text: "liked by ada",
    });
    await prisma.like.create({
      data: { userId: profile.id, postId: likedByProfile.id },
    });
    await prisma.like.create({
      data: { userId: viewer.id, postId: rootNew.id },
    });
    await prisma.follow.create({
      data: { followerId: viewer.id, followeeId: profile.id },
    });
    await prisma.follow.create({
      data: { followerId: profile.id, followeeId: viewer.id },
    });
    const cookie: string = await sessionCookie(viewer.id);

    const { value } = await callServer(() => getProfilePage("@ADA"), cookie);
    expect(value).not.toBeNull();
    expect(value?.profile.handle).toBe("ada");
    expect(value?.profile.name).toBe("Ada");
    expect(value?.profile.avatar).toBe("/profile-picture.svg");
    expect(value?.profile.cover).toBe("/profile-cover.svg");
    expect(value?.profile.bio).toBe("");
    expect(value?.profile.website).toBe("");
    expect(value?.profile.following).toBe(1);
    expect(value?.profile.followers).toBe(1);
    expect(value?.profile.isFollowing).toBe(true);

    expect(ids(value?.posts ?? [])).toEqual([
      mediaPost.id,
      rootNew.id,
      rootOld.id,
    ]);
    expect(ids(value?.replies ?? [])).toEqual([reply.id]);
    expect(ids(value?.media ?? [])).toEqual([mediaPost.id]);
    expect(ids(value?.likes ?? [])).toEqual([likedByProfile.id]);
    expect(value?.posts[1].liked).toBe(true);
    expect(value?.posts[1].saved).toBe(false);
  });
});

describe("settings", () => {
  it("returns null for both settings reads without a session", async () => {
    expect((await callServer(() => getSettingsPage())).value).toBeNull();
    expect((await callServer(() => getNotificationPreferences())).value).toBeNull();
  });

  it("maps the user onto the settings shape with a joined date", async () => {
    const user = await createUserFixture({
      username: "ada",
      displayName: "Ada Lovelace",
      email: "ada@example.test",
      createdAt: new Date("2026-03-15T12:00:00Z"),
    });
    await prisma.user.update({
      where: { id: user.id },
      data: {
        bio: "Mathematician",
        website: "https://ada.example",
        avatarUrl: "/avatar.png",
        coverUrl: "https://cdn.example/cover.png",
      },
    });
    const cookie: string = await sessionCookie(user.id);

    const { value } = await callServer(() => getSettingsPage(), cookie);
    expect(value).toEqual({
      name: "Ada Lovelace",
      handle: "ada",
      email: "ada@example.test",
      bio: "Mathematician",
      website: "https://ada.example",
      avatarUrl: "/avatar.png",
      coverUrl: "https://cdn.example/cover.png",
      joined: "Joined March 2026",
    });
  });

  it("renders missing optional profile fields as empty strings", async () => {
    const user = await createUserFixture({
      username: "minimal",
      displayName: null,
    });
    const cookie: string = await sessionCookie(user.id);
    const { value } = await callServer(() => getSettingsPage(), cookie);
    expect(value?.name).toBe("");
    expect(value?.bio).toBe("");
    expect(value?.website).toBe("");
    expect(value?.avatarUrl).toBe("");
    expect(value?.coverUrl).toBe("");
  });

  it("normalizes the profile update and clears empty optional fields", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);

    const { value } = await invokeFormAction<{ ok: boolean }>(
      "updateProfile",
      form({
        displayName: "  Ada Lovelace  ",
        bio: "  Mathematician  ",
        website: "ada.example/profile",
        avatarUrl: "/avatar.png",
        coverUrl: "https://cdn.example/cover.png",
      }),
      cookie,
    );
    expect(value).toEqual({ ok: true });

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(stored.displayName).toBe("Ada Lovelace");
    expect(stored.bio).toBe("Mathematician");
    expect(stored.website).toBe("https://ada.example/profile");
    expect(stored.avatarUrl).toBe("/avatar.png");
    expect(stored.coverUrl).toBe("https://cdn.example/cover.png");

    const cleared = await invokeFormAction<{ ok: boolean }>(
      "updateProfile",
      form({
        displayName: "Ada",
        bio: "   ",
        website: "",
        avatarUrl: "",
        coverUrl: "",
      }),
      cookie,
    );
    expect(cleared.value).toEqual({ ok: true });
    const emptied = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(emptied.bio).toBeNull();
    expect(emptied.website).toBeNull();
    expect(emptied.avatarUrl).toBeNull();
    expect(emptied.coverUrl).toBeNull();
  });

  it("rejects non-web website and image URLs and an empty display name", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);
    const cases: { entries: Record<string, string>; error: string }[] = [
      {
        entries: {
          displayName: "Ada",
          bio: "",
          website: "javascript:alert(1)",
          avatarUrl: "",
          coverUrl: "",
        },
        error: "Website must be an http or https URL.",
      },
      {
        entries: {
          displayName: "Ada",
          bio: "",
          website: "ftp://example.test",
          avatarUrl: "",
          coverUrl: "",
        },
        error: "Website must be an http or https URL.",
      },
      {
        entries: {
          displayName: "Ada",
          bio: "",
          website: "//evil.example",
          avatarUrl: "",
          coverUrl: "",
        },
        error: "Website must be an http or https URL.",
      },
      {
        entries: {
          displayName: "Ada",
          bio: "",
          website: "",
          avatarUrl: "//evil.example/avatar.png",
          coverUrl: "",
        },
        error: "Avatar URL must be an http or https URL or a path starting with /.",
      },
      {
        entries: {
          displayName: "Ada",
          bio: "",
          website: "",
          avatarUrl: "",
          coverUrl: "data:image/png;base64,AAAA",
        },
        error: "Cover URL must be an http or https URL or a path starting with /.",
      },
      {
        entries: {
          displayName: "   ",
          bio: "",
          website: "",
          avatarUrl: "",
          coverUrl: "",
        },
        error: "Display name is required.",
      },
    ];

    for (const testCase of cases) {
      const { value } = await invokeFormAction<{ ok: boolean; error?: string }>(
        "updateProfile",
        form(testCase.entries),
        cookie,
      );
      expect(value.ok).toBe(false);
      expect(value.error).toBe(testCase.error);
    }

    const signedOut = await invokeFormAction<{ ok: boolean; error?: string }>(
      "updateProfile",
      form({
        displayName: "Ada",
        bio: "",
        website: "",
        avatarUrl: "",
        coverUrl: "",
      }),
    );
    expect(signedOut.value.error).toBe(
      "You need to be signed in to update your profile.",
    );
  });
});

describe("notification preferences", () => {
  it("defaults to every preference enabled", async () => {
    const user = await createUserFixture({ username: "ada" });
    expect(await readNotificationPreferences(user.id)).toEqual({
      likes: true,
      replies: true,
      follows: true,
      reposts: true,
      mentions: true,
    });
  });

  it("upserts the form checkboxes and rejects an unknown checkbox value", async () => {
    const user = await createUserFixture({ username: "ada" });
    const cookie: string = await sessionCookie(user.id);

    const first = await invokeFormAction<{ ok: boolean }>(
      "updateNotificationPreferences",
      form({ likes: "on" }),
      cookie,
    );
    expect(first.value).toEqual({ ok: true });
    expect(await prisma.notificationPreference.count()).toBe(1);
    expect(await readNotificationPreferences(user.id)).toEqual({
      likes: true,
      replies: false,
      follows: false,
      reposts: false,
      mentions: false,
    });

    const second = await invokeFormAction<{ ok: boolean }>(
      "updateNotificationPreferences",
      form({ likes: "on", replies: "on", mentions: "on" }),
      cookie,
    );
    expect(second.value).toEqual({ ok: true });
    expect(await prisma.notificationPreference.count()).toBe(1);
    const stored: NotificationPreferences = await readNotificationPreferences(
      user.id,
    );
    expect(stored).toEqual({
      likes: true,
      replies: true,
      follows: false,
      reposts: false,
      mentions: true,
    });

    const invalid = await invokeFormAction<{ ok: boolean; error?: string }>(
      "updateNotificationPreferences",
      form({ likes: "yes" }),
      cookie,
    );
    expect(invalid.value).toEqual({
      ok: false,
      error: "Those notification settings are not valid.",
    });
  });
});

describe("getNotifications", () => {
  it("returns nothing for a signed-out visitor", async () => {
    expect((await callServer(() => getNotifications())).value).toEqual([]);
  });

  it("returns the viewer's notifications newest first with readable actions", async () => {
    const viewer = await createUserFixture({ username: "viewer" });
    const actor = await createUserFixture({
      username: "alice",
      displayName: "Alice",
    });
    const other = await createUserFixture({ username: "other" });
    await prisma.notification.createMany({
      data: [
        {
          recipientId: viewer.id,
          actorId: actor.id,
          kind: "LIKED_POST",
          createdAt: new Date("2026-06-01T00:00:00Z"),
          isFallback: true,
        },
        {
          recipientId: viewer.id,
          actorId: other.id,
          kind: "REPLIED",
          createdAt: new Date("2026-06-02T00:00:00Z"),
        },
        {
          recipientId: viewer.id,
          actorId: actor.id,
          kind: "FOLLOWED",
          createdAt: new Date("2026-06-03T00:00:00Z"),
        },
        {
          recipientId: viewer.id,
          actorId: other.id,
          kind: "MENTIONED_COMMUNITY",
          createdAt: new Date("2026-06-04T00:00:00Z"),
        },
        {
          recipientId: other.id,
          actorId: actor.id,
          kind: "LIKED_POST",
          createdAt: new Date("2026-06-05T00:00:00Z"),
        },
      ],
    });
    const cookie: string = await sessionCookie(viewer.id);

    const { value } = await callServer(() => getNotifications(), cookie);
    expect(value).toHaveLength(4);
    expect(value[0].kind).toBe("MENTIONED_COMMUNITY");
    expect(value[0].action).toBe("mentioned you in a community post");
    expect(value[1].action).toBe("started following you");
    expect(value[2].action).toBe("replied to your post");
    expect(value[3].action).toBe("liked your post");
    expect(value[3].isFallback).toBe(true);
    expect(value[1].actor).toBe("Alice");
    expect(value[1].handle).toBe("alice");
  });

  it("filters notifications by the viewer's preferences", async () => {
    const viewer = await createUserFixture({ username: "viewer" });
    const actor = await createUserFixture({ username: "alice" });
    await prisma.notification.createMany({
      data: [
        {
          recipientId: viewer.id,
          actorId: actor.id,
          kind: "LIKED_POST",
          createdAt: new Date("2026-07-01T00:00:00Z"),
        },
        {
          recipientId: viewer.id,
          actorId: actor.id,
          kind: "REPLIED",
          createdAt: new Date("2026-07-02T00:00:00Z"),
        },
        {
          recipientId: viewer.id,
          actorId: actor.id,
          kind: "MENTIONED",
          createdAt: new Date("2026-07-03T00:00:00Z"),
        },
      ],
    });
    const cookie: string = await sessionCookie(viewer.id);
    const updated = await invokeFormAction<{ ok: boolean }>(
      "updateNotificationPreferences",
      form({ replies: "on" }),
      cookie,
    );
    expect(updated.value).toEqual({ ok: true });

    const { value } = await callServer(() => getNotifications(), cookie);
    expect(value).toHaveLength(1);
    expect(value[0].kind).toBe("REPLIED");
  });
});

describe("generateDemoContent", () => {
  it("creates nothing when the fallback people are missing", async () => {
    const user = await createUserFixture({ username: "newbie" });
    await generateDemoContent(user.id);
    expect(await prisma.post.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.bookmark.count()).toBe(0);
  });

  it("creates fallback posts, notifications, and bookmarks once", async () => {
    seedFallbackFixtures();
    expect(await prisma.user.count({ where: { isFallback: true } })).toBe(18);
    expect(await prisma.post.count({ where: { isFallback: true } })).toBe(3);
    expect(
      await prisma.community.count({ where: { name: "SolidJS" } }),
    ).toBe(1);
    const parent = await prisma.post.findFirstOrThrow({
      where: {
        author: { username: "ariachen" },
        text: { startsWith: "Just shipped the new feed layout" },
      },
    });
    const user = await createUserFixture({ username: "newbie" });

    await generateDemoContent(user.id);

    const posts = await prisma.post.findMany({ where: { authorId: user.id } });
    expect(posts).toHaveLength(4);
    expect(posts.every((post) => post.isFallback)).toBe(true);
    const replies = posts.filter((post) => post.parentId !== null);
    expect(replies).toHaveLength(1);
    // The reply attaches to the seeded ariachen parent post, not a new copy.
    expect(replies[0].parentId).toBe(parent.id);
    expect(posts.filter((post) => post.kind === "ARTICLE")).toHaveLength(1);
    const mediaPosts = await prisma.postMedia.findMany({
      where: { postId: { in: ids(posts) } },
    });
    expect(mediaPosts).toHaveLength(3);
    expect(
      posts.filter((post) => post.replyCount === 4).length,
    ).toBe(1);

    const notifications = await prisma.notification.findMany({
      where: { recipientId: user.id },
      include: { actor: { select: { isFallback: true } } },
    });
    expect(notifications).toHaveLength(18);
    expect(notifications.every((row) => row.isFallback)).toBe(true);
    expect(notifications.every((row) => row.actor.isFallback)).toBe(true);
    expect(
      new Set(notifications.map((row) => row.kind)),
    ).toEqual(
      new Set([
        "LIKED_POST",
        "LIKED_COMMENT",
        "REPLIED",
        "FOLLOWED",
        "REPOSTED",
        "MENTIONED",
        "MENTIONED_COMMUNITY",
      ]),
    );

    const bookmarks = await prisma.bookmark.findMany({
      where: { userId: user.id },
    });
    expect(bookmarks).toHaveLength(2);
    expect(bookmarks.every((row) => row.isFallback)).toBe(true);

    await generateDemoContent(user.id);
    expect(await prisma.post.count({ where: { authorId: user.id } })).toBe(4);
    expect(
      await prisma.notification.count({ where: { recipientId: user.id } }),
    ).toBe(18);
    expect(await prisma.bookmark.count({ where: { userId: user.id } })).toBe(2);
  });
});
