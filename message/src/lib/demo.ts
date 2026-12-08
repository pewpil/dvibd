import type {
  CommunityDTO,
  ConversationDTO,
  ConversationInfoDTO,
  MessageAttachmentDTO,
  MessageDTO,
  MessageUserDTO,
  MessagesResponse,
  PresenceStatus,
  SharedFileDTO,
  SharedLinkDTO,
  UploadDTO,
  WorkspaceDTO,
} from "../types/message";

export interface DemoAccount {
  id: string;
  displayName: string;
  username: string;
  email: string;
  headline: string;
  bio: string;
  website: string;
  avatarUrl: string;
}

const SELF_ID: string = "user-aria";
const FALLBACK_AVATAR: string = "/profile-picture.svg";
const FALLBACK_COMMUNITY_AVATAR: string = "/community-profile.svg";

const MINUTE_MS: number = 60_000;
const HOUR_MS: number = 60 * MINUTE_MS;
const DAY_MS: number = 86_400_000;

const timeFormatter: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const shortDateFormatter: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const longDateFormatter: Intl.DateTimeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

interface DemoUserRecord {
  id: string;
  name: string;
  handle: string;
  avatar: string;
  headline: string;
  bio: string;
  status: PresenceStatus;
}

interface AttachmentSeed {
  kind: "image" | "file" | "link";
  url: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number;
  extension: string;
  domain: string;
}

interface DemoAttachmentRecord extends Omit<MessageAttachmentDTO, "size" | "timestamp"> {
  sizeBytes: number;
  createdAt: Date;
}

interface DemoMessageRecord {
  id: string;
  senderId: string;
  text: string;
  createdAt: Date;
  status: MessageDTO["status"];
  attachments: DemoAttachmentRecord[];
}

interface DemoConversationRecord {
  id: string;
  type: "direct" | "channel";
  title: string;
  handle: string;
  avatar: string;
  subtitle: string;
  communityId: string | null;
  communityName: string;
  participantIds: string[];
  joined: boolean;
  muted: boolean;
  unreadCount: number;
  createdAt: Date;
  messages: DemoMessageRecord[];
}

interface SeedMessage {
  author: string;
  text: string;
  ageHours: number;
  attachment?: AttachmentSeed;
}

interface SeedChannel {
  communityId: string;
  communityName: string;
  slug: string;
  description: string;
  participants: string[];
  joined: boolean;
  messages: SeedMessage[];
}

const NOW: Date = new Date();

const ATTACHMENT_LAYOUT_IMAGE: AttachmentSeed = {
  kind: "image",
  url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80",
  name: "message-layout-spec-v2.png",
  mimeType: "image/png",
  sizeBytes: 1_468_006,
  extension: "PNG",
  domain: "",
};

const ATTACHMENT_INFO_IMAGE: AttachmentSeed = {
  kind: "image",
  url: "https://images.unsplash.com/photo-1558655146-d09347e92766?w=600&auto=format&fit=crop&q=80",
  name: "conversation-info-spec-v1.png",
  mimeType: "image/png",
  sizeBytes: 1_003_520,
  extension: "PNG",
  domain: "",
};

const ATTACHMENT_ARCHITECTURE_PDF: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/message-architecture.pdf",
  name: "message-architecture.pdf",
  mimeType: "application/pdf",
  sizeBytes: 3_355_443,
  extension: "PDF",
  domain: "",
};

const ATTACHMENT_SCROLL_NOTES: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/message-stream-scroll-notes.md",
  name: "message-stream-scroll-notes.md",
  mimeType: "text/markdown",
  sizeBytes: 6_144,
  extension: "MD",
  domain: "",
};

const ATTACHMENT_PRESENCE_SKETCH: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/presence-dot-spec.sketch",
  name: "presence-dot-spec.sketch",
  mimeType: "application/x-sketch",
  sizeBytes: 2_516_582,
  extension: "SKETCH",
  domain: "",
};

const ATTACHMENT_BADGE_MOTION: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/unread-badge-motion.mp4",
  name: "unread-badge-motion.mp4",
  mimeType: "video/mp4",
  sizeBytes: 9_122_611,
  extension: "MP4",
  domain: "",
};

const ATTACHMENT_USABILITY_XLSX: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/usability-findings.xlsx",
  name: "usability-findings.xlsx",
  mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  sizeBytes: 215_040,
  extension: "XLSX",
  domain: "",
};

const ATTACHMENT_TOKEN_PALETTE: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/design-tokens-palette.json",
  name: "design-tokens-palette.json",
  mimeType: "application/json",
  sizeBytes: 43_008,
  extension: "JSON",
  domain: "",
};

const ATTACHMENT_AVATARS_SVG: AttachmentSeed = {
  kind: "file",
  url: "https://files.dvibd.dev/fixtures/avatars-pack.svg",
  name: "avatars-pack.svg",
  mimeType: "image/svg+xml",
  sizeBytes: 348_160,
  extension: "SVG",
  domain: "",
};

