import "server-only";
import type {
  NotificationKind,
  PostKind,
  Prisma,
} from "./generated/client.mts";
import { prisma } from "./db";
import { daysAgo, hoursAgo, minutesAgo } from "./format";

interface DemoPostSeed {
  kind: PostKind;
  text: string;
  createdAt: Date;
  media: number;
  reply: number;
  repost: number;
  like: number;
  save: number;
  parentId: string | null;
}

interface DemoNotificationSeed {
  handle: string;
  kind: NotificationKind;
  createdAt: Date;
  community: boolean;
}

const PARENT_AUTHOR_HANDLE: string = "ariachen";
const PARENT_TEXT: string = "Just shipped the new feed layout";

/**
 * Seed a new account with its fallback posts, notifications, and bookmarks.
 *
 * The whole seed runs in one interactive transaction, so a failed run leaves
 * no rows behind and a retry starts clean. The `existing > 0` guard is
 * therefore about a completed run only; it is not a partial-run marker.
 *
 * The fallback people and community are owned by the database seed script,
 * not created here. The ariachen parent post the reply points at is created
 * when it is missing. If the ariachen author itself is missing, the skip is
 * logged and the reply seed is omitted rather than promoted to a root post.
 */
export async function generateDemoContent(userId: string): Promise<void> {
  await prisma.$transaction(
    async (tx: Prisma.TransactionClient): Promise<void> => {
      const existing: number = await tx.post.count({
        where: { authorId: userId, isFallback: true },
      });
      if (existing > 0) {
        return;
      }
      const fixtures: { id: string; username: string }[] =
        await tx.user.findMany({
          where: { isFallback: true },
          select: { id: true, username: true },
        });
      if (fixtures.length === 0) {
        return;
      }
      const userByHandle: Map<string, string> = new Map<string, string>(
        fixtures.map((fixture) => [fixture.username, fixture.id]),
      );
      const community: { id: string } | null = await tx.community.findFirst({
        where: { name: "SolidJS" },
        select: { id: true },
      });

      const parentAuthor: { id: string } | null = await tx.user.findFirst({
        where: { username: PARENT_AUTHOR_HANDLE, isFallback: true },
        select: { id: true },
      });
      let parentId: string | null = null;
      if (parentAuthor === null) {
        console.warn(
          "Social demo content: the ariachen fallback author is missing; the reply seed was skipped.",
        );
      } else {
        const existingParent: { id: string } | null = await tx.post.findFirst({
          where: {
            authorId: parentAuthor.id,
            isFallback: true,
            text: { startsWith: PARENT_TEXT },
          },
          select: { id: true },
        });
        if (existingParent !== null) {
          parentId = existingParent.id;
        } else {
          const parent: { id: string } = await tx.post.create({
            data: {
              authorId: parentAuthor.id,
              kind: "STAT",
              text: PARENT_TEXT,
              isFallback: true,
            },
            select: { id: true },
          });
          parentId = parent.id;
        }
      }

      const now: Date = new Date();
      const postSeeds: DemoPostSeed[] = [
        {
          kind: "STAT",
          text: "Slow social means every post gets room to breathe. No feeds that punish you for stepping away.",
          createdAt: hoursAgo(1, now),
          media: 3,
          reply: 4,
          repost: 12,
          like: 89,
          save: 6,
          parentId: null,
        },
        {
          kind: "STAT",
          text: "The profile page is coming together. Cover, card, and tabs that stick right under the header.",
          createdAt: hoursAgo(3, now),
          media: 0,
          reply: 2,
          repost: 1,
          like: 21,
          save: 0,
          parentId: null,
        },
        {
          kind: "ARTICLE",
          text: "We settled on the design tokens this week: Lexend for headings, Rethink Sans for body, one primary.",
          createdAt: hoursAgo(6, now),
          media: 0,
          reply: 1,
          repost: 3,
          like: 17,
          save: 2,
          parentId: null,
        },
      ];
      if (parentId !== null) {
        postSeeds.push({
          kind: "STAT",
          text: "Completely agree. The calmer pace makes each post count more.",
          createdAt: hoursAgo(9, now),
          media: 0,
          reply: 0,
          repost: 0,
          like: 5,
          save: 0,
          parentId: parentId,
        });
      }

      for (const seed of postSeeds) {
        const post: { id: string } = await tx.post.create({
          data: {
            authorId: userId,
            kind: seed.kind,
            text: seed.text,
            parentId: seed.parentId,
            replyCount: seed.reply,
            repostCount: seed.repost,
            likeCount: seed.like,
            saveCount: seed.save,
            isFallback: true,
            createdAt: seed.createdAt,
          },
          select: { id: true },
        });
        if (seed.media > 0) {
          await tx.postMedia.createMany({
            data: Array.from({ length: seed.media }, (_, index) => ({
              postId: post.id,
              index: index,
            })),
          });
        }
      }

      const notificationSeeds: DemoNotificationSeed[] = [
        {
          handle: "marcuslee",
          kind: "LIKED_POST",
          createdAt: minutesAgo(12, now),
          community: false,
        },
        {
          handle: "sofia.reyes",
          kind: "REPLIED",
          createdAt: minutesAgo(40, now),
          community: false,
        },
        {
          handle: "ariachen",
          kind: "FOLLOWED",
          createdAt: hoursAgo(2, now),
          community: false,
        },
        {
          handle: "dvibd",
          kind: "MENTIONED_COMMUNITY",
          createdAt: hoursAgo(5, now),
          community: true,
        },
        {
          handle: "liampark",
          kind: "LIKED_POST",
          createdAt: hoursAgo(6, now),
          community: false,
        },
        {
          handle: "noahb",
          kind: "REPOSTED",
          createdAt: hoursAgo(7, now),
          community: false,
        },
        {
          handle: "mia.ortiz",
          kind: "FOLLOWED",
          createdAt: hoursAgo(9, now),
          community: false,
        },
        {
          handle: "ethancole",
          kind: "REPLIED",
          createdAt: hoursAgo(11, now),
          community: false,
        },
        {
          handle: "zoe.n",
          kind: "LIKED_COMMENT",
          createdAt: hoursAgo(13, now),
          community: false,
        },
        {
          handle: "owenfrost",
          kind: "MENTIONED",
          createdAt: hoursAgo(15, now),
          community: false,
        },
        {
          handle: "isla.r",
          kind: "FOLLOWED",
          createdAt: hoursAgo(18, now),
          community: false,
        },
        {
          handle: "calebs",
          kind: "LIKED_POST",
          createdAt: hoursAgo(20, now),
          community: false,
        },
        {
          handle: "ava.l",
          kind: "REPOSTED",
          createdAt: hoursAgo(22, now),
          community: false,
        },
        {
          handle: "theom",
          kind: "REPLIED",
          createdAt: daysAgo(1, now),
          community: false,
        },
        {
          handle: "norah",
          kind: "FOLLOWED",
          createdAt: daysAgo(1, now),
          community: false,
        },
        {
          handle: "jonahr",
          kind: "LIKED_POST",
          createdAt: daysAgo(1, now),
          community: false,
        },
        {
          handle: "priya.a",
          kind: "MENTIONED_COMMUNITY",
          createdAt: daysAgo(2, now),
          community: true,
        },
        {
          handle: "felixb",
          kind: "REPOSTED",
          createdAt: daysAgo(2, now),
          community: false,
        },
      ];

      const notifications: Prisma.NotificationCreateManyInput[] =
        notificationSeeds.flatMap((seed) => {
          const actorId: string | undefined = userByHandle.get(seed.handle);
          if (actorId === undefined) {
            return [];
          }
          return [
            {
              recipientId: userId,
              actorId: actorId,
              kind: seed.kind,
              communityId: seed.community ? (community?.id ?? null) : null,
              isFallback: true,
              createdAt: seed.createdAt,
            },
          ];
        });
      if (notifications.length > 0) {
        await tx.notification.createMany({ data: notifications });
      }

      const savedCandidates: { id: string }[] = await tx.post.findMany({
        where: {
          isFallback: true,
          author: { username: { in: ["ariachen", "marcuslee"] } },
        },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      const bookmarks: Prisma.BookmarkCreateManyInput[] = savedCandidates
        .slice(0, 2)
        .map((post, index) => ({
          userId: userId,
          postId: post.id,
          isFallback: true,
          createdAt: index === 0 ? minutesAgo(30, now) : daysAgo(2, now),
        }));
      if (bookmarks.length > 0) {
        await tx.bookmark.createMany({ data: bookmarks });
      }
    },
  );
}
