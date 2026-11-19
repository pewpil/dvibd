import {
  createContext,
  createSignal,
  onMount,
  useContext,
  type ParentProps,
} from "solid-js";
import type { User } from "../../../generated/browser.mts";

export type Session = Omit<
  User,
  "passwordHash" | "refreshTokens" | "createdAt"
> & {
  createdAt: string;
  accessToken: string;
};

interface RefreshResponse {
  accessToken: string;
}

type MeResponse = Omit<
  User,
  "passwordHash" | "refreshTokens" | "createdAt"
> & {
  createdAt: string;
};

interface AuthContextValue {
  session(): Session | null;
  setSession(session: Session): void;
  logout(): void;
}

const AuthContext = createContext<AuthContextValue>();

function wait(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    setTimeout(resolve, milliseconds);
  });
}

async function requestRefresh(): Promise<Response> {
  const first = await fetch("/api/auth/refresh", {
    method: "POST",
    credentials: "same-origin",
  });
  if (first.status !== 401) {
    return first;
  }
  await wait(400);
  return fetch("/api/auth/refresh", {
    method: "POST",
    credentials: "same-origin",
  });
}

function AuthProvider(props: ParentProps) {
  const [session, setSessionSignal] = createSignal<Session | null>(null);

  const setSession = (next: Session): void => {
    setSessionSignal(next);
  };

  const clearSession = (): void => {
    setSessionSignal(null);
  };

  const logout = (): void => {
    fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    }).catch(() => {});
    clearSession();
  };

  onMount((): void => {
    localStorage.removeItem("dvibd.session");

    const restore = async (): Promise<void> => {
      const refreshed = await requestRefresh();
      if (!refreshed.ok) {
        return;
      }

      const { accessToken } = (await refreshed.json()) as RefreshResponse;

      const me = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!me.ok) {
        return;
      }

      const user = (await me.json()) as MeResponse;
      setSession({ ...user, accessToken });
    };

    restore().catch(() => {
      clearSession();
    });
  });

  return (
    <AuthContext.Provider value={{ session, setSession, logout }}>
      {props.children}
    </AuthContext.Provider>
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