const ATTACHMENT_TURBOPACK_LINK: AttachmentSeed = {
  kind: "link",
  url: "https://nextjs.org/docs/architecture/turbopack",
  name: "Turbopack Migration Guide",
  mimeType: null,
  sizeBytes: 0,
  extension: "LINK",
  domain: "nextjs.org",
};

const ATTACHMENT_WCAG_LINK: AttachmentSeed = {
  kind: "link",
  url: "https://www.w3.org/WAI/WCAG22/quickref/",
  name: "WCAG 2.2 Quick Reference",
  mimeType: null,
  sizeBytes: 0,
  extension: "LINK",
  domain: "w3.org",
};

const ATTACHMENT_PRISMA_LINK: AttachmentSeed = {
  kind: "link",
  url: "https://github.com/pewpil/dvibd/blob/main/orm/prisma/schema.prisma",
  name: "Prisma schema: orm/prisma/schema.prisma",
  mimeType: null,
  sizeBytes: 0,
  extension: "LINK",
  domain: "github.com",
};

const ATTACHMENT_REPO_LINK: AttachmentSeed = {
  kind: "link",
  url: "https://github.com/pewpil/dvibd",
  name: "GitHub: dvibd repository",
  mimeType: null,
  sizeBytes: 0,
  extension: "LINK",
  domain: "github.com",
};

const USERS: DemoUserRecord[] = [
  {
    id: SELF_ID,
    name: "Aria Chen",
    handle: "ariachen",
    avatar: FALLBACK_AVATAR,
    headline: "Product Designer",
    bio: "Designing calm interfaces for the dvibd products.",
    status: "online",
  },
  {
    id: "user-marcus",
    name: "Marcus Lee",
    handle: "marcuslee",
    avatar: FALLBACK_AVATAR,
    headline: "Lead Architect",
    bio: "",
    status: "online",
  },
  {
    id: "user-sofia",
    name: "Sofia Reyes",
    handle: "sofia.reyes",
    avatar: FALLBACK_AVATAR,
    headline: "Design Systems Lead",
    bio: "",
    status: "offline",
  },
  {
    id: "user-priya",
    name: "Priya A",
    handle: "priya.a",
    avatar: FALLBACK_AVATAR,
    headline: "Site Reliability Engineer",
    bio: "",
    status: "idle",
  },
  {
    id: "user-ethan",
    name: "Ethan Cole",
    handle: "ethancole",
    avatar: FALLBACK_AVATAR,
    headline: "Platform Engineer",
    bio: "",
    status: "online",
  },
  {
    id: "user-zoe",
    name: "Zoe Nakamura",
    handle: "zoe.n",
    avatar: FALLBACK_AVATAR,
    headline: "Accessibility Engineer",
    bio: "",
    status: "idle",
  },
  {
    id: "user-dvibd",
    name: "dvibd",
    handle: "dvibd",
    avatar: FALLBACK_AVATAR,
    headline: "Open Source Maintainer",
    bio: "",
    status: "offline",
  },
  {
    id: "user-owen",
    name: "Owen Frost",
    handle: "owenfrost",
    avatar: FALLBACK_AVATAR,
    headline: "Developer Advocate",
    bio: "",
    status: "offline",
  },
];

export const DEMO_ACCOUNT: DemoAccount = {
  id: SELF_ID,
  displayName: "Aria Chen",
  username: "ariachen",
  email: "aria@dvibd.local",
  headline: "Product Designer",
  bio: "Designing calm interfaces for the dvibd products.",
  website: "dvibd.dev",
  avatarUrl: FALLBACK_AVATAR,
};

const COMMUNITIES: CommunityDTO[] = [
  {
    id: "community-design",
    name: "Design Tokens",
    avatar: "/community-design.svg",
    description: "Token releases, critique, and accessibility notes.",
    channelCount: 3,
    memberCount: 4,
  },
  {
    id: "community-indie",
    name: "Indie Hacking",
    avatar: "/community-engineering.svg",
    description: "Small teams shipping software together.",
    channelCount: 3,
    memberCount: 3,
  },
  {
    id: "community-solidjs",
    name: "SolidJS",
    avatar: "/community-core.svg",
    description: "Signals, rendering, and SolidStart.",
    channelCount: 4,
    memberCount: 7,
  },
];

