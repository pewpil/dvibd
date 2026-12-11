export type NotificationKind =
  | "LIKED_POST"
  | "LIKED_COMMENT"
  | "REPLIED"
  | "FOLLOWED"
  | "REPOSTED"
  | "MENTIONED"
  | "MENTIONED_COMMUNITY";

export type FeedMode = "discover" | "following";

export const MAX_STAT_LENGTH: number = 256;

export const MAX_DISPLAY_NAME_LENGTH: number = 64;

export const MAX_BIO_LENGTH: number = 160;

export const MAX_WEBSITE_LENGTH: number = 200;

export const MAX_IMAGE_URL_LENGTH: number = 500;

export type CreatePostResult = { ok: true } | { ok: false; error: string };

export type PostEditResult = { ok: true } | { ok: false; error: string };

export type UpdateProfileResult = { ok: true } | { ok: false; error: string };

export type FollowResult =
  | { ok: true; following: boolean }
  | { ok: false; error: string };

export type RecordViewResult =
  | { ok: true; views: number }
  | { ok: false };

export type LikeResult =
  | { ok: true; liked: boolean; likes: number }
  | { ok: false; error: string };

export type BookmarkResult =
  | { ok: true; saved: boolean; saves: number }
  | { ok: false; error: string };

export type RepostResult =
  | { ok: true; reposted: boolean; reposts: number }
  | { ok: false; error: string };

export interface NotificationPreferences {
  likes: boolean;
  replies: boolean;
  follows: boolean;
  reposts: boolean;
  mentions: boolean;
}

export type UpdateNotificationPreferencesResult =
  | { ok: true }
  | { ok: false; error: string };

export interface PostCard {
  id: string;
  name: string;
  handle: string;
  time: string;
  avatar?: string;
  text: string;
  type: "stat" | "article";
  media?: { count: number };
  reply: number;
  repost: number;
  like: number;
  liked: boolean;
  save: number;
  views: number;
  edited: boolean;
  saved?: boolean;
  reposted?: boolean;
}

export interface PostThreadPage {
  post: PostCard;
  replies: PostCard[];
}

export interface TrendTopic {
  rank: number;
  tag: string;
  posts: string;
}

export interface SuggestedProfile {
  name: string;
  handle: string;
  isFollowing?: boolean;
}

export interface CommunitySummary {
  name: string;
  members: string;
}

export interface HappeningSummary {
  id: string;
  title: string;
  meta: string[];
}

export interface NotificationCard {
  id: string;
  actor: string;
  handle: string;
  avatar?: string;
  action: string;
  time: string;
  kind: NotificationKind;
  isFallback: boolean;
}

export interface ProfileView {
  name: string;
  handle: string;
  avatar: string;
  cover: string;
  bio: string;
  website: string;
  following: number;
  followers: number;
  isFollowing: boolean;
}

export interface ProfilePage {
  profile: ProfileView;
  posts: PostCard[];
  replies: PostCard[];
  media: PostCard[];
  likes: PostCard[];
}

export interface SettingsProfile {
  name: string;
  handle: string;
  email: string;
  bio: string;
  website: string;
  avatarUrl: string;
  coverUrl: string;
  joined: string;
}
