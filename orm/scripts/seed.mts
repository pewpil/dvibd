import { randomBytes, scrypt } from "node:crypto";
import { resolveDatabaseUrl } from "../config.ts";
// The shared schema generates each app's client; reuse the social app's
// generated client and adapter so `orm` does not need its own copy.
import { PrismaPg } from "../../social/node_modules/@prisma/adapter-pg/dist/index.mjs";
import { PrismaClient } from "../../social/src/server/generated/client.mts";
import type {
  AttachmentKind,
  ConversationRole,
  PostKind,
} from "../../social/src/server/generated/client.mts";

/**
 * Reproducible fallback fixtures shared by the social and message apps.
 *
 * The script is idempotent: users, communities, tags, channels, and the
 * per-conversation content are keyed by their unique fields, and reruns leave
 * existing rows and counts unchanged. It never deletes user data.
 *
 * Run against the local development database:
 *
 *     cd orm && npm run seed
 *
 * The social app's generated client must exist first (`npm run generate`).
 *
 * Run against a disposable database without touching the dev data:
 *
 *     cd orm && node scripts/seed.mts --url=postgresql://.../dvibd_seed_test
 */

interface FixturePerson {
  username: string;
  name: string;
  headline: string;
}

interface SeedPost {
  author: string;
  text: string;
  kind: PostKind;
  ageHours: number;
  media: number;
  reply: number;
  repost: number;
  like: number;
  save: number;
}

interface SeedCommunity {
  name: string;
  description: string;
  avatarUrl: string;
  members: string[];
}

interface SeedHappening {
  title: string;
  tag: string;
  ageHours: number;
}

interface SeedAttachment {
  kind: AttachmentKind;
  url: string;
  name: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  extension: string | null;
  domain: string | null;
}

interface SeedMessage {
  author: string;
  text: string;
  ageHours: number;
  attachment?: SeedAttachment;
}

interface SeedChannel {
  community: string;
  slug: string;
  title: string;
  description: string;
  participants: string[];
  messages: SeedMessage[];
}

const MINUTE_MS: number = 60_000;
const HOUR_MS: number = 60 * MINUTE_MS;

const FIXTURE_PEOPLE: FixturePerson[] = [
  { username: "ariachen", name: "Aria Chen", headline: "Product Designer" },
  { username: "marcuslee", name: "Marcus Lee", headline: "Lead Architect" },
  {
    username: "sofia.reyes",
    name: "Sofia Reyes",
    headline: "Design Systems Lead",
  },
  { username: "dvibd", name: "dvibd", headline: "Open Source Maintainer" },
  { username: "liampark", name: "Liam Park", headline: "Frontend Engineer" },
  { username: "noahb", name: "Noah Bennett", headline: "Backend Engineer" },
  { username: "mia.ortiz", name: "Mia Ortiz", headline: "Product Manager" },
  { username: "ethancole", name: "Ethan Cole", headline: "Platform Engineer" },
  {
    username: "zoe.n",
    name: "Zoe Nakamura",
    headline: "Accessibility Engineer",
  },
  { username: "owenfrost", name: "Owen Frost", headline: "Developer Advocate" },
  { username: "isla.r", name: "Isla Romano", headline: "Design Engineer" },
  { username: "calebs", name: "Caleb Singh", headline: "Build Engineer" },
  { username: "ava.l", name: "Ava Lindqvist", headline: "UX Researcher" },
  { username: "theom", name: "Theo Marchetti", headline: "API Designer" },
  { username: "norah", name: "Nora Haddad", headline: "Design Lead" },
  { username: "jonahr", name: "Jonah Reyes", headline: "Data Engineer" },
  {
    username: "priya.a",
    name: "Priya Anand",
    headline: "Site Reliability Engineer",
  },
  { username: "felixb", name: "Felix Bauer", headline: "QA Lead" },
];