const SEED_CHANNELS: SeedChannel[] = [
  {
    communityId: "community-solidjs",
    communityName: "SolidJS",
    slug: "general",
    description: "General chat for the SolidJS community.",
    participants: [
      "user-aria",
      "user-marcus",
      "user-dvibd",
      "user-ethan",
      "user-zoe",
      "user-priya",
      "user-owen",
    ],
    joined: true,
    messages: [
      {
        author: "user-aria",
        text: "Morning all. The new signals docs went up last night, worth a read before the call.",
        ageHours: 3,
      },
      {
        author: "user-marcus",
        text: "Read them at breakfast. The memo section finally explains why comparisons are tracked.",
        ageHours: 2.6,
      },
      {
        author: "user-dvibd",
        text: "Bookmarked the page so it shows up in the resources list.",
        ageHours: 2.2,
      },
      {
        author: "user-ethan",
        text: "Anyone else running SolidStart on Node 24 in CI? Our build times dropped by half.",
        ageHours: 1.1,
      },
      {
        author: "user-aria",
        text: "Same here, only the cold install is slow now.",
        ageHours: 0.6,
      },
    ],
  },
  {
    communityId: "community-solidjs",
    communityName: "SolidJS",
    slug: "solidstart",
    description: "Routing, data loading, and server functions in SolidStart.",
    participants: ["user-marcus", "user-priya", "user-owen", "user-ethan"],
    joined: false,
    messages: [
      {
        author: "user-marcus",
        text: "Draft of the routing and loading story is attached, comments welcome.",
        ageHours: 26,
        attachment: ATTACHMENT_ARCHITECTURE_PDF,
      },
      {
        author: "user-priya",
        text: "Read it. Server functions living next to the route keep the client bundle small.",
        ageHours: 24,
      },
      {
        author: "user-owen",
        text: "I can turn that into a short docs page this week.",
        ageHours: 9,
      },
      {
        author: "user-ethan",
        text: "Ping me when it lands, the starter template should link it.",
        ageHours: 3.5,
      },
    ],
  },
  {
    communityId: "community-solidjs",
    communityName: "SolidJS",
    slug: "frontend-infra",
    description: "Build tooling, bundlers, and CI for the frontend apps.",
    participants: [
      "user-ethan",
      "user-priya",
      "user-zoe",
      "user-marcus",
      "user-dvibd",
      "user-owen",
    ],
    joined: false,
    messages: [
      {
        author: "user-ethan",
        text: "Bumped the shared tooling to the current Node LTS across all three apps.",
        ageHours: 118,
      },
      {
        author: "user-priya",
        text: "Useful reference for the build tooling question we had last week.",
        ageHours: 110,
        attachment: ATTACHMENT_TURBOPACK_LINK,
      },
      {
        author: "user-ethan",
        text: "No pipeline change needed, the build image already pins the same version.",
        ageHours: 104,
      },
      {
        author: "user-zoe",
        text: "The docs site still lists the old version in the setup guide.",
        ageHours: 48,
      },
      {
        author: "user-dvibd",
        text: "Fixed the guide, thanks for catching that.",
        ageHours: 34,
      },
    ],
  },
  {
    communityId: "community-solidjs",
    communityName: "SolidJS",
    slug: "dev-standup",
    description: "Async daily notes from the maintainers.",
    participants: ["user-dvibd", "user-priya", "user-zoe"],
    joined: false,
    messages: [
      {
        author: "user-priya",
        text: "Standup: reviewed the migration plan, nothing blocked.",
        ageHours: 20,
      },
      {
        author: "user-dvibd",
        text: "Notes from the scroll audit are attached, the sticky headers behave on every viewport.",
        ageHours: 18,
        attachment: ATTACHMENT_SCROLL_NOTES,
      },
      {
        author: "user-zoe",
        text: "Standup: keyboard pass on the composer, two focus fixes queued.",
        ageHours: 16,
      },
    ],
  },
  {
    communityId: "community-design",
    communityName: "Design Tokens",
    slug: "design-critique",
    description: "Weekly reviews of in-progress design work.",
    participants: ["user-sofia", "user-aria", "user-dvibd", "user-zoe"],
    joined: true,
    messages: [
      {
        author: "user-sofia",
        text: "Proposal for the panel radius scale is ready for critique.",
        ageHours: 7,
      },
      {
        author: "user-aria",
        text: "Ran the token rename across the message app, no visual drift.",
        ageHours: 6.5,
      },
      {
        author: "user-zoe",
        text: "The preview below shows how the conversation panel reads at 1440.",
        ageHours: 6,
        attachment: ATTACHMENT_LAYOUT_IMAGE,
      },
      {
        author: "user-dvibd",
        text: "Sketch file for the presence dot spec is attached.",
        ageHours: 5,
        attachment: ATTACHMENT_PRESENCE_SKETCH,
      },
      {
        author: "user-sofia",
        text: "Motion sample for the unread badge is attached, it settles in 200ms.",
        ageHours: 4,
        attachment: ATTACHMENT_BADGE_MOTION,
      },
    ],
  },
  {
    communityId: "community-design",
    communityName: "Design Tokens",
    slug: "accessibility",
    description: "Audits, WCAG notes, and focus state reviews.",
    participants: ["user-sofia", "user-zoe", "user-dvibd", "user-aria"],
    joined: false,
    messages: [
      {
        author: "user-zoe",
        text: "Findings from the usability round are attached, heading order is the main issue.",
        ageHours: 50,
        attachment: ATTACHMENT_USABILITY_XLSX,
      },
      {
        author: "user-aria",
        text: "Quick reference for the contrast rules is here if anyone needs it.",
        ageHours: 46,
        attachment: ATTACHMENT_WCAG_LINK,
      },
      {
        author: "user-dvibd",
        text: "Contrast on secondary badges is now above 4.5:1 in both themes.",
        ageHours: 30,
      },
      {
        author: "user-sofia",
        text: "Focus rings are consistent across every control now.",
        ageHours: 12,
      },
    ],
  },
  {
    communityId: "community-design",
    communityName: "Design Tokens",
    slug: "release-announcements",
    description: "Token releases and changelog notes.",
    participants: ["user-sofia", "user-aria", "user-dvibd"],
    joined: false,
    messages: [
      {
        author: "user-sofia",
        text: "Tokens v2.4 is out, the palette JSON is attached.",
        ageHours: 30,
        attachment: ATTACHMENT_TOKEN_PALETTE,
      },
      {
        author: "user-dvibd",
        text: "Bumped the design package and regenerated the CSS modules.",
        ageHours: 28,
      },
      {
        author: "user-aria",
        text: "No visual regressions in the message app after the update.",
        ageHours: 26,
      },
    ],
  },
  {
    communityId: "community-indie",
    communityName: "Indie Hacking",
    slug: "api-design",
    description: "REST and GraphQL contracts for small teams.",
    participants: ["user-marcus", "user-priya", "user-owen"],
    joined: false,
    messages: [
      {
        author: "user-marcus",
        text: "Pagination draft for v2 is ready for comments.",
        ageHours: 40,
      },
      {
        author: "user-priya",
        text: "Schema lives here if you want to see the relations.",
        ageHours: 36,
        attachment: ATTACHMENT_PRISMA_LINK,
      },
      {
        author: "user-owen",
        text: "Cursor pagination fits our event pipeline better than offsets.",
        ageHours: 33,
      },
      {
        author: "user-marcus",
        text: "Agreed, switching the draft to cursors.",
        ageHours: 8,
      },
    ],
  },
  {
    communityId: "community-indie",
    communityName: "Indie Hacking",
    slug: "changelog",
    description: "Release notes from the small teams in this community.",
    participants: ["user-dvibd", "user-marcus", "user-priya"],
    joined: false,
    messages: [
      {
        author: "user-dvibd",
        text: "Release notes for this week are up.",
        ageHours: 96,
        attachment: ATTACHMENT_REPO_LINK,
      },
      {
        author: "user-marcus",
        text: "Nice, the migration note is the important part for self-hosted users.",
        ageHours: 92,
      },
      {
        author: "user-priya",
        text: "Hotfix for the connection pool landed after that.",
        ageHours: 88,
      },
    ],
  },
  {
    communityId: "community-indie",
    communityName: "Indie Hacking",
    slug: "random",
    description: "Off-topic chatter and side projects.",
    participants: ["user-aria", "user-owen", "user-ethan", "user-zoe"],
    joined: true,
    messages: [
      {
        author: "user-owen",
        text: "Anyone else trying the new font pairing for their side project?",
        ageHours: 60,
      },
      {
        author: "user-ethan",
        text: "Lexend for headings and Rethink Sans for body, it reads well at small sizes.",
        ageHours: 57,
      },
      {
        author: "user-zoe",
        text: "Screenshot of the landing page draft, still deciding on the spacing.",
        ageHours: 54,
        attachment: ATTACHMENT_INFO_IMAGE,
      },
      {
        author: "user-owen",
        text: "Exported a small avatar set for the community, use it however you like.",
        ageHours: 50,
        attachment: ATTACHMENT_AVATARS_SVG,
      },
      {
        author: "user-ethan",
        text: "Design jam on Friday again?",
        ageHours: 26,
      },
      {
        author: "user-ethan",
        text: "I am in, same time as last week.",
        ageHours: 24,
      },
    ],
  },
];

