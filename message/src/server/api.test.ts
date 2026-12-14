/**
 * The message API against the real server runtime and the disposable
 * `dvibd_message_test` database.
 *
 * Every request is a full request/response cycle: a web `Request` into
 * `createRequestEvent`, the exported API handler running inside
 * `provideRequestEvent`'s scope, and the outgoing `Response` folded by
 * `commitEventResponse` (the same fold the Start handler uses, so a
 * `Set-Cookie` written by the session helper reaches the response).
 *
 * Fixtures are seeded through Prisma; the suite asserts observable HTTP
 * responses and the rows the handlers wrote, never handler internals.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commitEventResponse, createRequestEvent } from "@solidjs/web";
import { provideRequestEvent } from "@solidjs/web/storage";
import type { StartMiddleware } from "@solidjs/vite-plugin";
import type { APIHandler } from "filesystem-routing/api";
import type { Conversation, User } from "./generated/client.mts";
import { apiHandler } from "../middleware";
import { prisma } from "./db";
import { hashPassword } from "./password";
import { setSession } from "./session";
import { GET as conversationsGet } from "../routes/(api)/conversations";
import { POST as directPost } from "../routes/(api)/conversations/direct";
import { GET as messagesGet, POST as messagesPost } from "../routes/(api)/conversations/[id]/messages";
import { GET as infoGet } from "../routes/(api)/conversations/[id]/info";
import { POST as readPost } from "../routes/(api)/conversations/[id]/read";
import { GET as eventsGet } from "../routes/(api)/conversations/[id]/events";
import { GET as sessionGet } from "../routes/(api)/auth/session";
import { POST as signupPost } from "../routes/(api)/auth/signup";
import { POST as loginPost } from "../routes/(api)/auth/login";
import { POST as uploadsPost } from "../routes/(api)/uploads";
import { GET as uploadGet } from "../routes/(api)/uploads/[id]";

interface UserJson {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
}

interface ErrorBody {
  error: string;
}

interface SignupBody {
  user: UserJson;
}

interface SessionBody {
  user: UserJson | null;
}

interface ConversationJson {
  id: string;
  type: "direct" | "channel";
  title: string;
  handle: string;
  lastMessage: string;
  lastSenderName: string;
  unreadCount: number;
  memberCount: number;
  joined: boolean;
}

interface WorkspaceBody {
  communities: unknown[];
  conversations: ConversationJson[];
}

interface MessageJson {
  id: string;
  senderId: string;
  content: string;
  isOutgoing: boolean;
  status: "sent" | "delivered" | "read";
  attachments: { id: string; name: string; mimeType: string | null; url: string }[];
}

interface MessagesBody {
  messages: MessageJson[];
  hasMore: boolean;
}

interface MessageBody {
  message: MessageJson;
}

interface InfoBody {
  participants: { id: string; handle: string }[];
  directParticipant?: { handle: string };
}

interface UploadBody {
  id: string;
  url: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  extension: string | null;
}

const ORIGIN: string = "http://localhost";
const TEST_PASSWORD: string = "correct horse battery";
const DEFAULT_PASSWORD_HASH: Promise<string> = hashPassword(TEST_PASSWORD);

// A real 1x1 transparent PNG; the upload route only trusts the declared type,
// so the byte comparison in the fetch test is what proves storage integrity.
const TINY_PNG_BASE64: string =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const TINY_SVG: string =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>';

afterEach((): void => {
  vi.unstubAllGlobals();
  process.env.STORAGE_DRIVER = "local";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_STORAGE_BUCKET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.NETLIFY;
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;
});

function useSupabaseStorage(): void {
  process.env.STORAGE_DRIVER = "supabase";
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_STORAGE_BUCKET = "private-bucket";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
}

async function createUploadRow(
  userId: string,
  storageKey: string,
  name: string,
  mimeType: string,
  extension: string | null,
): Promise<{ id: string; storageKey: string }> {
  return prisma.upload.create({
    data: {
      userId: userId,
      storageKey: storageKey,
      name: name,
      mimeType: mimeType,
      sizeBytes: 16,
      extension: extension,
    },
    select: { id: true, storageKey: true },
  });
}

async function responseJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function createUser(username: string, displayName: string): Promise<User> {
  return prisma.user.create({
    data: {
      username: username,
      email: `${username}@example.test`,
      displayName: displayName,
      passwordHash: await DEFAULT_PASSWORD_HASH,
    },
  });
}

async function createDirectConversation(
  firstUserId: string,
  secondUserId: string,
): Promise<Conversation> {
  return prisma.conversation.create({
    data: {
      kind: "DIRECT",
      directKey: [firstUserId, secondUserId].sort().join(":"),
      createdById: firstUserId,
      participants: {
        create: [{ userId: firstUserId }, { userId: secondUserId }],
      },
    },
  });
}

async function sessionCookieFor(userId: string): Promise<string> {
  const event = createRequestEvent(
    new Request(`${ORIGIN}/test/session`, { method: "POST" }),
  );
  const response: Response = await provideRequestEvent(
    event,
    async (): Promise<Response> => {
      await setSession({ userId: userId });
      return commitEventResponse(new Response(null), event);
    },
  );
  const pairs: string[] = response.headers
    .getSetCookie()
    .filter((cookie: string): boolean => cookie.startsWith("message_session="));
  if (pairs.length === 0) {
    throw new Error("setSession did not emit a message_session cookie.");
  }
  return pairs[pairs.length - 1].split(";")[0];
}

/** Drive an exported API handler inside a real request event. */
async function callApi(
  handler: APIHandler,
  request: Request,
  params: Record<string, string> = {},
): Promise<Response> {
  const event = createRequestEvent(request);
  return provideRequestEvent(event, async (): Promise<Response> => {
    const raw: unknown = await handler({ request, params });
    const response: Response =
      raw instanceof Response
        ? raw
        : new Response(raw === undefined ? null : String(raw));
    return commitEventResponse(response, event);
  });
}

