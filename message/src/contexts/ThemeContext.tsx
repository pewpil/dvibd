import {
  createContext,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
} from "solid-js";
import type { JSX } from "@solidjs/web";

export type ThemeName = "light" | "dark";

export const THEME_KEY: string = "dvibd-theme";
export const THEME_ROOT_ID: string = "app";

export interface ThemeContextValue {
  theme: Accessor<ThemeName>;
  ready: Accessor<boolean>;
  toggleTheme(): void;
}

const ThemeContext = createContext<ThemeContextValue>();

function isThemeName(value: string | null): value is ThemeName {
  return value === "light" || value === "dark";
}

function readSystemTheme(): ThemeName {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function readStoredTheme(): ThemeName | null {
  try {
    const stored: string | null = window.localStorage.getItem(THEME_KEY);
    return isThemeName(stored) ? stored : null;
  } catch {
    return null;
  }
}

function applyTheme(next: ThemeName): void {
  document.getElementById(THEME_ROOT_ID)?.setAttribute("data-theme", next);
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage can be unavailable; the attribute still applies this session.
  }
  document.cookie = `${THEME_KEY}=${next};path=/;max-age=31536000;samesite=lax`;
}

export function ThemeProvider(props: {
  initialTheme: ThemeName;
  children: JSX.Element;
}): JSX.Element {
  const [theme, setTheme] = createSignal<ThemeName>(props.initialTheme);
  const [ready, setReady] = createSignal<boolean>(false);

  onSettled(() => {
    const resolved: ThemeName = readStoredTheme() ?? readSystemTheme();
    setTheme(resolved);
    applyTheme(resolved);
    setReady(true);
  });

  const toggleTheme = (): void => {
    const next: ThemeName = theme() === "light" ? "dark" : "light";
    setTheme(next);
    applyTheme(next);
  };

  return (
    <ThemeContext
      value={{ theme: theme, ready: ready, toggleTheme: toggleTheme }}
    >
      {props.children}
    </ThemeContext>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}