import "server-only";
import { Prisma, type User } from "./generated/client.mts";
import { prisma } from "./db";
import { hashPassword, needsRehash, verifyPassword } from "./password";
import { clearSession, getSession, setSession } from "./session";
import { toAuthUser, USER_SELECT, type AuthUser } from "./user";

/**
 * A scrypt hash of a random throwaway password. Missing users are verified
 * against it so a login attempt costs the same scrypt work whether the
 * identifier exists or not.
 */
const DUMMY_PASSWORD_HASH: string =
  "scrypt$16384$8$1$LXY+p7o3AvgfeHUqarKhVw==$/OXf3KMg0hZimiKCWXa8Lk/bmZIg9tVynYOqpMKg+v8AYWGC7lL8FeKXmRMxByzSuECSKRzkluBQAOnz7QwclQ==";

export interface CreateUserInput {
  displayName: string;
  username: string;
  email: string;
  password: string;
}

/** Thrown by `createUser` when the username or email already exists. */
export class UniqueUserError extends Error {
  constructor() {
    super("Username or email already taken.");
    this.name = "UniqueUserError";
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

/** The signed-in user for the current request, or null without a session. */
export async function getSessionUser(): Promise<AuthUser | null> {
  const session = await getSession();
  const userId: string | undefined = session?.userId;
  if (userId === undefined || userId.length === 0) {
    return null;
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: USER_SELECT,
  });
  return user === null ? null : toAuthUser(user);
}

/**
 * Check an identifier and password against the stored user.
 *
 * The identifier is trimmed and lowercased; an `@` selects the email column,
 * anything else the username column. A failed check returns null and never
 * reveals which half failed. A verified legacy bcrypt hash is upgraded to
 * scrypt before the user is returned.
 */
export async function authenticate(
  identifier: string,
  password: string,
): Promise<AuthUser | null> {
  const normalized: string = identifier.trim().toLowerCase();

  let user: User | null = null;
  if (normalized.length > 0) {
    user = normalized.includes("@")
      ? await prisma.user.findUnique({ where: { email: normalized } })
      : await prisma.user.findUnique({ where: { username: normalized } });
  }

  const stored: string = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const matches: boolean = await verifyPassword(password, stored);
  if (user === null || !matches) {
    return null;
  }

  let current: User = user;
  if (needsRehash(user.passwordHash)) {
    try {
      const passwordHash: string = await hashPassword(password);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });
      current = { ...user, passwordHash };
    } catch {
      // A failed upgrade must not reject valid credentials; the legacy hash
      // keeps working and the next sign-in retries the upgrade.
    }
  }

  return toAuthUser(current);
}

/**
 * Create a user with a scrypt password hash. A duplicate username or email
 * is reported as `UniqueUserError`; any other database error is rethrown.
 */
export async function createUser(input: CreateUserInput): Promise<AuthUser> {
  const passwordHash: string = await hashPassword(input.password);
  try {
    const user = await prisma.user.create({
      data: {
        displayName: input.displayName,
        username: input.username,
        email: input.email,
        passwordHash,
      },
      select: USER_SELECT,
    });
    return toAuthUser(user);
  } catch (error: unknown) {
    if (isUniqueViolation(error)) {
      throw new UniqueUserError();
    }
    throw error;
  }
}

/** Sign the user in by writing the app's signed session cookie. */
export async function startSession(userId: string): Promise<void> {
  await setSession({ userId });
}

/** Sign the user out by expiring the app's signed session cookie. */
export async function endSession(): Promise<void> {
  await clearSession();
}
