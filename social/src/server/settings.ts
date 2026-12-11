import { formAction, query } from "@solidjs/router";
import { respond } from "@solidjs/web";
import { z } from "zod";
import {
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_WEBSITE_LENGTH,
  type NotificationPreferences,
  type SettingsProfile,
  type UpdateNotificationPreferencesResult,
  type UpdateProfileResult,
} from "../types/social";
import { getSessionUser } from "./auth";
import { prisma } from "./db";
import { fail } from "./fail";
import { readNotificationPreferences } from "./notificationPreferences";
import { isStaleRecordError } from "./prismaErrors";
import type { AuthUser } from "./user";

const JOINED_FORMAT: Intl.DateTimeFormat = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
});

const WEB_PROTOCOLS: string[] = ["http:", "https:"];

function isWebUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return WEB_PROTOCOLS.includes(parsed.protocol);
}

function isImageSource(value: string): boolean {
  if (value.startsWith("/")) {
    return !value.startsWith("//");
  }
  return isWebUrl(value);
}

function normalizeWebsite(value: string): string {
  if (value === "") {
    return "";
  }
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  return `https://${value}`;
}

function hasNonWebScheme(value: string): boolean {
  const match: RegExpExecArray | null = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (match === null) {
    return false;
  }
  const rest: string = value.slice(match[0].length);
  if (/^\d+(\/|$|\?|#)/.test(rest)) {
    return false;
  }
  const scheme: string = match[0].slice(0, -1).toLowerCase();
  return scheme !== "http" && scheme !== "https";
}

function isWebsiteUrl(value: string): boolean {
  if (value === "") {
    return true;
  }
  if (value.startsWith("/") || hasNonWebScheme(value)) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(normalizeWebsite(value));
  } catch {
    return false;
  }
  return (
    WEB_PROTOCOLS.includes(parsed.protocol) &&
    parsed.hostname !== "" &&
    parsed.username === "" &&
    parsed.password === ""
  );
}

function emptyToNull(value: string): string | null {
  return value === "" ? null : value;
}

function formText(form: FormData, name: string): string {
  const value: FormDataEntryValue | null = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * A checkbox in a `FormData` body: "on" when checked, absent when not. Any
 * other value is rejected by the schema rather than silently read as false.
 */
function checkboxInput(form: FormData, name: string): string | undefined {
  const value: FormDataEntryValue | null = form.get(name);
  if (value === null) {
    return undefined;
  }
  return typeof value === "string" ? value : "";
}

interface UpdateProfileInput {
  displayName: string;
  bio: string;
  website: string;
  avatarUrl: string;
  coverUrl: string;
}

const updateProfileInputSchema: z.ZodType<UpdateProfileInput> = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1, "Display name is required.")
      .max(
        MAX_DISPLAY_NAME_LENGTH,
        `Display name must be at most ${MAX_DISPLAY_NAME_LENGTH} characters.`,
      ),
    bio: z
      .string()
      .trim()
      .max(MAX_BIO_LENGTH, `Bio must be at most ${MAX_BIO_LENGTH} characters.`),
    website: z
      .string()
      .trim()
      .max(
        MAX_WEBSITE_LENGTH,
        `Website must be at most ${MAX_WEBSITE_LENGTH} characters.`,
      )
      .refine((value: string): boolean => isWebsiteUrl(value), {
        error: "Website must be an http or https URL.",
      }),
    avatarUrl: z
      .string()
      .trim()
      .max(
        MAX_IMAGE_URL_LENGTH,
        `Avatar URL must be at most ${MAX_IMAGE_URL_LENGTH} characters.`,
      )
      .refine(
        (value: string): boolean => value === "" || isImageSource(value),
        {
          error:
            "Avatar URL must be an http or https URL or a path starting with /.",
        },
      ),
    coverUrl: z
      .string()
      .trim()
      .max(
        MAX_IMAGE_URL_LENGTH,
        `Cover URL must be at most ${MAX_IMAGE_URL_LENGTH} characters.`,
      )
      .refine(
        (value: string): boolean => value === "" || isImageSource(value),
        {
          error:
            "Cover URL must be an http or https URL or a path starting with /.",
        },
      ),
  });

