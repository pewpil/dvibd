import { createStore } from "solid-js";
import type {
  CommunitySummary,
  CreatePostResult,
  FollowResult,
  HappeningSummary,
  LikeResult,
  NotificationCard,
  NotificationKind,
  NotificationPreferences,
  PostCard,
  PostEditResult,
  PostThreadPage,
  ProfilePage,
  SettingsProfile,
  SuggestedProfile,
  TrendTopic,
  UpdateNotificationPreferencesResult,
  UpdateProfileResult,
} from "../types/social";

export interface DemoUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  bio: string;
  website: string;
  avatarUrl: string;
  coverUrl: string;
  joined: string;
}

export interface DemoProfileInput {
  displayName: string;
  bio: string;
  website: string;
  avatarUrl: string;
  coverUrl: string;
}

interface DemoPost {
  id: string;
  author: string;
  kind: "stat" | "article";
  text: string;
  time: string;
  createdAt: number;
  media: number;
  reply: number;
  repost: number;
  like: number;
  save: number;
  views: number;
  edited: boolean;
  parentId: string | null;
}

interface DemoFollow {
  follower: string;
  followee: string;
}

interface DemoNotificationSeed {
  id: string;
  actor: string;
  kind: NotificationKind;
  time: string;
}

export interface DemoState {
  users: DemoUser[];
  posts: DemoPost[];
  follows: DemoFollow[];
  liked: string[];
  saved: string[];
  reposted: string[];
  currentUserId: string | null;
  preferences: NotificationPreferences;
}

const AVATAR: string = "/profile-picture.svg";

const COVER: string = "/profile-cover.svg";

const KIND_ACTIONS: Record<NotificationKind, string> = {
  LIKED_POST: "liked your post",
  LIKED_COMMENT: "liked your comment",
  REPLIED: "replied to your post",
  FOLLOWED: "started following you",
  REPOSTED: "reposted your post",
  MENTIONED: "mentioned you in a post",
  MENTIONED_COMMUNITY: "mentioned you in a community post",
};

const KIND_PREFERENCES: Record<
  NotificationKind,
  keyof NotificationPreferences
> = {
  LIKED_POST: "likes",
  LIKED_COMMENT: "likes",
  REPLIED: "replies",
  FOLLOWED: "follows",
  REPOSTED: "reposts",
  MENTIONED: "mentions",
  MENTIONED_COMMUNITY: "mentions",
};

const NOTIFICATION_SEEDS: DemoNotificationSeed[] = [
  { id: "n1", actor: "marcuslee", kind: "LIKED_POST", time: "18m" },
  { id: "n2", actor: "sofia.reyes", kind: "REPLIED", time: "46m" },
  { id: "n3", actor: "ariachen", kind: "FOLLOWED", time: "2h" },
  { id: "n4", actor: "dvibd", kind: "MENTIONED_COMMUNITY", time: "5h" },
  { id: "n5", actor: "liampark", kind: "LIKED_POST", time: "6h" },
  { id: "n6", actor: "noahb", kind: "REPOSTED", time: "7h" },
  { id: "n7", actor: "mia.ortiz", kind: "FOLLOWED", time: "9h" },
  { id: "n8", actor: "ethancole", kind: "REPLIED", time: "11h" },
  { id: "n9", actor: "zoe.n", kind: "LIKED_COMMENT", time: "13h" },
];

function person(
  username: string,
  displayName: string,
  bio: string = "",
  website: string = "",
): DemoUser {
  return {
    id: `user-${username}`,
    username: username,
    displayName: displayName,
    email: `${username}@dvibd.local`,
    bio: bio,
    website: website,
    avatarUrl: AVATAR,
    coverUrl: COVER,
    joined: "Joined December 2026",
  };
}

