import {
  createContext,
  useContext,
  type ParentProps,
} from "solid-js";
import {
  getCurrentUser,
  login as demoLogin,
  logout as demoLogout,
  signup as demoSignup,
  type DemoUser,
} from "../lib/demo";

export interface SignupInput {
  displayName: string;
  username: string;
  email: string;
  password: string;
}

interface AuthContextValue {
  loggedIn(): boolean;
  user(): DemoUser | null;
  login(identifier: string, password: string): Promise<void>;
  signup(input: SignupInput): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue>();

function AuthProvider(props: ParentProps) {
  const loggedIn = (): boolean => getCurrentUser() !== null;

  const user = (): DemoUser | null => getCurrentUser();

  const login = async (identifier: string, password: string): Promise<void> => {
    demoLogin(identifier, password);
  };

  const signup = async (input: SignupInput): Promise<void> => {
    demoSignup(input);
  };

  const logout = async (): Promise<void> => {
    demoLogout();
  };

  const refresh = async (): Promise<void> => {
    // Demo state is synchronous and lives in memory; nothing to refresh.
  };

  return (
    <AuthContext
      value={{ loggedIn, user, login, signup, logout, refresh }}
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
