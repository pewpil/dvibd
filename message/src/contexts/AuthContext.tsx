import {
  createContext,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js";
import { DEMO_ACCOUNT, type DemoAccount } from "../lib/demo";

export interface SignupInput {
  displayName: string;
  username: string;
  email: string;
  password: string;
}

export interface AuthContextValue {
  loggedIn: Accessor<boolean>;
  user: Accessor<DemoAccount | null>;
  login(identifier: string, password: string): Promise<void>;
  signup(input: SignupInput): Promise<void>;
  logout(): Promise<void>;
}

const STORAGE_KEY: string = "message-demo-auth";
const SIGNED_OUT: string = "signed-out";

const AuthContext = createContext<AuthContextValue>();

function delay(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

function isDemoAccount(value: unknown): value is DemoAccount {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record: Record<string, unknown> = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.displayName === "string" &&
    typeof record.username === "string" &&
    typeof record.email === "string" &&
    typeof record.headline === "string" &&
    typeof record.bio === "string" &&
    typeof record.website === "string" &&
    typeof record.avatarUrl === "string"
  );
}

function readStoredAccount(): DemoAccount | null | undefined {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return undefined;
  }
  if (raw === null) {
    return undefined;
  }
  if (raw === SIGNED_OUT) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isDemoAccount(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function storeAccount(account: DemoAccount | null): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      account === null ? SIGNED_OUT : JSON.stringify(account),
    );
  } catch {
    // A demo session still works for this page load without storage.
  }
}

export function AuthProvider(props: ParentProps) {
  const [user, setUser] = createSignal<DemoAccount | null>(DEMO_ACCOUNT);

  onSettled(() => {
    const stored: DemoAccount | null | undefined = readStoredAccount();
    if (stored !== undefined) {
      setUser(stored);
    }
  });

  const loggedIn = (): boolean => user() !== null;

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
    await delay(240);
    setUser(DEMO_ACCOUNT);
    storeAccount(DEMO_ACCOUNT);
  };

  const signup = async (input: SignupInput): Promise<void> => {
    const displayName: string = input.displayName.trim();
    const username: string = input.username.trim().replace(/^@/, "");
    const email: string = input.email.trim();
    if (displayName.length === 0) {
      throw new Error("Enter a display name.");
    }
    if (!/^[a-z0-9._-]{2,30}$/i.test(username)) {
      throw new Error(
        "Username can use letters, numbers, dots, hyphens, and underscores.",
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid email address.");
    }
    if (input.password.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }
    await delay(320);
    const account: DemoAccount = {
      id: `demo-${username.toLowerCase()}`,
      displayName: displayName,
      username: username,
      email: email,
      headline: "",
      bio: "",
      website: "",
      avatarUrl: "/profile-picture.svg",
    };
    setUser(account);
    storeAccount(account);
  };

  const logout = async (): Promise<void> => {
    await delay(140);
    setUser(null);
    storeAccount(null);
  };

  return (
    <AuthContext
      value={{
        loggedIn: loggedIn,
        user: user,
        login: login,
        signup: signup,
        logout: logout,
      }}
    >
      {props.children}
    </AuthContext>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