let messageSequence: number = 0;

function nextMessageId(): string {
  messageSequence += 1;
  return `demo-message-${messageSequence}`;
}

function nextConversationId(): string {
  return `demo-conversation-${Date.now()}`;
}

function minutesAgo(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * MINUTE_MS);
}

function hoursAgo(hours: number): Date {
  return new Date(NOW.getTime() - hours * HOUR_MS);
}

function userById(id: string): DemoUserRecord {
  const user: DemoUserRecord | undefined = USERS.find(
    (candidate: DemoUserRecord): boolean => candidate.id === id,
  );
  if (user === undefined) {
    throw new Error("The demo account for this conversation is missing.");
  }
  return user;
}

function toUserDTO(record: DemoUserRecord): MessageUserDTO {
  return {
    id: record.id,
    name: record.name,
    handle: record.handle,
    avatar: record.avatar,
    headline: record.headline,
    bio: record.bio,
    status: record.status,
  };
}

function toAttachmentRecord(
  seed: AttachmentSeed,
  createdAt: Date,
  id: string,
): DemoAttachmentRecord {
  return {
    id: id,
    kind: seed.kind,
    url: seed.url,
    name: seed.name,
    mimeType: seed.mimeType,
    extension: seed.extension,
    domain: seed.domain,
    sizeBytes: seed.sizeBytes,
    createdAt: createdAt,
  };
}