const SEED_POSTS: SeedPost[] = [
  {
    author: "ariachen",
    text: "Just shipped the new feed layout and it feels so much calmer. Slow social done right. #dvibd",
    kind: "STAT",
    ageHours: 2,
    media: 1,
    reply: 12,
    repost: 5,
    like: 48,
    save: 3,
  },
  {
    author: "marcuslee",
    text: "SolidStart v2 with fine-grained reactivity is genuinely a joy to build with. #SolidStart #WebDev #OpenSource",
    kind: "ARTICLE",
    ageHours: 5,
    media: 7,
    reply: 8,
    repost: 22,
    like: 130,
    save: 15,
  },
  {
    author: "sofia.reyes",
    text: "Spent the morning drawing icons. Lexend for headings, Rethink Sans for body, such a clean pairing. #dvibd",
    kind: "STAT",
    ageHours: 8,
    media: 0,
    reply: 3,
    repost: 1,
    like: 27,
    save: 9,
  },
];

const SEED_COMMUNITIES: SeedCommunity[] = [
  {
    name: "SolidJS",
    description: "Signals, routing, and SolidStart builds.",
    avatarUrl: "/community-core.svg",
    members: [
      "ariachen",
      "marcuslee",
      "sofia.reyes",
      "dvibd",
      "ethancole",
      "zoe.n",
      "owenfrost",
      "priya.a",
    ],
  },
  {
    name: "Design Tokens",
    description: "Type, color, and spacing systems that scale.",
    avatarUrl: "/community-design.svg",
    members: ["sofia.reyes", "isla.r", "calebs", "ava.l", "norah", "felixb"],
  },
  {
    name: "Indie Hacking",
    description: "Small teams shipping calm, useful software.",
    avatarUrl: "/community-engineering.svg",
    members: ["marcuslee", "noahb", "mia.ortiz", "jonahr"],
  },
];

const SEED_HAPPENINGS: SeedHappening[] = [
  { title: "dvibd launches its public API", tag: "dvibd", ageHours: 1 },
  {
    title: "SolidStart v2 conference talks published",
    tag: "SolidStart",
    ageHours: 5,
  },
  {
    title: "Community fundraiser for open-source fonts",
    tag: "Design",
    ageHours: 24,
  },
];

const SEED_FOLLOWS: ReadonlyArray<readonly [string, string]> = [
  ["marcuslee", "ariachen"],
  ["sofia.reyes", "ariachen"],
  ["dvibd", "ariachen"],
  ["liampark", "ariachen"],
  ["mia.ortiz", "ariachen"],
  ["noahb", "ariachen"],
  ["ariachen", "marcuslee"],
  ["sofia.reyes", "marcuslee"],
  ["ethancole", "marcuslee"],
  ["zoe.n", "marcuslee"],
  ["owenfrost", "marcuslee"],
  ["ariachen", "sofia.reyes"],
  ["marcuslee", "sofia.reyes"],
  ["isla.r", "sofia.reyes"],
  ["calebs", "sofia.reyes"],
  ["theom", "norah"],
  ["norah", "theom"],
  ["jonahr", "norah"],
  ["felixb", "priya.a"],
  ["ava.l", "zoe.n"],
];

function hoursAgo(hours: number, now: Date): Date {
  return new Date(now.getTime() - hours * HOUR_MS);
}

function minutesAgo(minutes: number, now: Date): Date {
  return new Date(now.getTime() - minutes * MINUTE_MS);
}

function parseHashtags(text: string): string[] {
  const names: Set<string> = new Set<string>();
  for (const match of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    const name: string | undefined = match[1];
    if (name !== undefined) {
      names.add(name);
    }
  }
  return [...names];
}

function requireId(map: Map<string, string>, key: string, kind: string): string {
  const id: string | undefined = map.get(key);
  if (id === undefined) {
    throw new Error(`Missing seed ${kind} "${key}".`);
  }
  return id;
}

function readUrlArgument(): string | undefined {
  const args: string[] = process.argv.slice(2);
  for (let index = 0; index < args.length; index += 1) {
    const arg: string = args[index] ?? "";
    if (arg.startsWith("--url=")) {
      return arg.slice("--url=".length);
    }
    if (arg === "--url") {
      return args[index + 1];
    }
  }
  return undefined;
}

