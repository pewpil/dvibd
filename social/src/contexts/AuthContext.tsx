import {
  createContext,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js";
import { revalidate } from "@solidjs/router";
import type { AuthUser } from "../types/auth";

export interface SignupInput {
  displayName: string;
  username: string;
  email: string;
  password: string;
}

interface AuthContextValue {
  /**
   * The signed-in user, or null when signed out or still resolving.
   * `loggedIn()` and `pending()` distinguish the unresolved state.
   */
  user: Accessor<AuthUser | null>;
  loggedIn: Accessor<boolean | undefined>;
  pending: Accessor<boolean>;
  login(identifier: string, password: string): Promise<void>;
  signup(input: SignupInput): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue>();

const GENERIC_LOGIN_ERROR: string =
  "That didn't work. Check your username and password, then try again.";
const GENERIC_SIGNUP_ERROR: string =
  "That didn't work. Review your details and try again.";
const GENERIC_LOGOUT_ERROR: string = "Could not sign out. Try again.";

/**
 * Query keys owned by the social server layer. Any auth change can alter
 * viewer-specific fields, so every key is invalidated together.
 */
const SOCIAL_QUERY_KEYS: readonly string[] = [
  "socialFeed",
  "socialBookmarks",
  "socialNotifications",
  "socialSuggestedProfiles",
  "socialSettingsPage",
  "socialNotificationPreferences",
  "socialProfilePage",
  "socialPostThread",
];

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record: Record<string, unknown> = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.username === "string" &&
    typeof record.email === "string" &&
    (record.displayName === null || typeof record.displayName === "string") &&
    (record.headline === null || typeof record.headline === "string") &&
    (record.bio === null || typeof record.bio === "string") &&
    (record.website === null || typeof record.website === "string") &&
    (record.avatarUrl === null || typeof record.avatarUrl === "string") &&
    (record.coverUrl === null || typeof record.coverUrl === "string") &&
    typeof record.isFallback === "boolean" &&
    typeof record.createdAt === "string" &&
    (record.lastSeenAt === null || typeof record.lastSeenAt === "string")
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function readUser(body: unknown): AuthUser | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record: Record<string, unknown> = body as Record<string, unknown>;
  return isAuthUser(record.user) ? record.user : null;
}

function errorMessage(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null) {
    return fallback;
  }
  const record: Record<string, unknown> = body as Record<string, unknown>;
  const message: unknown = record.error;
  return typeof message === "string" && message.trim().length > 0
    ? message
    : fallback;
}

async function requestSession(): Promise<AuthUser | null> {
  const response: Response = await fetch("/api/auth/session", {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    return null;
  }
  return readUser(await readJson(response));
}

async function postJson(path: string, body: unknown): Promise<Response> {
  return await fetch(path, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
  });
}

function AuthProvider(props: ParentProps) {
  const [current, setCurrent] = createSignal<
    AuthUser | null | undefined
  >(undefined);
  const [pending, setPending] = createSignal<boolean>(true);
  let sessionRequest: number = 0;

  const user = (): AuthUser | null => current() ?? null;

  const loggedIn = (): boolean | undefined => {
    const value: AuthUser | null | undefined = current();
    if (value === undefined) {
      return undefined;
    }
    return value !== null;
  };

  const revalidateSocial = (): void => {
    revalidate([...SOCIAL_QUERY_KEYS]);
  };

  const loadSession = async (showPending: boolean): Promise<void> => {
    if (showPending) {
      setPending(true);
    }
    const requestId: number = ++sessionRequest;
    try {
      const next: AuthUser | null = await requestSession();
      if (requestId === sessionRequest) {
        setCurrent(next);
      }
    } catch {
      if (requestId === sessionRequest) {
        setCurrent(null);
      }
    } finally {
      if (requestId === sessionRequest) {
        setPending(false);
      }
    }
  };

  onSettled(() => {
    void loadSession(true);
  });

  const login = async (
    identifier: string,
    password: string,
  ): Promise<void> => {
    let response: Response;
    try {
      response = await postJson("/api/auth/login", { identifier, password });
    } catch {
      throw new Error(GENERIC_LOGIN_ERROR);
    }
    const body: unknown = await readJson(response);
    if (!response.ok) {
      throw new Error(errorMessage(body, GENERIC_LOGIN_ERROR));
    }
    const next: AuthUser | null = readUser(body);
    if (next === null) {
      throw new Error(GENERIC_LOGIN_ERROR);
    }
    sessionRequest += 1;
    setCurrent(next);
    setPending(false);
    revalidateSocial();
  };

  const signup = async (input: SignupInput): Promise<void> => {
    let response: Response;
    try {
      response = await postJson("/api/auth/signup", {
        displayName: input.displayName,
        username: input.username,
        email: input.email,
        password: input.password,
      });
    } catch {
      throw new Error(GENERIC_SIGNUP_ERROR);
    }
    const body: unknown = await readJson(response);
    if (!response.ok) {
      throw new Error(errorMessage(body, GENERIC_SIGNUP_ERROR));
    }
    const next: AuthUser | null = readUser(body);
    if (next === null) {
      throw new Error(GENERIC_SIGNUP_ERROR);
    }
    sessionRequest += 1;
    setCurrent(next);
    setPending(false);
    revalidateSocial();
  };

  const logout = async (): Promise<void> => {
    let response: Response;
    try {
      response = await postJson("/api/auth/logout", {});
    } catch {
      throw new Error(GENERIC_LOGOUT_ERROR);
    }
    const body: unknown = await readJson(response);
    if (!response.ok) {
      throw new Error(errorMessage(body, GENERIC_LOGOUT_ERROR));
    }
    sessionRequest += 1;
    setCurrent(null);
    setPending(false);
    revalidateSocial();
  };

  const refresh = async (): Promise<void> => {
    await loadSession(false);
  };

  return (
    <AuthContext
      value={{
        user,
        loggedIn,
        pending,
        login,
        signup,
        logout,
        refresh,
      }}
    >
      {props.children}
    </AuthContext>
  );
}

function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === undefined) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return value;
}

export { AuthProvider, useAuth };