function initialUsers(): DemoUser[] {
  return [
    person("ariachen", "Aria Chen"),
    person("marcuslee", "Marcus Lee"),
    person("sofia.reyes", "Sofia Reyes"),
    person("designer", "Design Reviewer"),
    person("dvibd", "dvibd"),
    person("liampark", "Liam Park"),
    person("noahb", "Noah Bennett"),
    person("mia.ortiz", "Mia Ortiz"),
    person("ethancole", "Ethan Cole"),
    person("zoe.n", "Zoe Nakamura"),
    person("owenfrost", "Owen Frost"),
    person("isla.r", "Isla Romano"),
    person("calebs", "Caleb Singh"),
    person("ava.l", "Ava Lindqvist"),
    person("theom", "Theo Marchetti"),
    person("norah", "Nora Haddad"),
    person("jonahr", "Jonah Reyes"),
    person("priya.a", "Priya Anand"),
    person("felixb", "Felix Bauer"),
  ];
}

function initialPosts(): DemoPost[] {
  return [
    {
      id: "post-designer-slow-social",
      author: "designer",
      kind: "stat",
      text: "Slow social means every post gets room to breathe. No feeds that punish you for stepping away.",
      time: "1h",
      createdAt: 100,
      media: 3,
      reply: 4,
      repost: 12,
      like: 89,
      save: 6,
      views: 1,
      edited: false,
      parentId: null,
    },
    {
      id: "post-aria-feed-layout",
      author: "ariachen",
      kind: "stat",
      text: "Just shipped the new feed layout and it feels so much calmer. Slow social done right. #dvibd",
      time: "2h",
      createdAt: 90,
      media: 1,
      reply: 12,
      repost: 5,
      like: 48,
      save: 2,
      views: 0,
      edited: false,
      parentId: null,
    },
    {
      id: "post-marcus-solidstart",
      author: "marcuslee",
      kind: "article",
      text: "SolidStart v2 with fine-grained reactivity is genuinely a joy to build with. #SolidStart #WebDev #OpenSource",
      time: "5h",
      createdAt: 60,
      media: 7,
      reply: 8,
      repost: 22,
      like: 130,
      save: 15,
      views: 0,
      edited: false,
      parentId: null,
    },
    {
      id: "post-sofia-icons",
      author: "sofia.reyes",
      kind: "stat",
      text: "Spent the morning drawing icons. Lexend for headings, Rethink Sans for body, such a clean pairing. #dvibd",
      time: "8h",
      createdAt: 30,
      media: 0,
      reply: 3,
      repost: 1,
      like: 27,
      save: 9,
      views: 0,
      edited: false,
      parentId: null,
    },
  ];
}

function initialFollows(): DemoFollow[] {
  return [
    { follower: "ariachen", followee: "marcuslee" },
    { follower: "ariachen", followee: "sofia.reyes" },
    { follower: "marcuslee", followee: "ariachen" },
    { follower: "sofia.reyes", followee: "ariachen" },
    { follower: "dvibd", followee: "ariachen" },
    { follower: "liampark", followee: "ariachen" },
    { follower: "mia.ortiz", followee: "ariachen" },
    { follower: "noahb", followee: "ariachen" },
  ];
}

function initialState(): DemoState {
  return {
    users: initialUsers(),
    posts: initialPosts(),
    follows: initialFollows(),
    liked: [],
    saved: ["post-aria-feed-layout"],
    reposted: [],
    currentUserId: "user-ariachen",
    preferences: {
      likes: true,
      replies: true,
      follows: true,
      reposts: true,
      mentions: true,
    },
  };
}

const [demo, setDemo] = createStore<DemoState>(initialState());

function findUser(handle: string): DemoUser | undefined {
  const normalized: string = handle.trim().replace(/^@/, "").toLowerCase();
  return demo.users.find(
    (user: DemoUser): boolean => user.username.toLowerCase() === normalized,
  );
}

function findPost(postId: string): DemoPost | undefined {
  return demo.posts.find((post: DemoPost): boolean => post.id === postId);
}

function authorOf(post: DemoPost): DemoUser | undefined {
  return findUser(post.author);
}

function isFollowing(follower: string, followee: string): boolean {
  return demo.follows.some(
    (entry: DemoFollow): boolean =>
      entry.follower === follower && entry.followee === followee,
  );
}