/** Drive a start middleware inside a real request event. */
async function callMiddleware(
  middleware: StartMiddleware,
  request: Request,
  next: () => Promise<Response>,
): Promise<Response> {
  const event = createRequestEvent(request);
  return provideRequestEvent(event, async (): Promise<Response> => {
    const response: Response = await middleware(event, next);
    return commitEventResponse(response, event);
  });
}

function postJson(
  path: string,
  body: unknown,
  cookie?: string,
  headers: Record<string, string> = {},
): Request {
  const requestHeaders: Record<string, string> = {
    "content-type": "application/json",
    ...headers,
  };
  if (cookie !== undefined) {
    requestHeaders.cookie = cookie;
  }
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(body),
  });
}

function fullSessionCookie(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find((cookie: string): boolean => cookie.startsWith("message_session="));
}

function conversationUrl(
  conversationId: string,
  suffix: string = "",
): string {
  return `${ORIGIN}/conversations/${conversationId}${suffix}`;
}

function testUploadDir(): string {
  const dir: string | undefined = process.env.UPLOAD_DIR;
  if (dir === undefined || dir.length === 0) {
    throw new Error("UPLOAD_DIR is not set for the server tests.");
  }
  return dir;
}

async function uploadFile(
  cookie: string,
  name: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<UploadBody> {
  const form: FormData = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], name, { type: mimeType }));
  const response: Response = await callApi(
    uploadsPost,
    new Request(`${ORIGIN}/uploads`, {
      method: "POST",
      headers: { cookie: cookie, origin: ORIGIN },
      body: form,
    }),
  );
  expect(response.status).toBe(201);
  return await responseJson<UploadBody>(response);
}

describe("API mount", () => {
  it("serves GET /health at the root path", async () => {
    const response: Response = await callMiddleware(
      apiHandler,
      new Request(`${ORIGIN}/health`),
      async (): Promise<Response> =>
        new Response("page fallback", { status: 404 }),
    );
    expect(response.status).toBe(200);
    expect(
      await responseJson<{ app: string; status: string }>(response),
    ).toEqual({ app: "message", status: "ok" });
  });

  it("leaves GET /api/health to the chain", async () => {
    let fallbackCalls: number = 0;
    const response: Response = await callMiddleware(
      apiHandler,
      new Request(`${ORIGIN}/api/health`),
      async (): Promise<Response> => {
        fallbackCalls += 1;
        return new Response("page fallback", { status: 404 });
      },
    );
    expect(fallbackCalls).toBe(1);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("page fallback");
  });
});