function trimDecimal(value: number): string {
  const rounded: number = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatFileSize(bytes: number): string {
  if (bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1_048_576) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < 1_073_741_824) {
    return `${trimDecimal(bytes / 1_048_576)} MB`;
  }
  return `${trimDecimal(bytes / 1_073_741_824)} GB`;
}

function formatMessageTime(date: Date): string {
  return timeFormatter.format(date);
}

function startOfDay(value: Date): number {
  return new Date(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
  ).getTime();
}

function formatConversationTime(date: Date): string {
  const elapsedDays: number = Math.round(
    (startOfDay(NOW) - startOfDay(date)) / DAY_MS,
  );
  if (elapsedDays <= 0) {
    return timeFormatter.format(date);
  }
  if (elapsedDays === 1) {
    return "Yesterday";
  }
  if (elapsedDays < 7) {
    return `${elapsedDays}d ago`;
  }
  if (date.getFullYear() === NOW.getFullYear()) {
    return shortDateFormatter.format(date);
  }
  return longDateFormatter.format(date);
}

function toAttachmentDTO(record: DemoAttachmentRecord): MessageAttachmentDTO {
  return {
    id: record.id,
    kind: record.kind,
    url: record.url,
    name: record.name,
    mimeType: record.mimeType,
    size: formatFileSize(record.sizeBytes),
    extension: record.extension,
    domain: record.domain,
    timestamp: formatMessageTime(record.createdAt),
  };
}

function toMessageDTO(record: DemoMessageRecord): MessageDTO {
  const sender: DemoUserRecord = userById(record.senderId);
  const attachments: MessageAttachmentDTO[] = record.attachments.map(
    (attachment: DemoAttachmentRecord): MessageAttachmentDTO =>
      toAttachmentDTO(attachment),
  );
  const dto: MessageDTO = {
    id: record.id,
    senderId: record.senderId,
    senderName: sender.name,
    senderAvatar: sender.avatar,
    content: record.text,
    timestamp: formatMessageTime(record.createdAt),
    createdAt: record.createdAt.toISOString(),
    isOutgoing: record.senderId === SELF_ID,
    status: record.status,
    attachments: attachments,
  };
  const image: MessageAttachmentDTO | undefined = attachments.find(
    (attachment: MessageAttachmentDTO): boolean =>
      attachment.kind === "image",
  );
  if (image !== undefined) {
    dto.mediaUrl = image.url;
    dto.mediaName = image.name;
    dto.mediaSize = image.size;
  }
  return dto;
}

function latestMessage(
  record: DemoConversationRecord,
): DemoMessageRecord | undefined {
  return record.messages[record.messages.length - 1];
}

function lastMessageFields(record: DemoConversationRecord): {
  lastMessage: string;
  lastSenderName: string;
  timestamp: string;
} {
  const latest: DemoMessageRecord | undefined = latestMessage(record);
  if (latest === undefined) {
    return { lastMessage: "No messages yet", lastSenderName: "", timestamp: "" };
  }
  const sender: DemoUserRecord = userById(latest.senderId);
  const attachmentName: string = latest.attachments[0]?.name ?? "";
  const body: string =
    latest.text.trim().length > 0 ? latest.text : attachmentName;
  const lastMessage: string =
    body.length === 0
      ? "No messages yet"
      : record.type === "channel"
        ? `${sender.name}: ${body}`
        : body;
  return {
    lastMessage: lastMessage,
    lastSenderName: sender.id === SELF_ID ? "You" : sender.name,
    timestamp: formatConversationTime(latest.createdAt),
  };
}

function otherUser(record: DemoConversationRecord): DemoUserRecord | undefined {
  const id: string | undefined = record.participantIds.find(
    (participantId: string): boolean => participantId !== SELF_ID,
  );
  return id === undefined ? undefined : userById(id);
}

function toConversationDTO(record: DemoConversationRecord): ConversationDTO {
  const other: DemoUserRecord | undefined = otherUser(record);
  const fields: {
    lastMessage: string;
    lastSenderName: string;
    timestamp: string;
  } = lastMessageFields(record);
  const channelOnline: boolean = record.participantIds.some(
    (participantId: string): boolean =>
      participantId !== SELF_ID && userById(participantId).status !== "offline",
  );
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    handle: record.handle,
    avatar:
      record.type === "direct"
        ? other?.avatar ?? FALLBACK_AVATAR
        : record.avatar || FALLBACK_COMMUNITY_AVATAR,
    subtitle:
      record.type === "direct"
        ? other?.headline ?? other?.bio ?? ""
        : record.subtitle,
    communityId: record.communityId,
    communityName: record.communityName,
    lastMessage: fields.lastMessage,
    lastSenderName: fields.lastSenderName,
    timestamp: fields.timestamp,
    unreadCount: record.joined ? record.unreadCount : 0,
    presenceStatus:
      record.type === "direct"
        ? other?.status ?? "offline"
        : channelOnline
          ? "online"
          : "offline",
    memberCount: record.participantIds.length,
    isMuted: record.muted,
    joined: record.type === "direct" ? true : record.joined,
  };
}