function createScryptHash(): Promise<string> {
  const password: string = randomBytes(32).toString("hex");
  const salt: Buffer = randomBytes(16);
  const cost: number = 16384;
  const blockSize: number = 8;
  const parallelism: number = 1;
  const keyLength: number = 64;
  return new Promise<string>((resolve, reject) => {
    scrypt(
      password,
      salt,
      keyLength,
      {
        N: cost,
        r: blockSize,
        p: parallelism,
        maxmem: 64 * 1024 * 1024,
      },
      (error: Error | null, derivedKey: Buffer) => {
        if (error !== null) {
          reject(error);
          return;
        }
        resolve(
          `scrypt$${cost}$${blockSize}$${parallelism}$${salt.toString("base64")}$${derivedKey.toString("base64")}`,
        );
      },
    );
  });
}

const ATTACHMENT_LAYOUT_IMAGE: SeedAttachment = {
  kind: "IMAGE",
  url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80",
  name: "message-layout-spec-v2.png",
  mimeType: "image/png",
  sizeBytes: 1_468_006,
  extension: "PNG",
  domain: null,
};

const ATTACHMENT_INFO_IMAGE: SeedAttachment = {
  kind: "IMAGE",
  url: "https://images.unsplash.com/photo-1558655146-d09347e92766?w=600&auto=format&fit=crop&q=80",
  name: "conversation-info-spec-v1.png",
  mimeType: "image/png",
  sizeBytes: 1_003_520,
  extension: "PNG",
  domain: null,
};

const ATTACHMENT_ARCHITECTURE_PDF: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/message-architecture.pdf",
  name: "message-architecture.pdf",
  mimeType: "application/pdf",
  sizeBytes: 3_355_443,
  extension: "PDF",
  domain: null,
};

const ATTACHMENT_SCROLL_NOTES: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/message-stream-scroll-notes.md",
  name: "message-stream-scroll-notes.md",
  mimeType: "text/markdown",
  sizeBytes: 6_144,
  extension: "MD",
  domain: null,
};

const ATTACHMENT_PRESENCE_SKETCH: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/presence-dot-spec.sketch",
  name: "presence-dot-spec.sketch",
  mimeType: "application/x-sketch",
  sizeBytes: 2_516_582,
  extension: "SKETCH",
  domain: null,
};

const ATTACHMENT_BADGE_MOTION: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/unread-badge-motion.mp4",
  name: "unread-badge-motion.mp4",
  mimeType: "video/mp4",
  sizeBytes: 9_122_611,
  extension: "MP4",
  domain: null,
};

const ATTACHMENT_USABILITY_XLSX: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/usability-findings.xlsx",
  name: "usability-findings.xlsx",
  mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  sizeBytes: 215_040,
  extension: "XLSX",
  domain: null,
};

const ATTACHMENT_TOKEN_PALETTE: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/design-tokens-palette.json",
  name: "design-tokens-palette.json",
  mimeType: "application/json",
  sizeBytes: 43_008,
  extension: "JSON",
  domain: null,
};

const ATTACHMENT_AVATARS_SVG: SeedAttachment = {
  kind: "FILE",
  url: "https://files.dvibd.dev/fixtures/avatars-pack.svg",
  name: "avatars-pack.svg",
  mimeType: "image/svg+xml",
  sizeBytes: 348_160,
  extension: "SVG",
  domain: null,
};

const ATTACHMENT_TURBOPACK_LINK: SeedAttachment = {
  kind: "LINK",
  url: "https://nextjs.org/docs/architecture/turbopack",
  name: "Turbopack Migration Guide",
  mimeType: null,
  sizeBytes: null,
  extension: null,
  domain: "nextjs.org",
};

const ATTACHMENT_WCAG_LINK: SeedAttachment = {
  kind: "LINK",
  url: "https://www.w3.org/WAI/WCAG22/quickref/",
  name: "WCAG 2.2 Quick Reference",
  mimeType: null,
  sizeBytes: null,
  extension: null,
  domain: "w3.org",
};