function toPostCard(post: DemoPost): PostCard {
  const author: DemoUser | undefined = authorOf(post);
  return {
    id: post.id,
    name: author?.displayName ?? post.author,
    handle: author?.username ?? post.author,
    time: post.time,
    avatar: author?.avatarUrl,
    text: post.text,
    type: post.kind,
    media: post.media > 0 ? { count: post.media } : undefined,
    reply: post.reply,
    repost: post.repost,
    like: post.like,
    liked: demo.liked.includes(post.id),
    save: post.save,
    views: post.views,
    edited: post.edited,
  };
}

function sortedPosts(posts: DemoPost[]): DemoPost[] {
  return [...posts].sort(
    (left: DemoPost, right: DemoPost): number =>
      right.createdAt - left.createdAt,
  );
}

export function getCurrentUser(): DemoUser | null {
  const currentId: string | null = demo.currentUserId;
  if (currentId === null) {
    return null;
  }
  return (
    demo.users.find((user: DemoUser): boolean => user.id === currentId) ?? null
  );
}

export function getUser(handle: string): DemoUser | null {
  return findUser(handle) ?? null;
}

export function getFeed(mode: "discover" | "following"): PostCard[] {
  const viewer: DemoUser | null = getCurrentUser();
  if (mode === "following" && viewer === null) {
    return [];
  }
  const visible: DemoPost[] = demo.posts.filter((post: DemoPost): boolean => {
    if (post.parentId !== null) {
      return false;
    }
    if (mode === "following" && viewer !== null) {
      return (
        post.author === viewer.username ||
        isFollowing(viewer.username, post.author)
      );
    }
    return true;
  });
  return sortedPosts(visible).map(toPostCard);
}

export function getBookmarks(): PostCard[] {
  if (getCurrentUser() === null) {
    return [];
  }
  const saved: DemoPost[] = demo.posts.filter((post: DemoPost): boolean =>
    demo.saved.includes(post.id),
  );
  return sortedPosts(saved).map(toPostCard);
}

export function getTrending(): TrendTopic[] {
  return [
    { rank: 1, tag: "dvibd", posts: "2 posts" },
    { rank: 2, tag: "OpenSource", posts: "1 post" },
    { rank: 3, tag: "SolidStart", posts: "1 post" },
    { rank: 4, tag: "WebDev", posts: "1 post" },
  ];
}

export function getTagNames(): string[] {
  return [
    "dvibd",
    "OpenSource",
    "SolidStart",
    "WebDev",
    "Design",
    "SolidJS",
    "TypeScript",
    "CSS",
  ];
}

export function getSuggestedProfiles(): SuggestedProfile[] {
  return demo.users.slice(0, 3).map(
    (user: DemoUser): SuggestedProfile => ({
      name: user.displayName,
      handle: user.username,
    }),
  );
}

export function getCommunities(): CommunitySummary[] {
  return [
    { name: "SolidJS", members: "10 members" },
    { name: "Design Tokens", members: "8 members" },
    { name: "Indie Hacking", members: "6 members" },
  ];
}

export function getHappenings(): HappeningSummary[] {
  return [
    {
      id: "h1",
      title: "dvibd launches its public API",
      meta: ["dvibd", "2 posts"],
    },
    {
      id: "h2",
      title: "SolidStart v2 conference talks published",
      meta: ["SolidStart", "1 post"],
    },
    {
      id: "h3",
      title: "Community fundraiser for open-source fonts",
      meta: ["Design", "0 posts"],
    },
  ];
}

export function getNotifications(): NotificationCard[] {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return [];
  }
  return NOTIFICATION_SEEDS.flatMap((seed: DemoNotificationSeed) => {
    if (!demo.preferences[KIND_PREFERENCES[seed.kind]]) {
      return [];
    }
    const actor: DemoUser | undefined = findUser(seed.actor);
    if (actor === undefined) {
      return [];
    }
    return [
      {
        id: seed.id,
        actor: actor.displayName,
        handle: actor.username,
        avatar: actor.avatarUrl,
        action: KIND_ACTIONS[seed.kind],
        time: seed.time,
        kind: seed.kind,
        isFallback: true,
      },
    ];
  });
}