function makeDirect(
  id: string,
  participantId: string,
  unreadCount: number,
  createdAt: Date,
): DemoConversationRecord {
  const other: DemoUserRecord = userById(participantId);
  return {
    id: id,
    type: "direct",
    title: other.name,
    handle: other.handle,
    avatar: other.avatar,
    subtitle: other.headline,
    communityId: null,
    communityName: "",
    participantIds: [SELF_ID, participantId],
    joined: true,
    muted: false,
    unreadCount: unreadCount,
    createdAt: createdAt,
    messages: [],
  };
}

function directMessages(
  conversationId: string,
  participantId: string,
  seeds: {
    fromSelf: boolean;
    text: string;
    ageMinutes: number;
    attachment?: AttachmentSeed;
  }[],
): DemoMessageRecord[] {
  return seeds.map((seed, index): DemoMessageRecord => {
    const createdAt: Date = minutesAgo(seed.ageMinutes);
    const attachments: DemoAttachmentRecord[] =
      seed.attachment === undefined
        ? []
        : [
            toAttachmentRecord(
              seed.attachment,
              createdAt,
              `${conversationId}-attachment-${index}`,
            ),
          ];
    return {
      id: `${conversationId}-message-${index}`,
      senderId: seed.fromSelf ? SELF_ID : participantId,
      text: seed.text,
      createdAt: createdAt,
      status: seed.fromSelf
        ? index === seeds.length - 2
          ? "delivered"
          : "read"
        : "read",
      attachments: attachments,
    };
  });
}

function buildConversations(): DemoConversationRecord[] {
  const sofia: DemoConversationRecord = makeDirect(
    "direct-sofia",
    "user-sofia",
    4,
    minutesAgo(6000),
  );
  sofia.messages = directMessages("direct-sofia", "user-sofia", [
    {
      fromSelf: false,
      text: "The shared files list is live in the info panel. Worth a look.",
      ageMinutes: 5760,
    },
    {
      fromSelf: true,
      text: "Just opened it. The extension labels read well.",
      ageMinutes: 5700,
    },
    {
      fromSelf: false,
      text: "Sizes come from the upload record, so they stay accurate.",
      ageMinutes: 5640,
    },
    {
      fromSelf: true,
      text: "Nice. Links show the domain too.",
      ageMinutes: 4320,
    },
    {
      fromSelf: false,
      text: "Small detail, but it saves a click.",
      ageMinutes: 4260,
    },
    {
      fromSelf: true,
      text: "I will test the mute toggle next.",
      ageMinutes: 4200,
    },
    {
      fromSelf: false,
      text: "Mute only hides the badge, the thread stays in the list.",
      ageMinutes: 300,
    },
  ]);

  const marcus: DemoConversationRecord = makeDirect(
    "direct-marcus",
    "user-marcus",
    3,
    minutesAgo(3000),
  );
  marcus.messages = directMessages("direct-marcus", "user-marcus", [
    {
      fromSelf: false,
      text: "Morning. Did the direct message flow work for you on first load?",
      ageMinutes: 2880,
    },
    {
      fromSelf: true,
      text: "It did. The conversation list picked up our thread right away.",
      ageMinutes: 2820,
    },
    {
      fromSelf: false,
      text: "Good. I am still tuning the presence dot timing.",
      ageMinutes: 2760,
    },
    {
      fromSelf: true,
      text: "Two minutes for online feels right to me.",
      ageMinutes: 1440,
    },
    {
      fromSelf: false,
      text: "Agreed. Idle at ten minutes keeps it from flickering.",
      ageMinutes: 1380,
    },
    {
      fromSelf: true,
      text: "I will keep an eye on it during the week.",
      ageMinutes: 720,
    },
  ]);

  const priya: DemoConversationRecord = makeDirect(
    "direct-priya",
    "user-priya",
    0,
    minutesAgo(1800),
  );
  priya.messages = directMessages("direct-priya", "user-priya", [
    {
      fromSelf: true,
      text: "The migration plan is ready for a second pass.",
      ageMinutes: 1500,
    },
    {
      fromSelf: false,
      text: "I will read it after the standup.",
      ageMinutes: 1440,
    },
    {
      fromSelf: true,
      text: "No rush. The routing notes are in the shared file.",
      ageMinutes: 1200,
      attachment: ATTACHMENT_ARCHITECTURE_PDF,
    },
    {
      fromSelf: false,
      text: "Standup: reviewed the migration plan, nothing blocked.",
      ageMinutes: 1080,
    },
  ]);

  const channels: DemoConversationRecord[] = SEED_CHANNELS.map(
    (channel: SeedChannel): DemoConversationRecord => {
      const conversationId: string = `channel-${channel.communityId}-${channel.slug}`;
      const community: CommunityDTO | undefined = COMMUNITIES.find(
        (candidate: CommunityDTO): boolean =>
          candidate.id === channel.communityId,
      );
      const messages: DemoMessageRecord[] = channel.messages.map(
        (seed: SeedMessage, index: number): DemoMessageRecord => {
          const createdAt: Date = hoursAgo(seed.ageHours);
          const attachments: DemoAttachmentRecord[] =
            seed.attachment === undefined
              ? []
              : [
                  toAttachmentRecord(
                    seed.attachment,
                    createdAt,
                    `${conversationId}-attachment-${index}`,
                  ),
                ];
          return {
            id: `${conversationId}-message-${index}`,
            senderId: seed.author,
            text: seed.text,
            createdAt: createdAt,
            status: "read",
            attachments: attachments,
          };
        },
      );
      return {
        id: conversationId,
        type: "channel",
        title: `#${channel.slug}`,
        handle: channel.slug,
        avatar: community?.avatar ?? FALLBACK_COMMUNITY_AVATAR,
        subtitle: channel.description,
        communityId: channel.communityId,
        communityName: channel.communityName,
        participantIds: channel.participants,
        joined: channel.joined,
        muted: false,
        unreadCount: 0,
        createdAt:
          messages.length > 0
            ? hoursAgo(Math.max(...channel.messages.map((m) => m.ageHours)) + 48)
            : hoursAgo(48),
        messages: messages,
      };
    },
  );

  return [sofia, marcus, priya, ...channels];
}