const ATTACHMENT_PRISMA_LINK: SeedAttachment = {
  kind: "LINK",
  url: "https://github.com/pewpil/dvibd/blob/main/orm/prisma/schema.prisma",
  name: "Prisma schema: orm/prisma/schema.prisma",
  mimeType: null,
  sizeBytes: null,
  extension: null,
  domain: "github.com",
};

const ATTACHMENT_REPO_LINK: SeedAttachment = {
  kind: "LINK",
  url: "https://github.com/pewpil/dvibd",
  name: "GitHub: dvibd repository",
  mimeType: null,
  sizeBytes: null,
  extension: null,
  domain: "github.com",
};

const SEED_CHANNELS: SeedChannel[] = [
  {
    community: "SolidJS",
    slug: "general",
    title: "general",
    description: "General chat for the SolidJS community.",
    participants: ["ariachen", "marcuslee", "dvibd", "ethancole", "zoe.n"],
    messages: [
      {
        author: "ariachen",
        text: "Morning all. The new signals docs went up last night, worth a read before the call.",
        ageHours: 3,
      },
      {
        author: "marcuslee",
        text: "Read them at breakfast. The memo section finally explains why comparisons are tracked.",
        ageHours: 2.6,
      },
      {
        author: "dvibd",
        text: "Bookmarked the page so it shows up in the resources list.",
        ageHours: 2.2,
      },
      {
        author: "ethancole",
        text: "Anyone else running SolidStart on Node 24 in CI? Our build times dropped by half.",
        ageHours: 1.1,
      },
      {
        author: "ariachen",
        text: "Same here, only the cold install is slow now.",
        ageHours: 0.6,
      },
    ],
  },
  {
    community: "SolidJS",
    slug: "solidstart",
    title: "solidstart",
    description: "Routing, data loading, and server functions in SolidStart.",
    participants: ["marcuslee", "priya.a", "owenfrost", "ethancole"],
    messages: [
      {
        author: "marcuslee",
        text: "Draft of the routing and loading story is attached, comments welcome.",
        ageHours: 26,
        attachment: ATTACHMENT_ARCHITECTURE_PDF,
      },
      {
        author: "priya.a",
        text: "Read it. Server functions living next to the route keep the client bundle small.",
        ageHours: 24,
      },
      {
        author: "owenfrost",
        text: "I can turn that into a short docs page this week.",
        ageHours: 9,
      },
      {
        author: "ethancole",
        text: "Ping me when it lands, the starter template should link it.",
        ageHours: 3.5,
      },
    ],
  },
  {
    community: "SolidJS",
    slug: "frontend-infra",
    title: "frontend-infra",
    description: "Build tooling, bundlers, and CI for the frontend apps.",
    participants: [
      "ethancole",
      "priya.a",
      "zoe.n",
      "marcuslee",
      "dvibd",
      "owenfrost",
    ],
    messages: [
      {
        author: "ethancole",
        text: "Bumped the shared tooling to the current Node LTS across all three apps.",
        ageHours: 118,
      },
      {
        author: "priya.a",
        text: "Useful reference for the build tooling question we had last week.",
        ageHours: 110,
        attachment: ATTACHMENT_TURBOPACK_LINK,
      },
      {
        author: "ethancole",
        text: "No pipeline change needed, the build image already pins the same version.",
        ageHours: 104,
      },
      {
        author: "zoe.n",
        text: "The docs site still lists the old version in the setup guide.",
        ageHours: 48,
      },
      {
        author: "dvibd",
        text: "Fixed the guide, thanks for catching that.",
        ageHours: 34,
      },
    ],
  },
  {
    community: "SolidJS",
    slug: "dev-standup",
    title: "dev-standup",
    description: "Async daily notes from the maintainers.",
    participants: ["dvibd", "priya.a", "zoe.n"],
    messages: [
      {
        author: "priya.a",
        text: "Standup: reviewed the migration plan, nothing blocked.",
        ageHours: 20,
      },
      {
        author: "dvibd",
        text: "Notes from the scroll audit are attached, the sticky headers behave on every viewport.",
        ageHours: 18,
        attachment: ATTACHMENT_SCROLL_NOTES,
      },
      {
        author: "zoe.n",
        text: "Standup: keyboard pass on the composer, two focus fixes queued.",
        ageHours: 16,
      },
    ],
  },
  {
    community: "Design Tokens",
    slug: "design-critique",
    title: "design-critique",
    description: "Weekly reviews of in-progress design work.",
    participants: ["sofia.reyes", "isla.r", "norah", "felixb"],
    messages: [
      {
        author: "sofia.reyes",
        text: "Proposal for the panel radius scale is ready for critique.",
        ageHours: 7,
      },
      {
        author: "isla.r",
        text: "Ran the token rename across the message app, no visual drift.",
        ageHours: 6.5,
      },
      {
        author: "norah",
        text: "The preview below shows how the conversation panel reads at 1440.",
        ageHours: 6,
        attachment: ATTACHMENT_LAYOUT_IMAGE,
      },
      {
        author: "felixb",
        text: "Sketch file for the presence dot spec is attached.",
        ageHours: 5,
        attachment: ATTACHMENT_PRESENCE_SKETCH,
      },
      {
        author: "sofia.reyes",
        text: "Motion sample for the unread badge is attached, it settles in 200ms.",
        ageHours: 4,
        attachment: ATTACHMENT_BADGE_MOTION,
      },
    ],
  },
  {
    community: "Design Tokens",
    slug: "accessibility",
    title: "accessibility",
    description: "Audits, WCAG notes, and focus state reviews.",
    participants: ["sofia.reyes", "ava.l", "felixb", "norah"],
    messages: [
      {
        author: "ava.l",
        text: "Findings from the usability round are attached, heading order is the main issue.",
        ageHours: 50,
        attachment: ATTACHMENT_USABILITY_XLSX,
      },
      {
        author: "norah",
        text: "Quick reference for the contrast rules is here if anyone needs it.",
        ageHours: 46,
        attachment: ATTACHMENT_WCAG_LINK,
      },
      {
        author: "felixb",
        text: "Contrast on secondary badges is now above 4.5:1 in both themes.",
        ageHours: 30,
      },
      {
        author: "sofia.reyes",
        text: "Focus rings are consistent across every control now.",
        ageHours: 12,
      },
    ],
  },
  {
    community: "Design Tokens",
    slug: "release-announcements",
    title: "release-announcements",
    description: "Token releases and changelog notes.",
    participants: ["norah", "sofia.reyes", "calebs"],
    messages: [
      {
        author: "norah",
        text: "Tokens v2.4 is out, the palette JSON is attached.",
        ageHours: 30,
        attachment: ATTACHMENT_TOKEN_PALETTE,
      },
      {
        author: "calebs",
        text: "Bumped the design package and regenerated the CSS modules.",
        ageHours: 28,
      },
      {
        author: "sofia.reyes",
        text: "No visual regressions in the message app after the update.",
        ageHours: 26,
      },
    ],
  },
  {
    community: "Indie Hacking",
    slug: "api-design",
    title: "api-design",
    description: "REST and GraphQL contracts for small teams.",
    participants: ["marcuslee", "noahb", "jonahr"],
    messages: [
      {
        author: "marcuslee",
        text: "Pagination draft for v2 is ready for comments.",
        ageHours: 40,
      },
      {
        author: "noahb",
        text: "Schema lives here if you want to see the relations.",
        ageHours: 36,
        attachment: ATTACHMENT_PRISMA_LINK,
      },
      {
        author: "jonahr",
        text: "Cursor pagination fits our event pipeline better than offsets.",
        ageHours: 33,
      },
      {
        author: "marcuslee",
        text: "Agreed, switching the draft to cursors.",
        ageHours: 8,
      },
    ],
  },
  {
    community: "Indie Hacking",
    slug: "changelog",
    title: "changelog",
    description: "Release notes from the small teams in this community.",
    participants: ["mia.ortiz", "marcuslee", "noahb"],
    messages: [
      {
        author: "mia.ortiz",
        text: "Release notes for this week are up.",
        ageHours: 96,
        attachment: ATTACHMENT_REPO_LINK,
      },
      {
        author: "marcuslee",
        text: "Nice, the migration note is the important part for self-hosted users.",
        ageHours: 92,
      },
      {
        author: "noahb",
        text: "Hotfix for the connection pool landed after that.",
        ageHours: 88,
      },
    ],
  },
  {
    community: "Indie Hacking",
    slug: "random",
    title: "random",
    description: "Off-topic chatter and side projects.",
    participants: ["noahb", "mia.ortiz", "jonahr"],
    messages: [
      {
        author: "jonahr",
        text: "Anyone else trying the new font pairing for their side project?",
        ageHours: 60,
      },
      {
        author: "mia.ortiz",
        text: "Lexend for headings and Rethink Sans for body, it reads well at small sizes.",
        ageHours: 57,
      },
      {
        author: "noahb",
        text: "Screenshot of the landing page draft, still deciding on the spacing.",
        ageHours: 54,
        attachment: ATTACHMENT_INFO_IMAGE,
      },
      {
        author: "jonahr",
        text: "Exported a small avatar set for the community, use it however you like.",
        ageHours: 50,
        attachment: ATTACHMENT_AVATARS_SVG,
      },
      {
        author: "mia.ortiz",
        text: "Design jam on Friday again?",
        ageHours: 26,
      },
      {
        author: "noahb",
        text: "I am in, same time as last week.",
        ageHours: 24,
      },
    ],
  },
];

