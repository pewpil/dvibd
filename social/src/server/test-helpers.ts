/**
 * Harness helpers for the server-runtime suites.
 *
 * Two invocation styles, both real:
 *
 * - `callServer` runs an exported query / server function inside a real
 *   `createRequestEvent` + `provideRequestEvent` scope and folds the outgoing
 *   response with `commitEventResponse`. Server-function proxies require a
 *   configured request-event provider, so `configureServerFunctionsServer`
 *   (the same API the app's server setup uses) registers it once below.
 * - `invokeFormAction` dispatches an exported form action through the real
 *   `/_server` transport (`handleServerFunctionRequest`) with a FormData
 *   body, exactly as a no-JS or scripted form submission does. Router
 *   `formAction` wrappers cannot be called directly outside a router, so the
 *   transport is the honest path.
 *
 * Function ids are `<binding>-<xxhash32(path)>`; the runtime registry is the
 * only public way to resolve one from a test, so the id lookup reads the same
 * global registration map the transport reads. Tests import the modules
 * containing the actions they submit, which is what registers those ids.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { commitEventResponse, createRequestEvent } from "@solidjs/web";
import { isResponseEnvelope } from "@solidjs/web";
import {
  configureServerFunctionsServer,
  handleServerFunctionRequest,
} from "@solidjs/web/server-functions/server";
import type { ServerFunctionEvent } from "@solidjs/web/server-functions/server";
import { provideRequestEvent } from "@solidjs/web/storage";
import type { APIHandler } from "filesystem-routing/api";
import type {
  Post,
  PostKind,
  User,
} from "./generated/client.mts";
import { prisma } from "./db";
import { hashPassword } from "./password";
import { setSession } from "./session";

// The plugin's generated server handler passes `provideRequestEvent` here
// unchecked. The cast only bridges the router's `RequestEvent.response`
// augmentation, which the server-function event type does not carry; the
// storage helper scopes any event bag at runtime.
const provideEvent = provideRequestEvent as unknown as <T>(
  event: ServerFunctionEvent,
  fn: () => T,
) => T;

configureServerFunctionsServer({ provideEvent });

const TEST_ORIGIN: string = "http://localhost";
const TEST_DATABASE_URL: string =
  "postgresql://dvibd:dvibd@127.0.0.1:3001/dvibd_social_test";
const SEED_SCRIPT: string = fileURLToPath(
  new URL("../../../orm/scripts/seed.mts", import.meta.url),
);
const SEED_CWD: string = fileURLToPath(new URL("../../../orm/", import.meta.url));
const DEFAULT_PASSWORD_HASH: Promise<string> = hashPassword("password123");

/**
 * Seed the canonical fallback fixtures into the disposable test database.
 * The setup file truncates before every test, so callers run this inside the
 * test that needs the prerequisites; it never leaks rows into another test.
 */
export function seedFallbackFixtures(): void {
  if (process.env.DATABASE_URL !== TEST_DATABASE_URL) {
    throw new Error(
      "Refusing to seed: DATABASE_URL is not the dedicated test database.",
    );
  }
  execFileSync(process.execPath, [SEED_SCRIPT, `--url=${TEST_DATABASE_URL}`], {
    cwd: SEED_CWD,
    encoding: "utf8",
    stdio: "pipe",
  });
}

export interface ServerCall<T> {
  value: T;
  response: Response;
}

export interface CreateUserFixtureOptions {
  username: string;
  email?: string;
  displayName?: string | null;
  password?: string;
  isFallback?: boolean;
  createdAt?: Date;
}

export interface CreatePostFixtureOptions {
  authorId: string;
  text?: string;
  kind?: PostKind;
  parentId?: string | null;
  createdAt?: Date;
  replyCount?: number;
  likeCount?: number;
  repostCount?: number;
  saveCount?: number;
  viewCount?: number;
  isFallback?: boolean;
  communityId?: string;
  title?: string;
}

