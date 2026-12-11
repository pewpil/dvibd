/**
 * Auth against the real server runtime and the disposable
 * `dvibd_social_test` database: scrypt/bcrypt password verification, the
 * hashing upgrade on authenticate, and the auth API routes driven through a
 * real request event with the response's Set-Cookie carried into the next
 * request.
 */
import { describe, expect, it } from "vitest";
import { authenticate } from "./auth";
import { prisma } from "./db";
import { hashPassword, needsRehash, verifyPassword } from "./password";
import { GET as sessionRoute } from "../routes/api/auth/session";
import { POST as loginRoute } from "../routes/api/auth/login";
import { POST as logoutRoute } from "../routes/api/auth/logout";
import { POST as signupRoute } from "../routes/api/auth/signup";
import { callApi, createUserFixture, seedFallbackFixtures } from "./test-helpers";

interface JsonUser {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  passwordHash?: string;
}

interface UserBody {
  user: JsonUser;
}

interface SessionBody {
  user: JsonUser | null;
}

interface ErrorBody {
  error: string;
}

const ORIGIN: string = "http://localhost";

async function responseJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function signupRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${ORIGIN}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function loginRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function sessionRequest(cookie?: string): Request {
  return new Request(`${ORIGIN}/api/auth/session`, {
    headers: cookie === undefined ? {} : { cookie },
  });
}

function logoutRequest(cookie?: string): Request {
  return new Request(`${ORIGIN}/api/auth/logout`, {
    method: "POST",
    headers: cookie === undefined ? {} : { cookie },
  });
}

function sessionPair(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find((cookie: string): boolean => cookie.startsWith("social_session="))
    ?.split(";")[0];
}

function validSignupBody(username: string = "ada"): Record<string, string> {
  return {
    displayName: "Ada Lovelace",
    username,
    email: `${username}@example.test`,
    password: "correct horse battery",
  };
}