describe("request guards", () => {
  it("rejects an anonymous workspace read with 401", async () => {
    const response: Response = await callApi(
      conversationsGet,
      new Request(`${ORIGIN}/conversations`),
    );
    expect(response.status).toBe(401);
    expect(await responseJson<ErrorBody>(response)).toEqual({
      error: "Sign in required.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects cross-origin and non-JSON direct conversation mutations", async () => {
    const user: User = await createUser("ada", "Ada Lovelace");
    const cookie: string = await sessionCookieFor(user.id);

    const crossOrigin: Response = await callApi(
      directPost,
      postJson(
        "/conversations/direct",
        { username: "grace" },
        cookie,
        { origin: "https://attacker.example" },
      ),
    );
    expect(crossOrigin.status).toBe(403);
    expect(await responseJson<ErrorBody>(crossOrigin)).toEqual({
      error: "Cross-origin requests are not allowed.",
    });

    const wrongType: Response = await callApi(
      directPost,
      new Request(`${ORIGIN}/conversations/direct`, {
        method: "POST",
        headers: { cookie: cookie, origin: ORIGIN, "content-type": "text/plain" },
        body: '{"username":"grace"}',
      }),
    );
    expect(wrongType.status).toBe(415);
    expect(await responseJson<ErrorBody>(wrongType)).toEqual({
      error: "Expected a JSON payload.",
    });
  });
});

describe("auth API", () => {
  it("signs a new user up with a session cookie that the session endpoint reads", async () => {
    const response: Response = await callApi(
      signupPost,
      postJson("/auth/signup", {
        displayName: "Ada Lovelace",
        username: "ada",
        email: "ada@example.test",
        password: TEST_PASSWORD,
      }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const signup: SignupBody = await responseJson<SignupBody>(response);
    expect(signup.user.username).toBe("ada");
    expect(signup.user.email).toBe("ada@example.test");
    expect(signup.user).not.toHaveProperty("passwordHash");

    const cookie: string | undefined = fullSessionCookie(response);
    if (cookie === undefined) {
      throw new Error("Signup did not set a message_session cookie.");
    }
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    const pair: string = cookie.split(";")[0];
    expect(pair).toMatch(/^message_session=[^;]+\.[^;.]+$/);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: signup.user.id },
    });
    expect(stored.passwordHash.startsWith("scrypt$")).toBe(true);

    const sessionResponse: Response = await callApi(
      sessionGet,
      new Request(`${ORIGIN}/auth/session`, { headers: { cookie: pair } }),
    );
    expect(sessionResponse.status).toBe(200);
    const session: SessionBody = await responseJson<SessionBody>(sessionResponse);
    expect(session.user?.id).toBe(signup.user.id);
    expect(session.user?.username).toBe("ada");
    expect(session.user).not.toHaveProperty("passwordHash");
  });

  it("rejects a login with the wrong password and sets no session", async () => {
    await createUser("grace", "Grace Hopper");
    const response: Response = await callApi(
      loginPost,
      postJson("/auth/login", {
        identifier: "grace",
        password: "not the password",
      }),
    );
    expect(response.status).toBe(401);
    expect(await responseJson<ErrorBody>(response)).toEqual({
      error: "Invalid credentials.",
    });
    expect(fullSessionCookie(response)).toBeUndefined();
  });
});

describe("workspace and conversation access", () => {
  it("renders an empty workspace for a signed-in user with no conversations", async () => {
    const user: User = await createUser("ada", "Ada Lovelace");
    const cookie: string = await sessionCookieFor(user.id);
    const response: Response = await callApi(
      conversationsGet,
      new Request(`${ORIGIN}/conversations`, { headers: { cookie: cookie } }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await responseJson<WorkspaceBody>(response)).toEqual({
      communities: [],
      conversations: [],
    });
  });

  it("shows a seeded direct conversation and serves its messages and info", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: grace.id,
        text: "Hello Ada",
      },
    });
    const cookie: string = await sessionCookieFor(ada.id);

    const workspaceResponse: Response = await callApi(
      conversationsGet,
      new Request(`${ORIGIN}/conversations`, { headers: { cookie: cookie } }),
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace: WorkspaceBody =
      await responseJson<WorkspaceBody>(workspaceResponse);
    expect(workspace.communities).toEqual([]);
    expect(workspace.conversations).toHaveLength(1);
    const row: ConversationJson = workspace.conversations[0];
    expect(row.id).toBe(conversation.id);
    expect(row.type).toBe("direct");
    expect(row.title).toBe("Grace Hopper");
    expect(row.handle).toBe("grace");
    expect(row.lastMessage).toBe("Hello Ada");
    expect(row.lastSenderName).toBe("Grace Hopper");
    expect(row.unreadCount).toBe(1);
    expect(row.memberCount).toBe(2);
    expect(row.joined).toBe(true);

    const messagesResponse: Response = await callApi(
      messagesGet,
      new Request(conversationUrl(conversation.id, "/messages"), {
        headers: { cookie: cookie },
      }),
      { id: conversation.id },
    );
    expect(messagesResponse.status).toBe(200);
    const messages: MessagesBody =
      await responseJson<MessagesBody>(messagesResponse);
    expect(messages.messages).toHaveLength(1);
    expect(messages.messages[0].content).toBe("Hello Ada");
    expect(messages.messages[0].senderId).toBe(grace.id);
    expect(messages.messages[0].isOutgoing).toBe(false);

    const infoResponse: Response = await callApi(
      infoGet,
      new Request(conversationUrl(conversation.id, "/info"), {
        headers: { cookie: cookie },
      }),
      { id: conversation.id },
    );
    expect(infoResponse.status).toBe(200);
    const info: InfoBody = await responseJson<InfoBody>(infoResponse);
    expect(
      info.participants
        .map((participant): string => participant.handle)
        .sort(),
    ).toEqual(["ada", "grace"]);
    expect(info.directParticipant?.handle).toBe("grace");
  });

  it("forbids a third user from reading the conversation's messages and info", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const connor: User = await createUser("connor", "Connor");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: grace.id,
        text: "Only for Ada",
      },
    });
    const cookie: string = await sessionCookieFor(connor.id);

    const messagesResponse: Response = await callApi(
      messagesGet,
      new Request(conversationUrl(conversation.id, "/messages"), {
        headers: { cookie: cookie },
      }),
      { id: conversation.id },
    );
    expect(messagesResponse.status).toBe(403);
    expect(await responseJson<ErrorBody>(messagesResponse)).toEqual({
      error: "You do not have access to this conversation.",
    });

    const infoResponse: Response = await callApi(
      infoGet,
      new Request(conversationUrl(conversation.id, "/info"), {
        headers: { cookie: cookie },
      }),
      { id: conversation.id },
    );
    expect(infoResponse.status).toBe(403);
  });
});

