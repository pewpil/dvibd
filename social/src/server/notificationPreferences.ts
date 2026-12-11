import "server-only";
import type { NotificationPreference } from "./generated/client.mts";
import type { NotificationPreferences } from "../types/social";
import { prisma } from "./db";

const DEFAULTS: NotificationPreferences = {
  likes: true,
  replies: true,
  follows: true,
  reposts: true,
  mentions: true,
};

/**
 * The viewer's notification preferences. A user without a row gets the
 * defaults, all enabled.
 */
export async function readNotificationPreferences(
  userId: string,
): Promise<NotificationPreferences> {
  const row: NotificationPreference | null =
    await prisma.notificationPreference.findUnique({ where: { userId } });
  if (row === null) {
    return { ...DEFAULTS };
  }
  return {
    likes: row.likes,
    replies: row.replies,
    follows: row.follows,
    reposts: row.reposts,
    mentions: row.mentions,
  };
}