export function getNotificationPreferences(): NotificationPreferences | null {
  if (getCurrentUser() === null) {
    return null;
  }
  return {
    likes: demo.preferences.likes,
    replies: demo.preferences.replies,
    follows: demo.preferences.follows,
    reposts: demo.preferences.reposts,
    mentions: demo.preferences.mentions,
  };
}

export function getSettingsPage(): SettingsProfile | null {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return null;
  }
  return {
    name: viewer.displayName,
    handle: viewer.username,
    email: viewer.email,
    bio: viewer.bio,
    website: viewer.website,
    avatarUrl: viewer.avatarUrl,
    coverUrl: viewer.coverUrl,
    joined: viewer.joined,
  };
}

export function getProfilePage(handle: string): ProfilePage | null {
  const user: DemoUser | undefined = findUser(handle);
  if (user === undefined) {
    return null;
  }
  const viewer: DemoUser | null = getCurrentUser();
  const authored: DemoPost[] = sortedPosts(
    demo.posts.filter((post: DemoPost): boolean => post.author === user.username),
  );
  const followerCount: number = demo.follows.filter(
    (entry: DemoFollow): boolean => entry.followee === user.username,
  ).length;
  const followingCount: number = demo.follows.filter(
    (entry: DemoFollow): boolean => entry.follower === user.username,
  ).length;
  const likedPosts: DemoPost[] =
    viewer !== null && viewer.username === user.username
      ? demo.posts.filter((post: DemoPost): boolean =>
          demo.liked.includes(post.id),
        )
      : [];
  return {
    profile: {
      name: user.displayName,
      handle: user.username,
      avatar: user.avatarUrl,
      cover: user.coverUrl,
      bio: user.bio,
      website: user.website,
      following: followingCount,
      followers: followerCount,
      isFollowing:
        viewer !== null &&
        viewer.username !== user.username &&
        isFollowing(viewer.username, user.username),
    },
    posts: authored.map(toPostCard),
    replies: authored
      .filter((post: DemoPost): boolean => post.parentId !== null)
      .map(toPostCard),
    media: authored
      .filter((post: DemoPost): boolean => post.media > 0)
      .map(toPostCard),
    likes: likedPosts.map(toPostCard),
  };
}

export function getPostThread(
  handle: string,
  type: string,
  id: string,
): PostThreadPage | null {
  const user: DemoUser | undefined = findUser(handle);
  if (user === undefined || type.toLowerCase() !== "status") {
    return null;
  }
  const post: DemoPost | undefined = findPost(id);
  if (
    post === undefined ||
    post.kind !== "stat" ||
    post.author !== user.username
  ) {
    return null;
  }
  const replies: DemoPost[] = sortedPosts(
    demo.posts.filter((entry: DemoPost): boolean => entry.parentId === post.id),
  );
  return {
    post: toPostCard(post),
    replies: replies.map(toPostCard),
  };
}

export function createPost(text: string): CreatePostResult {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return { ok: false, error: "You need to be signed in to post." };
  }
  const value: string = text.trim();
  if (value.length === 0 || value.length > 256) {
    return { ok: false, error: "Posts must be 1 to 256 characters." };
  }
  const post: DemoPost = {
    id: `post-${Date.now()}`,
    author: viewer.username,
    kind: "stat",
    text: value,
    time: "now",
    createdAt: Date.now(),
    media: 0,
    reply: 0,
    repost: 0,
    like: 0,
    save: 0,
    views: 0,
    edited: false,
    parentId: null,
  };
  setDemo((state: DemoState): void => {
    state.posts.push(post);
  });
  return { ok: true };
}

export function createReply(parentId: string, text: string): CreatePostResult {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return { ok: false, error: "You need to be signed in to reply." };
  }
  const parent: DemoPost | undefined = findPost(parentId);
  if (parent === undefined || parent.kind !== "stat") {
    return { ok: false, error: "That post is no longer available." };
  }
  const value: string = text.trim();
  if (value.length === 0 || value.length > 256) {
    return { ok: false, error: "Replies must be 1 to 256 characters." };
  }
  const reply: DemoPost = {
    id: `post-${Date.now()}`,
    author: viewer.username,
    kind: "stat",
    text: value,
    time: "now",
    createdAt: Date.now(),
    media: 0,
    reply: 0,
    repost: 0,
    like: 0,
    save: 0,
    views: 0,
    edited: false,
    parentId: parent.id,
  };
  setDemo((state: DemoState): void => {
    state.posts.push(reply);
    state.posts.forEach((post: DemoPost): void => {
      if (post.id === parent.id) {
        post.reply += 1;
      }
    });
  });
  return { ok: true };
}