const CONVERSATIONS: DemoConversationRecord[] = buildConversations();

const UPLOADS: Map<string, UploadDTO & { createdAt: Date }> = new Map<
  string,
  UploadDTO & { createdAt: Date }
>();

function conversationById(id: string): DemoConversationRecord {
  const conversation: DemoConversationRecord | undefined = CONVERSATIONS.find(
    (candidate: DemoConversationRecord): boolean => candidate.id === id,
  );
  if (conversation === undefined) {
    throw new Error("This conversation is unavailable.");
  }
  return conversation;
}

function sortedConversations(): DemoConversationRecord[] {
  return [...CONVERSATIONS].sort(
    (left: DemoConversationRecord, right: DemoConversationRecord): number => {
      const leftMessage: DemoMessageRecord | undefined = latestMessage(left);
      const rightMessage: DemoMessageRecord | undefined = latestMessage(right);
      const leftTime: number =
        leftMessage?.createdAt.getTime() ?? left.createdAt.getTime();
      const rightTime: number =
        rightMessage?.createdAt.getTime() ?? right.createdAt.getTime();
      return rightTime - leftTime;
    },
  );
}

export async function fetchWorkspace(): Promise<WorkspaceDTO> {
  return {
    communities: COMMUNITIES.map(
      (community: CommunityDTO): CommunityDTO => ({ ...community }),
    ),
    conversations: sortedConversations().map(
      (record: DemoConversationRecord): ConversationDTO =>
        toConversationDTO(record),
    ),
  };
}

export async function fetchMessages(id: string): Promise<MessagesResponse> {
  const conversation: DemoConversationRecord = conversationById(id);
  return {
    messages: conversation.messages.map(
      (message: DemoMessageRecord): MessageDTO => toMessageDTO(message),
    ),
    hasMore: false,
  };
}

export async function fetchInfo(id: string): Promise<ConversationInfoDTO> {
  const conversation: DemoConversationRecord = conversationById(id);
  const attachments: DemoAttachmentRecord[] = conversation.messages.flatMap(
    (message: DemoMessageRecord): DemoAttachmentRecord[] => message.attachments,
  );
  const sharedFiles: SharedFileDTO[] = attachments
    .filter(
      (attachment: DemoAttachmentRecord): boolean =>
        attachment.kind === "file" || attachment.kind === "image",
    )
    .sort(
      (left: DemoAttachmentRecord, right: DemoAttachmentRecord): number =>
        right.createdAt.getTime() - left.createdAt.getTime(),
    )
    .map(
      (attachment: DemoAttachmentRecord): SharedFileDTO => ({
        id: attachment.id,
        url: attachment.url,
        name: attachment.name,
        size: formatFileSize(attachment.sizeBytes),
        extension: attachment.extension,
        timestamp: formatConversationTime(attachment.createdAt),
      }),
    );
  const sharedLinks: SharedLinkDTO[] = attachments
    .filter(
      (attachment: DemoAttachmentRecord): boolean =>
        attachment.kind === "link",
    )
    .sort(
      (left: DemoAttachmentRecord, right: DemoAttachmentRecord): number =>
        right.createdAt.getTime() - left.createdAt.getTime(),
    )
    .map(
      (attachment: DemoAttachmentRecord): SharedLinkDTO => ({
        id: attachment.id,
        title: attachment.name,
        url: attachment.url,
        domain: attachment.domain,
      }),
    );
  const info: ConversationInfoDTO = {
    participants: conversation.participantIds.map(
      (participantId: string): MessageUserDTO =>
        toUserDTO(userById(participantId)),
    ),
    sharedFiles: sharedFiles,
    sharedLinks: sharedLinks,
  };
  if (conversation.type === "direct") {
    const other: DemoUserRecord | undefined = otherUser(conversation);
    if (other !== undefined) {
      info.directParticipant = toUserDTO(other);
    }
  }
  return info;
}