interface CommunityRef {
  id: string;
  name: string;
  avatarUrl: string | null;
}

const connectionString: string =
  readUrlArgument() ??
  process.env.SEED_DATABASE_URL ??
  resolveDatabaseUrl();

const adapter = new PrismaPg({
  connectionString: connectionString,
  max: 2,
  connectionTimeoutMillis: 10_000,
});
const prisma = new PrismaClient({ adapter });

async function seedUsers(): Promise<Map<string, string>> {
  const passwordHash: string = await createScryptHash();
  const userIds: Map<string, string> = new Map<string, string>();
  for (const person of FIXTURE_PEOPLE) {
    const user: { id: string } = await prisma.user.upsert({
      where: { username: person.username },
      create: {
        username: person.username,
        email: `${person.username}@dvibd.local`,
        passwordHash: passwordHash,
        displayName: person.name,
        headline: person.headline,
        isFallback: true,
      },
      update: {
        displayName: person.name,
        headline: person.headline,
        isFallback: true,
      },
      select: { id: true },
    });
    userIds.set(person.username, user.id);
  }
  return userIds;
}

async function seedPosts(
  userIds: Map<string, string>,
  now: Date,
): Promise<void> {
  for (const seed of SEED_POSTS) {
    const authorId: string = requireId(userIds, seed.author, "user");
    let post: { id: string } | null = await prisma.post.findFirst({
      where: { authorId: authorId, text: seed.text, isFallback: true },
      select: { id: true },
    });
    if (post === null) {
      post = await prisma.post.create({
        data: {
          authorId: authorId,
          kind: seed.kind,
          text: seed.text,
          replyCount: seed.reply,
          repostCount: seed.repost,
          likeCount: seed.like,
          saveCount: seed.save,
          isFallback: true,
          createdAt: hoursAgo(seed.ageHours, now),
        },
        select: { id: true },
      });
    }

    if (seed.media > 0) {
      await prisma.postMedia.createMany({
        data: Array.from({ length: seed.media }, (_, index) => ({
          postId: post.id,
          index: index,
        })),
        skipDuplicates: true,
      });
    }

    const postTags: { postId: string; tagId: string }[] = [];
    for (const name of parseHashtags(seed.text)) {
      const tag: { id: string } = await prisma.tag.upsert({
        where: { name: name },
        create: { name: name },
        update: {},
        select: { id: true },
      });
      postTags.push({ postId: post.id, tagId: tag.id });
    }
    if (postTags.length > 0) {
      await prisma.postTag.createMany({
        data: postTags,
        skipDuplicates: true,
      });
    }
  }
}