describe("password hashing", () => {
  it("writes the documented scrypt format and verifies it", async () => {
    const hash: string = await hashPassword("correct horse battery");
    const parts: string[] = hash.split("$");
    expect(parts).toHaveLength(6);
    expect(parts[0]).toBe("scrypt");
    expect(parts[1]).toBe("16384");
    expect(parts[2]).toBe("8");
    expect(parts[3]).toBe("1");
    expect(Buffer.from(parts[4], "base64")).toHaveLength(16);
    expect(Buffer.from(parts[5], "base64")).toHaveLength(64);
    expect(needsRehash(hash)).toBe(false);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong password", hash)).toBe(false);
  });

  it("rejects malformed and unsupported hash formats", async () => {
    const malformed: string[] = [
      "",
      "plaintext",
      "scrypt$16384$8$1$c2FsdHNhbHQ=",
      "scrypt$3$8$1$c2FsdHNhbHQ=$aGFzaGhhc2hoYXNoaGFzaA==",
      "scrypt$16384$8$1$c2FsdA==$aGFzaGhhc2hoYXNoaGFzaA==",
      "scrypt$999999999$8$1$c2FsdHNhbHQ=$aGFzaGhhc2hoYXNoaGFzaA==",
    ];
    for (const stored of malformed) {
      expect(await verifyPassword("anything", stored)).toBe(false);
    }
  });

  it("upgrades a verified legacy bcrypt hash to scrypt", async () => {
    const password: string = "legacy-password-123";
    const rows: { hash: string }[] = await prisma.$queryRaw<{ hash: string }[]>`
      SELECT crypt(${password}, gen_salt('bf', 4)) AS hash
    `;
    const legacyHash: string = rows[0].hash;
    expect(legacyHash).toMatch(/^\$2[aby]\$/);
    const user = await prisma.user.create({
      data: {
        username: "legacy-user",
        email: "legacy-user@example.test",
        passwordHash: legacyHash,
      },
    });

    const authenticated = await authenticate("legacy-user", password);
    expect(authenticated?.id).toBe(user.id);

    const upgraded = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(upgraded.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(needsRehash(upgraded.passwordHash)).toBe(false);
    expect(await verifyPassword(password, upgraded.passwordHash)).toBe(true);
  });

  it("keeps the legacy hash when the bcrypt password is wrong", async () => {
    const password: string = "legacy-password-123";
    const rows: { hash: string }[] = await prisma.$queryRaw<{ hash: string }[]>`
      SELECT crypt(${password}, gen_salt('bf', 4)) AS hash
    `;
    const legacyHash: string = rows[0].hash;
    const user = await prisma.user.create({
      data: {
        username: "legacy-wrong",
        email: "legacy-wrong@example.test",
        passwordHash: legacyHash,
      },
    });

    expect(await authenticate("legacy-wrong", "not the password")).toBeNull();
    const unchanged = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(unchanged.passwordHash).toBe(legacyHash);
  });
});

describe("authenticate", () => {
  it("trims and lowercases the identifier and accepts email or username", async () => {
    const user = await createUserFixture({
      username: "grace",
      email: "grace@example.test",
      password: "hopper-1906",
    });

    const byEmail = await authenticate("  Grace@Example.TEST  ", "hopper-1906");
    expect(byEmail?.id).toBe(user.id);
    const byUsername = await authenticate("GRACE", "hopper-1906");
    expect(byUsername?.id).toBe(user.id);
    expect(await authenticate("grace", "wrong")).toBeNull();
    expect(await authenticate("", "hopper-1906")).toBeNull();
  });
});

describe("signup API", () => {
  it("creates the user, starts a session, and returns 201", async () => {
    const response: Response = await callApi(
      signupRoute,
      signupRequest(validSignupBody()),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body: UserBody = await responseJson<UserBody>(response);
    expect(body.user.username).toBe("ada");
    expect(body.user.email).toBe("ada@example.test");
    expect(body.user.displayName).toBe("Ada Lovelace");
    expect(body.user).not.toHaveProperty("passwordHash");
    expect(body.user).not.toHaveProperty("password");

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: body.user.id },
    });
    expect(stored.passwordHash.startsWith("scrypt$")).toBe(true);

    // Missing demo fixtures are a quiet no-op: signup still succeeds, but no
    // fallback content is created.
    expect(await prisma.post.count()).toBe(0);
    expect(await prisma.notification.count()).toBe(0);
    expect(await prisma.bookmark.count()).toBe(0);

    const cookie: string | undefined = response.headers
      .getSetCookie()
      .find((value: string): boolean => value.startsWith("social_session="));
    expect(cookie).toBeDefined();
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(sessionPair(response)).toMatch(/^social_session=[^;]+\.[^;.]+$/);
  });

  it("seeds demo content through the signup route when fixtures exist", async () => {
    seedFallbackFixtures();
    expect(await prisma.user.count({ where: { isFallback: true } })).toBe(18);
    const parent = await prisma.post.findFirstOrThrow({
      where: {
        author: { username: "ariachen" },
        text: { startsWith: "Just shipped the new feed layout" },
      },
    });

    const response: Response = await callApi(
      signupRoute,
      signupRequest(validSignupBody("demosignup")),
    );
    expect(response.status).toBe(201);
    const body: UserBody = await responseJson<UserBody>(response);
    expect(sessionPair(response)).toBeDefined();

    const posts = await prisma.post.findMany({
      where: { authorId: body.user.id },
    });
    expect(posts).toHaveLength(4);
    const roots = posts.filter((post) => post.parentId === null);
    expect(roots).toHaveLength(3);
    const replies = posts.filter((post) => post.parentId !== null);
    expect(replies).toHaveLength(1);
    // The generated reply attaches to the seeded ariachen parent.
    expect(replies[0].parentId).toBe(parent.id);
    expect(posts.every((post) => post.isFallback)).toBe(true);

    expect(
      await prisma.postMedia.count({
        where: { postId: { in: posts.map((post) => post.id) } },
      }),
    ).toBe(3);

    const notifications = await prisma.notification.findMany({
      where: { recipientId: body.user.id },
    });
    expect(notifications).toHaveLength(18);
    expect(notifications.every((row) => row.isFallback)).toBe(true);

    const bookmarks = await prisma.bookmark.findMany({
      where: { userId: body.user.id },
    });
    expect(bookmarks).toHaveLength(2);
    expect(bookmarks.every((row) => row.isFallback)).toBe(true);
  });

  it("rejects a duplicate username or email with 409", async () => {
    const first: Response = await callApi(
      signupRoute,
      signupRequest(validSignupBody("duplicate")),
    );
    expect(first.status).toBe(201);

    const sameUsername: Response = await callApi(
      signupRoute,
      signupRequest({ ...validSignupBody("duplicate"), email: "other@example.test" }),
    );
    expect(sameUsername.status).toBe(409);
    expect(await responseJson<ErrorBody>(sameUsername)).toEqual({
      error: "Username or email already taken.",
    });
    expect(sessionPair(sameUsername)).toBeUndefined();
  });

  it("rejects a payload that fails validation with 400", async () => {
    const response: Response = await callApi(
      signupRoute,
      signupRequest({ ...validSignupBody("short"), password: "short" }),
    );
    expect(response.status).toBe(400);
    expect(await responseJson<ErrorBody>(response)).toEqual({
      error: "Invalid signup payload.",
    });
  });

  it("rejects a non-JSON content type with 415", async () => {
    const response: Response = await callApi(
      signupRoute,
      new Request(`${ORIGIN}/api/auth/signup`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify(validSignupBody()),
      }),
    );
    expect(response.status).toBe(415);
  });

  it("rejects cross-origin auth mutations with 403", async () => {
    const crossOrigin: Record<string, string> = {
      origin: "https://attacker.example",
    };
    const signup: Response = await callApi(
      signupRoute,
      signupRequest(validSignupBody(), crossOrigin),
    );
    expect(signup.status).toBe(403);

    const login: Response = await callApi(
      loginRoute,
      loginRequest(
        { identifier: "ada", password: "correct horse battery" },
        crossOrigin,
      ),
    );
    expect(login.status).toBe(403);

    const logout: Response = await callApi(
      logoutRoute,
      new Request(`${ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: crossOrigin,
      }),
    );
    expect(logout.status).toBe(403);
  });
});

describe("login API", () => {
  it("signs in with either identifier and returns the user plus a cookie", async () => {
    const user = await createUserFixture({
      username: "ada",
      email: "ada@example.test",
      displayName: "Ada Lovelace",
      password: "correct horse battery",
    });

    const response: Response = await callApi(
      loginRoute,
      loginRequest({ identifier: "ADA@Example.Test", password: "correct horse battery" }),
    );
    expect(response.status).toBe(200);
    const body: UserBody = await responseJson<UserBody>(response);
    expect(body.user.id).toBe(user.id);
    expect(body.user).not.toHaveProperty("passwordHash");
    expect(sessionPair(response)).toBeDefined();
  });

  it("returns 401 without a cookie for a wrong password", async () => {
    await createUserFixture({
      username: "grace",
      email: "grace@example.test",
      password: "hopper-1906",
    });
    const response: Response = await callApi(
      loginRoute,
      loginRequest({ identifier: "grace", password: "wrong" }),
    );
    expect(response.status).toBe(401);
    expect(await responseJson<ErrorBody>(response)).toEqual({
      error: "Invalid credentials.",
    });
    expect(sessionPair(response)).toBeUndefined();
  });

  it("returns 200 with a null user when there is no session", async () => {
    const response: Response = await callApi(sessionRoute, sessionRequest());
    expect(response.status).toBe(200);
    expect(await responseJson<SessionBody>(response)).toEqual({ user: null });
  });

  it("reads the user back from the session cookie", async () => {
    const user = await createUserFixture({
      username: "ada",
      email: "ada@example.test",
      displayName: "Ada Lovelace",
    });
    const login: Response = await callApi(
      loginRoute,
      loginRequest({ identifier: "ada", password: "password123" }),
    );
    const pair: string | undefined = sessionPair(login);
    expect(pair).toBeDefined();

    const response: Response = await callApi(
      sessionRoute,
      sessionRequest(pair),
    );
    expect(response.status).toBe(200);
    const body: SessionBody = await responseJson<SessionBody>(response);
    expect(body.user?.id).toBe(user.id);
    expect(body.user).not.toHaveProperty("passwordHash");
  });

  it("expires the session cookie on logout", async () => {
    await createUserFixture({
      username: "ada",
      email: "ada@example.test",
    });
    const login: Response = await callApi(
      loginRoute,
      loginRequest({ identifier: "ada", password: "password123" }),
    );
    const pair: string | undefined = sessionPair(login);
    expect(pair).toBeDefined();

    const response: Response = await callApi(logoutRoute, logoutRequest(pair));
    expect(response.status).toBe(200);
    const cleared: string = response.headers
      .getSetCookie()
      .find((value: string): boolean =>
        value.startsWith("social_session=;"),
      ) ?? "";
    expect(cleared).toContain("social_session=;");
    expect(cleared).toContain("Max-Age=0");

    // The browser stores exactly the cleared pair: social_session=.
    const clearedPair: string = cleared.split(";")[0];
    const after: Response = await callApi(
      sessionRoute,
      sessionRequest(clearedPair),
    );
    expect(await responseJson<SessionBody>(after)).toEqual({ user: null });
  });
});

describe("login rate limits (real windows, no mocks)", () => {
  it("counts failed identifiers without blocking a later correct password", async () => {
    await createUserFixture({
      username: "ada",
      email: "ada@example.test",
      password: "correct horse battery",
    });

    // Ten failures from ten different IPs exhaust only the identifier key.
    for (let index: number = 0; index < 10; index += 1) {
      const response: Response = await callApi(
        loginRoute,
        loginRequest(
          { identifier: "ada@example.test", password: "wrong" },
          { "x-forwarded-for": `10.9.0.${String(index + 1)}` },
        ),
      );
      expect(response.status).toBe(401);
    }

    // The next failure crosses the identifier window: 429, not 401.
    const blocked: Response = await callApi(
      loginRoute,
      loginRequest(
        { identifier: "ada@example.test", password: "wrong" },
        { "x-forwarded-for": "10.9.1.1" },
      ),
    );
    expect(blocked.status).toBe(429);
    const retryAfter: number = Number(blocked.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(900);

    // The correct password bypasses the identifier counter entirely: this is
    // the regression the login route fixed.
    const success: Response = await callApi(
      loginRoute,
      loginRequest(
        { identifier: "ada@example.test", password: "correct horse battery" },
        { "x-forwarded-for": "10.9.2.1" },
      ),
    );
    expect(success.status).toBe(200);
    expect(sessionPair(success)).toBeDefined();
  });

  it("blocks an exhausted IP window even for correct credentials", async () => {
    await createUserFixture({
      username: "grace",
      email: "grace@example.test",
      password: "hopper-1906",
    });

    for (let index: number = 0; index < 10; index += 1) {
      const response: Response = await callApi(
        loginRoute,
        loginRequest(
          { identifier: `nobody${String(index)}@example.test`, password: "wrong" },
          { "x-forwarded-for": "192.0.2.10" },
        ),
      );
      expect(response.status).toBe(401);
    }

    const blocked: Response = await callApi(
      loginRoute,
      loginRequest(
        { identifier: "grace", password: "hopper-1906" },
        { "x-forwarded-for": "192.0.2.10" },
      ),
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);

    const allowed: Response = await callApi(
      loginRoute,
      loginRequest(
        { identifier: "grace", password: "hopper-1906" },
        { "x-forwarded-for": "192.0.2.11" },
      ),
    );
    expect(allowed.status).toBe(200);
  });
});