describe("messages and receipts", () => {
  it("sends a text message, reads it, and advances the read state", async () => {
    const warnings: string[] = [];
    function onWarning(warning: Error): void {
      warnings.push(`${warning.name}: ${warning.message}`);
    }
    process.on("warning", onWarning);

    try {
      const ada: User = await createUser("ada", "Ada Lovelace");
      const grace: User = await createUser("grace", "Grace Hopper");
      const conversation: Conversation = await createDirectConversation(
        ada.id,
        grace.id,
      );
      const adaCookie: string = await sessionCookieFor(ada.id);

      const sendResponse: Response = await callApi(
        messagesPost,
        postJson(
          `/conversations/${conversation.id}/messages`,
          { text: "Hello Grace" },
          adaCookie,
        ),
        { id: conversation.id },
      );
      expect(sendResponse.status).toBe(201);
      expect(sendResponse.headers.get("cache-control")).toBe("no-store");
      const sent: MessageBody = await responseJson<MessageBody>(sendResponse);
      expect(sent.message.content).toBe("Hello Grace");
      expect(sent.message.isOutgoing).toBe(true);
      expect(sent.message.status).toBe("delivered");

      const delivered = await prisma.messageReceipt.findUniqueOrThrow({
        where: {
          messageId_userId: {
            messageId: sent.message.id,
            userId: grace.id,
          },
        },
      });
      expect(delivered.deliveredAt).not.toBeNull();
      expect(delivered.readAt).toBeNull();

      const graceCookie: string = await sessionCookieFor(grace.id);
      const readResponse: Response = await callApi(
        readPost,
        new Request(conversationUrl(conversation.id, "/read"), {
          method: "POST",
          headers: { cookie: graceCookie },
        }),
        { id: conversation.id },
      );
      expect(readResponse.status).toBe(200);
      expect(await responseJson<{ ok: boolean }>(readResponse)).toEqual({
        ok: true,
      });

      const read = await prisma.messageReceipt.findUniqueOrThrow({
        where: {
          messageId_userId: {
            messageId: sent.message.id,
            userId: grace.id,
          },
        },
      });
      expect(read.readAt).not.toBeNull();

      const listResponse: Response = await callApi(
        messagesGet,
        new Request(conversationUrl(conversation.id, "/messages"), {
          headers: { cookie: adaCookie },
        }),
        { id: conversation.id },
      );
      expect(listResponse.status).toBe(200);
      const list: MessagesBody = await responseJson<MessagesBody>(listResponse);
      expect(list.messages).toHaveLength(1);
      expect(list.messages[0].status).toBe("read");

      // Warnings are emitted on a later tick; let the send path settle first.
      await new Promise<void>((resolve): void => {
        setTimeout(resolve, 25);
      });
    } finally {
      process.off("warning", onWarning);
    }

    // Regression guard: the write path must not reuse a pg client while it is
    // still executing a query. This is the pg@9 removal warning, not noise.
    expect(
      warnings.filter((warning: string): boolean =>
        warning.includes("already executing a query"),
      ),
    ).toEqual([]);
  });

  it("rejects a JSON null send body with 400", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    const cookie: string = await sessionCookieFor(ada.id);
    const response: Response = await callApi(
      messagesPost,
      new Request(conversationUrl(conversation.id, "/messages"), {
        method: "POST",
        headers: { cookie: cookie, "content-type": "application/json" },
        body: "null",
      }),
      { id: conversation.id },
    );
    expect(response.status).toBe(400);
    expect(await responseJson<ErrorBody>(response)).toEqual({
      error: "Invalid message payload.",
    });
  });

  it("marks 600 unread messages across batches, including the newest, and advances the cursor", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    const base: number = Date.now() - 600_000;
    await prisma.message.createMany({
      data: Array.from(
        { length: 600 },
        (_, index: number): {
          conversationId: string;
          senderId: string;
          text: string;
          createdAt: Date;
        } => ({
          conversationId: conversation.id,
          senderId: grace.id,
          text: `Unread ${String(index + 1)}`,
          createdAt: new Date(base + index),
        }),
      ),
    });
    const newest = await prisma.message.findFirstOrThrow({
      where: { conversationId: conversation.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const cookie: string = await sessionCookieFor(ada.id);

    const beforeRead: Date = new Date();
    const readResponse: Response = await callApi(
      readPost,
      new Request(conversationUrl(conversation.id, "/read"), {
        method: "POST",
        headers: { cookie: cookie },
      }),
      { id: conversation.id },
    );
    expect(readResponse.status).toBe(200);

    const receipts = await prisma.messageReceipt.findMany({
      where: { userId: ada.id },
    });
    expect(receipts).toHaveLength(600);
    expect(receipts.every((receipt): boolean => receipt.readAt !== null)).toBe(
      true,
    );

    // The previous implementation stopped after the oldest 500 and skipped the
    // newest 100; asserting the newest row's receipt catches that regression.
    const newestReceipt = await prisma.messageReceipt.findUnique({
      where: {
        messageId_userId: {
          messageId: newest.id,
          userId: ada.id,
        },
      },
    });
    expect(newestReceipt).not.toBeNull();
    expect(newestReceipt?.readAt).not.toBeNull();

    const participant = await prisma.conversationParticipant.findUniqueOrThrow({
      where: {
        conversationId_userId: {
          conversationId: conversation.id,
          userId: ada.id,
        },
      },
    });
    expect(participant.lastReadAt).not.toBeNull();
    expect(participant.lastReadAt?.getTime() ?? 0).toBeGreaterThanOrEqual(
      beforeRead.getTime(),
    );

    const workspaceResponse: Response = await callApi(
      conversationsGet,
      new Request(`${ORIGIN}/conversations`, { headers: { cookie: cookie } }),
    );
    const workspace: WorkspaceBody =
      await responseJson<WorkspaceBody>(workspaceResponse);
    expect(workspace.conversations[0].unreadCount).toBe(0);
  });
});

describe("uploads", () => {
  it("writes metadata plus local bytes, proxies PNG and SVG safely, and enforces access", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const connor: User = await createUser("connor", "Connor");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    const adaCookie: string = await sessionCookieFor(ada.id);
    const pngBytes: Buffer = Buffer.from(TINY_PNG_BASE64, "base64");
    const svgBytes: Buffer = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
      "utf8",
    );

    const png: UploadBody = await uploadFile(
      adaCookie,
      "pixel.png",
      "image/png",
      new Uint8Array(pngBytes),
    );
    const svg: UploadBody = await uploadFile(
      adaCookie,
      "mark.svg",
      "image/svg+xml",
      new Uint8Array(svgBytes),
    );
    expect(png.name).toBe("pixel.png");
    expect(png.mimeType).toBe("image/png");
    expect(png.sizeBytes).toBe(pngBytes.byteLength);
    expect(png.url).toBe(`/uploads/${png.id}`);
    expect(svg.name).toBe("mark.svg");
    expect(svg.mimeType).toBe("image/svg+xml");
    expect(svg.sizeBytes).toBe(svgBytes.byteLength);

    // The Upload table is metadata only: no bytes column, and the service
    // wrote the payload under the temporary local upload root.
    const byteColumns: { column_name: string }[] =
      await prisma.$queryRawUnsafe<{ column_name: string }[]>(
        "SELECT column_name FROM information_schema.columns " +
          "WHERE table_name = 'Upload' AND column_name = 'data'",
      );
    expect(byteColumns).toEqual([]);

    const pngRow = await prisma.upload.findUniqueOrThrow({
      where: { id: png.id },
    });
    expect(pngRow.storageKey.startsWith(`${ada.id}/`)).toBe(true);
    expect(pngRow.storageKey.endsWith(".png")).toBe(true);
    expect(pngRow.sizeBytes).toBe(pngBytes.byteLength);
    expect(pngRow.extension).toBe("PNG");
    expect(pngRow).not.toHaveProperty("data");
    const pngOnDisk: Buffer = await readFile(
      join(testUploadDir(), pngRow.storageKey),
    );
    expect(pngOnDisk.equals(pngBytes)).toBe(true);

    const svgRow = await prisma.upload.findUniqueOrThrow({
      where: { id: svg.id },
    });
    expect(svgRow.storageKey.startsWith(`${ada.id}/`)).toBe(true);
    expect(svgRow.storageKey.endsWith(".svg")).toBe(true);
    expect(svgRow.sizeBytes).toBe(svgBytes.byteLength);
    expect(svgRow.extension).toBe("SVG");
    const svgOnDisk: Buffer = await readFile(
      join(testUploadDir(), svgRow.storageKey),
    );
    expect(svgOnDisk.equals(svgBytes)).toBe(true);

    // Attach both so participant access flows through the conversation.
    const attachResponse: Response = await callApi(
      messagesPost,
      postJson(
        `/conversations/${conversation.id}/messages`,
        { uploadIds: [png.id, svg.id] },
        adaCookie,
      ),
      { id: conversation.id },
    );
    expect(attachResponse.status).toBe(201);
    const attached: MessageBody = await responseJson<MessageBody>(attachResponse);
    expect(
      attached.message.attachments
        .map((attachment): string => attachment.name)
        .sort(),
    ).toEqual(["mark.svg", "pixel.png"]);

    // Owner read: bytes come from the local driver, not a signed URL.
    const ownerPng: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}${png.url}`, {
        headers: { cookie: adaCookie },
      }),
      { id: png.id },
    );
    expect(ownerPng.status).toBe(200);
    expect(ownerPng.headers.get("content-type")).toBe("image/png");
    expect(ownerPng.headers.get("cache-control")).toBe("no-store");
    expect(ownerPng.headers.get("x-content-type-options")).toBe("nosniff");
    const ownerBytes: Uint8Array = new Uint8Array(
      await ownerPng.arrayBuffer(),
    );
    expect(Buffer.from(ownerBytes).equals(pngBytes)).toBe(true);

    // Participant read: byte-identical PNG and proxied SVG with sandbox CSP.
    const graceCookie: string = await sessionCookieFor(grace.id);
    const gracePng: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}${png.url}`, {
        headers: { cookie: graceCookie },
      }),
      { id: png.id },
    );
    expect(gracePng.status).toBe(200);
    expect(gracePng.headers.get("content-type")).toBe("image/png");
    expect(gracePng.headers.get("cache-control")).toBe("no-store");
    expect(gracePng.headers.get("x-content-type-options")).toBe("nosniff");
    const gracePngBytes: Uint8Array = new Uint8Array(
      await gracePng.arrayBuffer(),
    );
    expect(Buffer.from(gracePngBytes).equals(pngBytes)).toBe(true);

    const graceSvg: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}${svg.url}`, {
        headers: { cookie: graceCookie },
      }),
      { id: svg.id },
    );
    expect(graceSvg.status).toBe(200);
    expect(graceSvg.headers.get("content-type")).toBe("image/svg+xml");
    expect(graceSvg.headers.get("cache-control")).toBe("no-store");
    expect(graceSvg.headers.get("x-content-type-options")).toBe("nosniff");
    expect(graceSvg.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    const graceSvgBytes: Uint8Array = new Uint8Array(
      await graceSvg.arrayBuffer(),
    );
    expect(Buffer.from(graceSvgBytes).equals(svgBytes)).toBe(true);

    // Outsider is denied both representations.
    const connorCookie: string = await sessionCookieFor(connor.id);
    for (const upload of [png, svg]) {
      const denied: Response = await callApi(
        uploadGet,
        new Request(`${ORIGIN}${upload.url}`, {
          headers: { cookie: connorCookie },
        }),
        { id: upload.id },
      );
      expect(denied.status).toBe(403);
    }
  });
});

describe("upload edge paths", () => {
  it("refuses to serve or attach an Upload row whose object is missing", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    const cookie: string = await sessionCookieFor(ada.id);
    const upload = await createUploadRow(
      ada.id,
      `${ada.id}/missing.png`,
      "missing.png",
      "image/png",
      "PNG",
    );

    const getResponse: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}/uploads/${upload.id}`, {
        headers: { cookie: cookie },
      }),
      { id: upload.id },
    );
    expect(getResponse.status).toBe(404);
    expect(await responseJson<ErrorBody>(getResponse)).toEqual({
      error: "File not found.",
    });

    const sendResponse: Response = await callApi(
      messagesPost,
      postJson(
        `/conversations/${conversation.id}/messages`,
        { uploadIds: [upload.id] },
        cookie,
      ),
      { id: conversation.id },
    );
    expect(sendResponse.status).toBe(400);
    expect(
      await prisma.messageAttachment.count({
        where: { uploadId: upload.id },
      }),
    ).toBe(0);
    expect(
      await prisma.message.count({ where: { conversationId: conversation.id } }),
    ).toBe(0);
  });

  it("returns 404 for a Supabase metadata row with no object and never signs it", async () => {
    useSupabaseStorage();
    const ada: User = await createUser("ada", "Ada Lovelace");
    const cookie: string = await sessionCookieFor(ada.id);
    const upload = await createUploadRow(
      ada.id,
      `${ada.id}/missing.png`,
      "missing.png",
      "image/png",
      "PNG",
    );
    let signCalls: number = 0;
    const fetchMock = vi.fn<typeof fetch>(
      async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        if (init?.method === "HEAD") {
          return new Response(null, { status: 404 });
        }
        if (String(input).includes("/object/sign/")) {
          signCalls += 1;
          return Response.json({
            signedURL: "/object/sign/private-bucket/unused?token=abc",
          });
        }
        return new Response(null, { status: 500 });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const response: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}/uploads/${upload.id}`, {
        headers: { cookie: cookie },
      }),
      { id: upload.id },
    );
    expect(response.status).toBe(404);
    expect(signCalls).toBe(0);
  });

  it("redirects a Supabase PNG to a no-store signed URL", async () => {
    useSupabaseStorage();
    const ada: User = await createUser("ada", "Ada Lovelace");
    const cookie: string = await sessionCookieFor(ada.id);
    const upload = await createUploadRow(
      ada.id,
      `${ada.id}/photo.png`,
      "photo.png",
      "image/png",
      "PNG",
    );
    const signedPath: string = `/object/sign/private-bucket/${ada.id}/photo.png?token=abc`;
    const fetchMock = vi.fn<typeof fetch>(
      async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        if (init?.method === "HEAD") {
          return new Response(null, { status: 200 });
        }
        if (String(input).includes("/object/sign/")) {
          return Response.json({ signedURL: signedPath });
        }
        return new Response(null, { status: 500 });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const response: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}/uploads/${upload.id}`, {
        headers: { cookie: cookie },
      }),
      { id: upload.id },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("location")).toBe(
      `https://project.supabase.co/storage/v1${signedPath}`,
    );
  });

  it("proxies a Supabase SVG with the sandbox CSP instead of signing it", async () => {
    useSupabaseStorage();
    const ada: User = await createUser("ada", "Ada Lovelace");
    const cookie: string = await sessionCookieFor(ada.id);
    const upload = await createUploadRow(
      ada.id,
      `${ada.id}/mark.svg`,
      "mark.svg",
      "image/svg+xml",
      "SVG",
    );
    const svgBytes: Buffer = Buffer.from(TINY_SVG, "utf8");
    let signCalls: number = 0;
    const fetchMock = vi.fn<typeof fetch>(
      async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        if (init?.method === "HEAD") {
          return new Response(null, { status: 200 });
        }
        if (String(input).includes("/object/sign/")) {
          signCalls += 1;
          return Response.json({ signedURL: "/object/sign/never" });
        }
        if (init?.method === "GET") {
          return new Response(new Uint8Array(svgBytes), { status: 200 });
        }
        return new Response(null, { status: 500 });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const response: Response = await callApi(
      uploadGet,
      new Request(`${ORIGIN}/uploads/${upload.id}`, {
        headers: { cookie: cookie },
      }),
      { id: upload.id },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    const bytes: Uint8Array = new Uint8Array(await response.arrayBuffer());
    expect(Buffer.from(bytes).equals(svgBytes)).toBe(true);
    expect(signCalls).toBe(0);
  });
});