async function seedCommunities(
  userIds: Map<string, string>,
): Promise<Map<string, CommunityRef>> {
  const communities: Map<string, CommunityRef> = new Map<
    string,
    CommunityRef
  >();
  for (const fixture of SEED_COMMUNITIES) {
    const community: CommunityRef = await prisma.community.upsert({
      where: { name: fixture.name },
      create: {
        name: fixture.name,
        description: fixture.description,
        avatarUrl: fixture.avatarUrl,
        isFallback: true,
      },
      update: {
        description: fixture.description,
        avatarUrl: fixture.avatarUrl,
        isFallback: true,
      },
      select: { id: true, name: true, avatarUrl: true },
    });
    communities.set(fixture.name, community);

    const memberships: { userId: string; communityId: string }[] =
      fixture.members.flatMap((username: string) => {
        const userId: string | undefined = userIds.get(username);
        if (userId === undefined) {
          return [];
        }
        return [{ userId: userId, communityId: community.id }];
      });
    if (memberships.length > 0) {
      await prisma.communityMember.createMany({
        data: memberships,
        skipDuplicates: true,
      });
    }
  }
  return communities;
}

async function seedHappenings(now: Date): Promise<void> {
  for (const happening of SEED_HAPPENINGS) {
    const tag: { id: string } = await prisma.tag.upsert({
      where: { name: happening.tag },
      create: { name: happening.tag },
      update: {},
      select: { id: true },
    });
    const existing: number = await prisma.happening.count({
      where: { title: happening.title, tagId: tag.id },
    });
    if (existing === 0) {
      await prisma.happening.create({
        data: {
          title: happening.title,
          tagId: tag.id,
          isFallback: true,
          createdAt: hoursAgo(happening.ageHours, now),
        },
      });
    }
  }
}