export function updatePostText(postId: string, text: string): PostEditResult {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return { ok: false, error: "You need to be signed in to edit." };
  }
  const post: DemoPost | undefined = findPost(postId);
  if (post === undefined) {
    return { ok: false, error: "That post is no longer available." };
  }
  if (post.author !== viewer.username) {
    return { ok: false, error: "You can edit only your own posts." };
  }
  if (post.kind !== "stat") {
    return { ok: false, error: "Only status posts can be edited." };
  }
  const value: string = text.trim();
  if (value.length === 0 || value.length > 256) {
    return { ok: false, error: "Posts must be 1 to 256 characters." };
  }
  setDemo((state: DemoState): void => {
    state.posts.forEach((entry: DemoPost): void => {
      if (entry.id === postId) {
        entry.text = value;
        entry.edited = true;
      }
    });
  });
  return { ok: true };
}

export function setLike(postId: string, intent: "like" | "unlike"): LikeResult {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return { ok: false, error: "You need to be signed in to like posts." };
  }
  const post: DemoPost | undefined = findPost(postId);
  if (post === undefined) {
    return { ok: false, error: "That post is no longer available." };
  }
  setDemo((state: DemoState): void => {
    const index: number = state.liked.indexOf(postId);
    if (intent === "like" && index === -1) {
      state.liked.push(postId);
    } else if (intent === "unlike" && index !== -1) {
      state.liked.splice(index, 1);
    }
  });
  const liked: boolean = demo.liked.includes(postId);
  return {
    ok: true,
    liked: liked,
    likes: Math.max(0, post.like + (liked ? 1 : 0)),
  };
}

export function toggleSaved(postId: string): boolean {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null || findPost(postId) === undefined) {
    return false;
  }
  setDemo((state: DemoState): void => {
    const index: number = state.saved.indexOf(postId);
    if (index === -1) {
      state.saved.push(postId);
    } else {
      state.saved.splice(index, 1);
    }
  });
  return demo.saved.includes(postId);
}

export function toggleReposted(postId: string): boolean {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null || findPost(postId) === undefined) {
    return false;
  }
  setDemo((state: DemoState): void => {
    const index: number = state.reposted.indexOf(postId);
    if (index === -1) {
      state.reposted.push(postId);
    } else {
      state.reposted.splice(index, 1);
    }
  });
  return demo.reposted.includes(postId);
}

export function isPostLiked(postId: string): boolean {
  return demo.liked.includes(postId);
}

export function isPostSaved(postId: string): boolean {
  return demo.saved.includes(postId);
}

export function isPostReposted(postId: string): boolean {
  return demo.reposted.includes(postId);
}

export function setFollow(
  handle: string,
  intent: "follow" | "unfollow",
): FollowResult {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return { ok: false, error: "You need to be signed in to follow people." };
  }
  const target: DemoUser | undefined = findUser(handle);
  if (target === undefined) {
    return { ok: false, error: "That account could not be found." };
  }
  if (target.id === viewer.id) {
    return { ok: false, error: "You cannot follow yourself." };
  }
  setDemo((state: DemoState): void => {
    const index: number = state.follows.findIndex(
      (entry: DemoFollow): boolean =>
        entry.follower === viewer.username &&
        entry.followee === target.username,
    );
    if (intent === "follow" && index === -1) {
      state.follows.push({
        follower: viewer.username,
        followee: target.username,
      });
    } else if (intent === "unfollow" && index !== -1) {
      state.follows.splice(index, 1);
    }
  });
  return {
    ok: true,
    following: isFollowing(viewer.username, target.username),
  };
}