function serverFunctionId(binding: string): string {
  const holder: { [key: symbol]: unknown } = globalThis as unknown as {
    [key: symbol]: unknown;
  };
  const registry: unknown = holder[Symbol.for("solid.ServerFunctionRegistrations")];
  if (!(registry instanceof Map)) {
    throw new Error("No server function registrations are loaded.");
  }
  const matches: string[] = [...registry.keys()].filter(
    (key: string): boolean => key.startsWith(`${binding}-`),
  );
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one server function registration for ${binding}, ` +
        `found ${String(matches.length)}.`,
    );
  }
  return matches[0];
}

function transportHeaders(cookie: string | undefined): HeadersInit {
  const headers: Record<string, string> = {
    origin: TEST_ORIGIN,
    "sec-fetch-site": "same-origin",
  };
  if (cookie !== undefined) {
    headers.cookie = cookie;
  }
  return headers;
}

function parseTransportBody<T>(response: Response, body: string): T {
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(
      `Server function transport returned ${String(response.status)} with a ` +
        `non-JSON body: ${body}`,
    );
  }
}

/** Create a user row directly. Password hashing is shared across fixtures. */
export async function createUserFixture(
  options: CreateUserFixtureOptions,
): Promise<User> {
  const passwordHash: string =
    options.password === undefined
      ? await DEFAULT_PASSWORD_HASH
      : await hashPassword(options.password);
  return prisma.user.create({
    data: {
      username: options.username,
      email: options.email ?? `${options.username}@example.test`,
      displayName:
        options.displayName === undefined ? options.username : options.displayName,
      passwordHash,
      isFallback: options.isFallback ?? false,
      createdAt: options.createdAt,
    },
  });
}

/** Create a post row directly, with defaults that keep tests focused. */
export async function createPostFixture(
  options: CreatePostFixtureOptions,
): Promise<Post> {
  return prisma.post.create({
    data: {
      authorId: options.authorId,
      text: options.text ?? "A test post",
      kind: options.kind ?? "STAT",
      title: options.title,
      parentId: options.parentId ?? null,
      createdAt: options.createdAt,
      replyCount: options.replyCount ?? 0,
      likeCount: options.likeCount ?? 0,
      repostCount: options.repostCount ?? 0,
      saveCount: options.saveCount ?? 0,
      viewCount: options.viewCount ?? 0,
      isFallback: options.isFallback ?? false,
      communityId: options.communityId,
    },
  });
}

/** One full request scope; returns the response with the session cookie. */
export async function sessionCookie(userId: string): Promise<string> {
  const event = createRequestEvent(
    new Request(`${TEST_ORIGIN}/test/session`, { method: "POST" }),
  );
  const response: Response = await provideRequestEvent(event, async () => {
    await setSession({ userId });
    return commitEventResponse(new Response(null), event);
  });
  const pairs: string[] = response.headers
    .getSetCookie()
    .filter((value: string): boolean => value.startsWith("social_session="));
  if (pairs.length === 0) {
    throw new Error("setSession did not emit a social_session cookie.");
  }
  return pairs[pairs.length - 1].split(";")[0];
}

/** Drive an API route handler inside a real request event. */
export async function callApi(
  handler: APIHandler,
  request: Request,
): Promise<Response> {
  const event = createRequestEvent(request);
  return provideRequestEvent(event, async (): Promise<Response> => {
    const raw: unknown = await handler({ request, params: {} });
    const response: Response =
      raw instanceof Response
        ? raw
        : new Response(raw === undefined ? null : String(raw));
    return commitEventResponse(response, event);
  });
}

/** Call an exported query or plain server function in a request scope. */
export async function callServer<T>(
  handler: () => Promise<T> | T,
  cookie?: string,
): Promise<ServerCall<T>> {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) {
    headers.cookie = cookie;
  }
  const event = createRequestEvent(
    new Request(`${TEST_ORIGIN}/test/server-function`, {
      method: "POST",
      headers,
    }),
  );
  return provideRequestEvent(event, async (): Promise<ServerCall<T>> => {
    const raw: T = await handler();
    const candidate: unknown = raw;
    if (isResponseEnvelope(candidate)) {
      // respond<T>() is typed as T but returns a ResponseEnvelope at runtime.
      const value: T = candidate.value as T;
      return { value, response: commitEventResponse(candidate, event) };
    }
    return { value: raw, response: commitEventResponse(new Response(null), event) };
  });
}

/** Submit a form action through the real `/_server` transport. */
export async function invokeFormAction<T>(
  binding: string,
  form: FormData,
  cookie?: string,
): Promise<ServerCall<T>> {
  const id: string = serverFunctionId(binding);
  const request = new Request(`${TEST_ORIGIN}/_server/${id}`, {
    method: "POST",
    headers: {
      ...transportHeaders(cookie),
      "x-server-function-format": "2",
    },
    body: form,
  });
  const response: Response = await handleServerFunctionRequest(request);
  const body: string = await response.text();
  return { value: parseTransportBody<T>(response, body), response };
}

/** Call any server function through the real `/_server` transport. */
export async function invokeServerFunction<T>(
  binding: string,
  args: unknown[],
  cookie?: string,
): Promise<ServerCall<T>> {
  const id: string = serverFunctionId(binding);
  const request = new Request(`${TEST_ORIGIN}/_server/${id}`, {
    method: "POST",
    headers: {
      ...transportHeaders(cookie),
      "content-type": "application/json",
      "x-server-function-format": "8",
    },
    body: JSON.stringify(args),
  });
  const response: Response = await handleServerFunctionRequest(request);
  const body: string = await response.text();
  return { value: parseTransportBody<T>(response, body), response };
}