async function seedFollows(userIds: Map<string, string>): Promise<void> {
  const follows: { followerId: string; followeeId: string }[] =
    SEED_FOLLOWS.flatMap((pair: readonly [string, string]) => {
      const followerId: string | undefined = userIds.get(pair[0]);
      const followeeId: string | undefined = userIds.get(pair[1]);
      if (followerId === undefined || followeeId === undefined) {
        return [];
      }
      return [{ followerId: followerId, followeeId: followeeId }];
    });
  if (follows.length > 0) {
    await prisma.follow.createMany({ data: follows, skipDuplicates: true });
  }
}

async function seedChannels(
  communities: Map<string, CommunityRef>,
  userIds: Map<string, string>,
  now: Date,
): Promise<void> {
  for (const channel of SEED_CHANNELS) {
    const community: CommunityRef | undefined = communities.get(
      channel.community,
    );
    if (community === undefined) {
      throw new Error(`Missing seed community "${channel.community}".`);
    }

    const conversation: { id: string } = await prisma.conversation.upsert({
      where: {
        communityId_slug: { communityId: community.id, slug: channel.slug },
      },
      create: {
        kind: "CHANNEL",
        communityId: community.id,
        slug: channel.slug,
        title: channel.title,
        description: channel.description,
        avatarUrl: community.avatarUrl,
        directKey: null,
        isFallback: true,
      },
      update: {
        title: channel.title,
        description: channel.description,
        avatarUrl: community.avatarUrl,
        isFallback: true,
      },
      select: { id: true },
    });

    const oldestAgeHours: number = channel.messages.reduce(
      (oldest: number, message: SeedMessage): number =>
        Math.max(oldest, message.ageHours),
      0,
    );
    const joinedAt: Date = hoursAgo(oldestAgeHours + 48, now);
    const participantRows: {
      conversationId: string;
      userId: string;
      role: ConversationRole;
      joinedAt: Date;
    }[] = channel.participants.map((username: string) => ({
      conversationId: conversation.id,
      userId: requireId(userIds, username, "user"),
      role: "MEMBER" as ConversationRole,
      joinedAt: joinedAt,
    }));
    if (participantRows.length > 0) {
      await prisma.conversationParticipant.createMany({
        data: participantRows,
        skipDuplicates: true,
      });
    }

    const existingMessages: number = await prisma.message.count({
      where: { conversationId: conversation.id },
    });
    if (existingMessages === 0) {
      for (const [index, message] of channel.messages.entries()) {
        const createdAt: Date = hoursAgo(message.ageHours, now);
        const created: { id: string } = await prisma.message.create({
          data: {
            conversationId: conversation.id,
            senderId: requireId(userIds, message.author, "user"),
            text: message.text,
            createdAt: createdAt,
            isFallback: true,
          },
          select: { id: true },
        });

        if (message.attachment !== undefined) {
          const attachment: SeedAttachment = message.attachment;
          await prisma.messageAttachment.create({
            data: {
              messageId: created.id,
              kind: attachment.kind,
              url: attachment.url,
              name: attachment.name,
              mimeType: attachment.mimeType,
              sizeBytes: attachment.sizeBytes,
              extension: attachment.extension,
              domain: attachment.domain,
              createdAt: createdAt,
              isFallback: true,
            },
          });
        }

        const receiptRows: {
          messageId: string;
          userId: string;
          deliveredAt: Date;
          readAt: Date | null;
        }[] = channel.participants.flatMap(
          (username: string, participantIndex: number) => {
            if (username === message.author) {
              return [];
            }
            return [
              {
                messageId: created.id,
                userId: requireId(userIds, username, "user"),
                deliveredAt: new Date(
                  createdAt.getTime() + (5 + participantIndex * 7) * MINUTE_MS,
                ),
                readAt:
                  (index + participantIndex) % 3 === 0
                    ? null
                    : new Date(
                        createdAt.getTime() +
                          (12 + participantIndex * 9) * MINUTE_MS,
                      ),
              },
            ];
          },
        );
        if (receiptRows.length > 0) {
          await prisma.messageReceipt.createMany({
            data: receiptRows,
            skipDuplicates: true,
          });
        }
      }
    }

    const latest: { createdAt: Date } | null = await prisma.message.findFirst({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: latest?.createdAt ?? null },
    });
  }
}