export function updateProfile(fields: DemoProfileInput): UpdateProfileResult {
  const viewer: DemoUser | null = getCurrentUser();
  if (viewer === null) {
    return { ok: false, error: "You need to be signed in to update your profile." };
  }
  const name: string = fields.displayName.trim();
  if (name.length === 0 || name.length > 64) {
    return { ok: false, error: "Display name is required." };
  }
  const bio: string = fields.bio.trim();
  if (bio.length > 160) {
    return { ok: false, error: "Bio must be at most 160 characters." };
  }
  const rawWebsite: string = fields.website.trim();
  const website: string =
    rawWebsite === ""
      ? ""
      : /^https?:\/\//i.test(rawWebsite)
        ? rawWebsite
        : `https://${rawWebsite}`;
  if (
    website !== "" &&
    !(website.startsWith("https://") || website.startsWith("http://"))
  ) {
    return { ok: false, error: "Website must be an http or https URL." };
  }
  const avatarUrl: string = fields.avatarUrl.trim();
  const coverUrl: string = fields.coverUrl.trim();
  const validImage = (value: string): boolean =>
    value === "" || value.startsWith("/") || /^https?:\/\//i.test(value);
  if (!validImage(avatarUrl)) {
    return {
      ok: false,
      error: "Avatar URL must be an http or https URL or a path starting with /.",
    };
  }
  if (!validImage(coverUrl)) {
    return {
      ok: false,
      error: "Cover URL must be an http or https URL or a path starting with /.",
    };
  }
  setDemo((state: DemoState): void => {
    state.users.forEach((user: DemoUser): void => {
      if (user.id === viewer.id) {
        user.displayName = name;
        user.bio = bio;
        user.website = website;
        user.avatarUrl = avatarUrl;
        user.coverUrl = coverUrl;
      }
    });
  });
  return { ok: true };
}

export function updateNotificationPreferences(
  preferences: NotificationPreferences,
): UpdateNotificationPreferencesResult {
  if (getCurrentUser() === null) {
    return {
      ok: false,
      error: "You need to be signed in to update notification settings.",
    };
  }
  setDemo((state: DemoState): void => {
    state.preferences.likes = preferences.likes;
    state.preferences.replies = preferences.replies;
    state.preferences.follows = preferences.follows;
    state.preferences.reposts = preferences.reposts;
    state.preferences.mentions = preferences.mentions;
  });
  return { ok: true };
}

export function login(identifier: string, password: string): void {
  const normalized: string = identifier.trim();
  if (normalized === "" || password.length === 0) {
    throw new Error("Enter your username or email and your password.");
  }
  const account: DemoUser | undefined = demo.users.find(
    (user: DemoUser): boolean =>
      user.username.toLowerCase() === normalized.toLowerCase() ||
      user.email.toLowerCase() === normalized.toLowerCase(),
  );
  if (account === undefined) {
    throw new Error(
      "That account was not found. Try ariachen or ariachen@dvibd.local.",
    );
  }
  setDemo((state: DemoState): void => {
    state.currentUserId = account.id;
  });
}

export function signup(input: {
  displayName: string;
  username: string;
  email: string;
  password: string;
}): void {
  const handle: string = input.username.trim().replace(/^@/, "");
  const name: string = input.displayName.trim();
  const email: string = input.email.trim();
  if (name === "" || handle === "" || email === "" || input.password === "") {
    throw new Error("Fill in every field to create your account.");
  }
  if (demo.users.some((user: DemoUser): boolean => user.username.toLowerCase() === handle.toLowerCase())) {
    throw new Error("That username is already taken.");
  }
  const user: DemoUser = {
    id: `user-${handle}-${Date.now()}`,
    username: handle,
    displayName: name,
    email: email,
    bio: "",
    website: "",
    avatarUrl: AVATAR,
    coverUrl: COVER,
    joined: "Joined December 2026",
  };
  setDemo((state: DemoState): void => {
    state.users.push(user);
    state.currentUserId = user.id;
  });
}

export function logout(): void {
  setDemo((state: DemoState): void => {
    state.currentUserId = null;
  });
}
