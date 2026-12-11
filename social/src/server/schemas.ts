import { z } from "zod";
import { MAX_STAT_LENGTH } from "../types/social";

export const MAX_POST_ID_LENGTH: number = 64;
export const MAX_HANDLE_LENGTH: number = 64;

/** A trimmed, non-empty post id no longer than the schema's cuid length. */
export const postIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_POST_ID_LENGTH);

/** Trimmed post text, the same 1..256 bound every stat follows. */
export const statTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_STAT_LENGTH);

/**
 * A profile handle: trimmed, an optional leading `@` removed, then 1..64
 * characters. The transform runs before the bound so `@` never counts.
 */
export const handleSchema = z
  .string()
  .trim()
  .transform((value: string): string => value.replace(/^@/, ""))
  .pipe(z.string().min(1).max(MAX_HANDLE_LENGTH));

/** The thread URL type segment: trimmed, case-insensitively `status`. */
export const statusTypeSchema = z
  .string()
  .trim()
  .transform((value: string): string => value.toLowerCase())
  .pipe(z.literal("status"));

export const feedModeSchema = z.enum(["discover", "following"]);

export const likeIntentSchema = z.enum(["like", "unlike"]);

export const saveIntentSchema = z.enum(["save", "unsave"]);

export const repostIntentSchema = z.enum(["repost", "unrepost"]);

export const followIntentSchema = z.enum(["follow", "unfollow"]);