async function main(): Promise<void> {
  const now: Date = new Date();
  const userIds: Map<string, string> = await seedUsers();
  await seedPosts(userIds, now);
  const communities: Map<string, CommunityRef> = await seedCommunities(userIds);
  await seedHappenings(now);
  await seedFollows(userIds);
  await seedChannels(communities, userIds, now);

  const counts = {
    users: await prisma.user.count({ where: { isFallback: true } }),
    posts: await prisma.post.count({ where: { isFallback: true } }),
    postMedia: await prisma.postMedia.count(),
    tags: await prisma.tag.count(),
    communities: await prisma.community.count({ where: { isFallback: true } }),
    communityMembers: await prisma.communityMember.count(),
    happenings: await prisma.happening.count({ where: { isFallback: true } }),
    follows: await prisma.follow.count(),
    channels: await prisma.conversation.count({
      where: { kind: "CHANNEL", isFallback: true },
    }),
    channelParticipants: await prisma.conversationParticipant.count({
      where: { conversation: { kind: "CHANNEL" } },
    }),
    channelMessages: await prisma.message.count({
      where: { isFallback: true, conversation: { kind: "CHANNEL" } },
    }),
    channelAttachments: await prisma.messageAttachment.count({
      where: { isFallback: true },
    }),
  };
  console.log(
    `Seed complete against ${connectionString.replace(/:[^:@/]*@/, ":***@")}.`,
  );
  console.log(JSON.stringify(counts));
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