const notificationToggleSchema = z
  .union([z.literal("on"), z.undefined()])
  .transform((value: "on" | undefined): boolean => value === "on");

const notificationPreferencesSchema: z.ZodType<NotificationPreferences> =
  z.object({
    likes: notificationToggleSchema,
    replies: notificationToggleSchema,
    follows: notificationToggleSchema,
    reposts: notificationToggleSchema,
    mentions: notificationToggleSchema,
  });

export const getSettingsPage = query(
  async (): Promise<SettingsProfile | null> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return null;
    }
    return {
      name: user.displayName ?? "",
      handle: user.username,
      email: user.email,
      bio: user.bio ?? "",
      website: user.website ?? "",
      avatarUrl: user.avatarUrl ?? "",
      coverUrl: user.coverUrl ?? "",
      joined: `Joined ${JOINED_FORMAT.format(user.createdAt)}`,
    };
  },
  "socialSettingsPage",
);

export const updateProfile = formAction(
  async (form: FormData): Promise<UpdateProfileResult> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return fail("You need to be signed in to update your profile.");
    }
    const parsed = updateProfileInputSchema.safeParse({
      displayName: formText(form, "displayName"),
      bio: formText(form, "bio"),
      website: formText(form, "website"),
      avatarUrl: formText(form, "avatarUrl"),
      coverUrl: formText(form, "coverUrl"),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail(issue?.message ?? "Those profile details are not valid.");
    }
    const fields: UpdateProfileInput = parsed.data;
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          displayName: fields.displayName,
          bio: emptyToNull(fields.bio),
          website: emptyToNull(normalizeWebsite(fields.website)),
          avatarUrl: emptyToNull(fields.avatarUrl),
          coverUrl: emptyToNull(fields.coverUrl),
        },
      });
    } catch (error: unknown) {
      if (isStaleRecordError(error)) {
        return fail("You need to be signed in to update your profile.");
      }
      throw error;
    }
    return respond<UpdateProfileResult>(
      { ok: true },
      {
        revalidate: [
          "socialSettingsPage",
          "socialProfilePage",
          "socialFeed",
          "socialBookmarks",
          "socialPostThread",
          "socialNotifications",
          "socialSuggestedProfiles",
        ],
      },
    );
  },
  "socialUpdateProfile",
);

export const getNotificationPreferences = query(
  async (): Promise<NotificationPreferences | null> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return null;
    }
    return await readNotificationPreferences(user.id);
  },
  "socialNotificationPreferences",
);

export const updateNotificationPreferences = formAction(
  async (form: FormData): Promise<UpdateNotificationPreferencesResult> => {
    "use server";
    const user: AuthUser | null = await getSessionUser();
    if (user === null) {
      return fail("You need to be signed in to update notification settings.");
    }
    const parsed = notificationPreferencesSchema.safeParse({
      likes: checkboxInput(form, "likes"),
      replies: checkboxInput(form, "replies"),
      follows: checkboxInput(form, "follows"),
      reposts: checkboxInput(form, "reposts"),
      mentions: checkboxInput(form, "mentions"),
    });
    if (!parsed.success) {
      return fail("Those notification settings are not valid.");
    }
    const preferences: NotificationPreferences = parsed.data;
    try {
      await prisma.notificationPreference.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          likes: preferences.likes,
          replies: preferences.replies,
          follows: preferences.follows,
          reposts: preferences.reposts,
          mentions: preferences.mentions,
        },
        update: {
          likes: preferences.likes,
          replies: preferences.replies,
          follows: preferences.follows,
          reposts: preferences.reposts,
          mentions: preferences.mentions,
        },
      });
    } catch (error: unknown) {
      if (isStaleRecordError(error)) {
        return fail(
          "You need to be signed in to update notification settings.",
        );
      }
      throw error;
    }
    return respond<UpdateNotificationPreferencesResult>(
      { ok: true },
      {
        revalidate: ["socialNotificationPreferences", "socialNotifications"],
      },
    );
  },
  "socialUpdateNotificationPreferences",
);
