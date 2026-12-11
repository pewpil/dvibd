import {
  createContext,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js";
import {
  fetchSession,
  loginUser,
  logoutUser,
  signupUser,
} from "../lib/chatApi";
import type { AuthUser } from "../types/auth";
import type { JSX } from "@solidjs/web";

export interface SignupInput {
  displayName: string;
  username: string;
  email: string;
  password: string;
}

export interface AuthContextValue {
  user: Accessor<AuthUser | null | undefined>;
  loggedIn: Accessor<boolean | undefined>;
  pending: Accessor<boolean>;
  login(identifier: string, password: string): Promise<void>;
  signup(input: SignupInput): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue>();

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record: Record<string, unknown> = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.username === "string" &&
    typeof record.email === "string"
  );
}

export function AuthProvider(props: ParentProps): JSX.Element {
  const [user, setUser] = createSignal<AuthUser | null | undefined>(undefined);
  const [pending, setPending] = createSignal<boolean>(true);
  let sessionRequest: number = 0;

  const refresh = async (): Promise<void> => {
    sessionRequest += 1;
    const token: number = sessionRequest;
    setPending(true);
    try {
      const next: AuthUser | null = await fetchSession();
      if (token === sessionRequest) {
        setUser(next !== null && isAuthUser(next) ? next : null);
      }
    } catch {
      if (token === sessionRequest) {
        setUser(null);
      }
    } finally {
      if (token === sessionRequest) {
        setPending(false);
      }
    }
  };

  onSettled(() => {
    void refresh();
  });

  const loggedIn = (): boolean | undefined => {
    const current: AuthUser | null | undefined = user();
    if (current === undefined) {
      return undefined;
    }
    return current !== null;
  };

  const login = async (
    identifier: string,
    password: string,
  ): Promise<void> => {
    if (identifier.trim().length === 0) {
      throw new Error("Enter your username or email.");
    }
    if (password.length === 0) {
      throw new Error("Enter your password.");
    }
    const next: AuthUser = await loginUser(identifier, password);
    if (!isAuthUser(next)) {
      throw new Error("Something went wrong.");
    }
    sessionRequest += 1;
    setUser(next);
    setPending(false);
  };

  const signup = async (input: SignupInput): Promise<void> => {
    const displayName: string = input.displayName.trim();
    const username: string = input.username.trim().replace(/^@/, "");
    const email: string = input.email.trim();
    if (displayName.length === 0) {
      throw new Error("Enter a display name.");
    }
    if (!/^[a-z0-9_]{3,30}$/i.test(username)) {
      throw new Error(
        "Username can use letters, numbers, and underscores.",
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid email address.");
    }
    if (input.password.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }
    const next: AuthUser = await signupUser({
      displayName: displayName,
      username: username,
      email: email,
      password: input.password,
    });
    if (!isAuthUser(next)) {
      throw new Error("Something went wrong.");
    }
    sessionRequest += 1;
    setUser(next);
    setPending(false);
  };

  const logout = async (): Promise<void> => {
    await logoutUser();
    sessionRequest += 1;
    setUser(null);
    setPending(false);
  };

  return (
    <AuthContext
      value={{
        user: user,
        loggedIn: loggedIn,
        pending: pending,
        login: login,
        signup: signup,
        logout: logout,
        refresh: refresh,
      }}
    >
      {props.children}
    </AuthContext>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