export async function sendMessage(
  id: string,
  text: string,
  uploadIds: string[],
): Promise<MessageDTO> {
  const conversation: DemoConversationRecord = conversationById(id);
  const attachments: DemoAttachmentRecord[] = uploadIds.flatMap(
    (uploadId: string): DemoAttachmentRecord[] => {
      const upload: (UploadDTO & { createdAt: Date }) | undefined =
        UPLOADS.get(uploadId);
      if (upload === undefined) {
        return [];
      }
      return [
        {
          id: upload.id,
          kind: upload.mimeType.startsWith("image/") ? "image" : "file",
          url: upload.url,
          name: upload.name,
          mimeType: upload.mimeType,
          extension: upload.extension ?? "FILE",
          domain: "",
          sizeBytes: upload.sizeBytes,
          createdAt: new Date(),
        },
      ];
    },
  );
  const body: string = text.trim();
  if (body.length === 0 && attachments.length === 0) {
    throw new Error("Write a message first.");
  }
  const now: Date = new Date();
  const message: DemoMessageRecord = {
    id: nextMessageId(),
    senderId: SELF_ID,
    text: body,
    createdAt: now,
    status: "sent",
    attachments: attachments,
  };
  conversation.messages.push(message);
  conversation.unreadCount = 0;
  return toMessageDTO(message);
}

export async function markRead(id: string): Promise<void> {
  conversationById(id).unreadCount = 0;
}

export async function joinConversation(id: string): Promise<ConversationDTO> {
  const conversation: DemoConversationRecord = conversationById(id);
  if (conversation.type !== "channel") {
    return toConversationDTO(conversation);
  }
  conversation.joined = true;
  conversation.unreadCount = 0;
  if (!conversation.participantIds.includes(SELF_ID)) {
    conversation.participantIds = [SELF_ID, ...conversation.participantIds];
  }
  return toConversationDTO(conversation);
}

export async function leaveConversation(id: string): Promise<void> {
  const conversation: DemoConversationRecord = conversationById(id);
  if (conversation.type !== "channel") {
    return;
  }
  conversation.joined = false;
  conversation.unreadCount = 0;
  conversation.participantIds = conversation.participantIds.filter(
    (participantId: string): boolean => participantId !== SELF_ID,
  );
}

export async function setMute(id: string, isMuted: boolean): Promise<void> {
  conversationById(id).muted = isMuted;
}

export async function createDirectConversation(
  username: string,
): Promise<string> {
  const handle: string = username.trim().toLowerCase();
  const target: DemoUserRecord | undefined = USERS.find(
    (user: DemoUserRecord): boolean =>
      user.id !== SELF_ID && user.handle.toLowerCase() === handle,
  );
  if (target === undefined) {
    throw new Error("No person matches that handle.");
  }
  const existing: DemoConversationRecord | undefined = CONVERSATIONS.find(
    (conversation: DemoConversationRecord): boolean =>
      conversation.type === "direct" &&
      conversation.participantIds.includes(target.id),
  );
  if (existing !== undefined) {
    return existing.id;
  }
  const direct: DemoConversationRecord = makeDirect(
    nextConversationId(),
    target.id,
    0,
    new Date(),
  );
  CONVERSATIONS.push(direct);
  return direct.id;
}

export async function searchUsers(
  query: string,
  signal?: AbortSignal,
): Promise<MessageUserDTO[]> {
  if (signal?.aborted === true) {
    return [];
  }
  const normalized: string = query.trim().replace(/^@/, "").toLowerCase();
  if (normalized.length === 0) {
    return [];
  }
  return USERS.filter(
    (user: DemoUserRecord): boolean =>
      user.id !== SELF_ID &&
      (user.name.toLowerCase().includes(normalized) ||
        user.handle.toLowerCase().includes(normalized) ||
        user.headline.toLowerCase().includes(normalized) ||
        user.bio.toLowerCase().includes(normalized)),
  ).map(toUserDTO);
}

function fileExtension(name: string): string | null {
  const trimmed: string = name.trim();
  const dot: number = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot === trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(dot + 1).toUpperCase();
}

export async function uploadFile(file: File): Promise<UploadDTO> {
  const name: string = file.name.trim().length > 0 ? file.name : "Attachment";
  const id: string = `upload-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
  const url: string =
    typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(file)
      : FALLBACK_AVATAR;
  const upload: UploadDTO & { createdAt: Date } = {
    id: id,
    url: url,
    name: name,
    mimeType: file.type.length > 0 ? file.type : "application/octet-stream",
    sizeBytes: file.size,
    extension: fileExtension(name),
    createdAt: new Date(),
  };
  UPLOADS.set(id, upload);
  return upload;
}