describe("SSE events", () => {
  it("emits a ready frame and closes cleanly when the client aborts", async () => {
    const ada: User = await createUser("ada", "Ada Lovelace");
    const grace: User = await createUser("grace", "Grace Hopper");
    const conversation: Conversation = await createDirectConversation(
      ada.id,
      grace.id,
    );
    const cookie: string = await sessionCookieFor(ada.id);

    const unhandled: unknown[] = [];
    function onUnhandled(reason: unknown): void {
      unhandled.push(reason);
    }
    process.on("unhandledRejection", onUnhandled);

    try {
      const controller: AbortController = new AbortController();
      const response: Response = await callApi(
        eventsGet,
        new Request(conversationUrl(conversation.id, "/events"), {
          headers: { cookie: cookie },
          signal: controller.signal,
        }),
        { id: conversation.id },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/event-stream");

      if (response.body === null) {
        throw new Error("The SSE response has no body.");
      }
      const reader: ReadableStreamDefaultReader<Uint8Array> =
        response.body.getReader();
      const first: ReadableStreamReadResult<Uint8Array> = await reader.read();
      expect(first.done).toBe(false);
      if (first.value !== undefined) {
        const frame: string = new TextDecoder().decode(first.value);
        expect(frame).toContain("event: ready");
        expect(frame).toContain("data: {}");
      }

      controller.abort();
      const closed: ReadableStreamReadResult<Uint8Array> = await reader.read();
      expect(closed.done).toBe(true);
      reader.releaseLock();

      // Let the route's abort handler settle before checking for rejections.
      await new Promise<void>((resolve): void => {
        setTimeout(resolve, 25);
      });
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    expect(unhandled).toEqual([]);
  });
});
