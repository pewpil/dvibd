import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onSettled } from "solid-js";
import { getRequestEvent, isServer } from "@solidjs/web";
import style from "../styles/components/ThemeToggle.module.css";

const THEME_KEY: string = "dvibd-theme";

const THEME_EVENT: string = "dvibd-theme-change";

const iconProps = {
  xmlns: "http://www.w3.org/2000/svg",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "2",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": "true",
} as const;

type Theme = "light" | "dark";

/** System preference, guarded for environments without matchMedia (jsdom). */
function prefersDark(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

/** The dvibd-theme cookie, or undefined when it was never set. */
function readCookieTheme(): Theme | undefined {
  const cookie: string = isServer
    ? (getRequestEvent()?.request.headers.get("cookie") ?? "")
    : document.cookie;
  const match: RegExpMatchArray | null = cookie.match(
    new RegExp(`(?:^|;\\s*)${THEME_KEY}=([^;]+)`),
  );
  const value: string | undefined = match?.[1];
  return value === "dark" || value === "light" ? value : undefined;
}

/**
 * SSR and hydration read the cookie only, so the server markup and the first
 * client render agree. The client then resolves the real theme in onSettled.
 */
function getInitialTheme(): Theme {
  return readCookieTheme() ?? "light";
}

function MoonIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function SunIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

/**
 * Canonical 44x44 glass theme control.
 * Hydrates from the dvibd-theme cookie, resolves localStorage, then the
 * cookie, then the system preference on mount. The resolved theme is applied
 * to the document root, but a system preference is never persisted as an
 * explicit choice: localStorage and the cookie are written only on toggle.
 */
export default function ThemeToggle(): JSX.Element {
  const [theme, setTheme] = createSignal<Theme>(getInitialTheme());
  // False on the client until onSettled has read the real preference, so the
  // first effect pass cannot apply the cookie-only default over it.
  const [resolved, setResolved] = createSignal<boolean>(isServer);

  const next = (): Theme => (theme() === "light" ? "dark" : "light");

  onSettled(() => {
    if (isServer) {
      return;
    }
    const stored: string | null = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") {
      setTheme(stored);
    } else {
      const cookie: Theme | undefined = readCookieTheme();
      if (cookie !== undefined) {
        setTheme(cookie);
      } else if (prefersDark()) {
        setTheme("dark");
      }
    }
    setResolved(true);

    const sync = (event: Event): void => {
      const value: Theme = (event as CustomEvent<Theme>).detail;
      setTheme(value);
    };
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  });

  createEffect(
    () => (resolved() ? theme() : undefined),
    (value: Theme | undefined) => {
      if (isServer || value === undefined) {
        return;
      }
      document.documentElement.setAttribute("data-theme", value);
    },
  );

  const persist = (value: Theme): void => {
    localStorage.setItem(THEME_KEY, value);
    document.cookie = `${THEME_KEY}=${value};path=/;max-age=31536000;samesite=lax`;
  };

  const toggle = (): void => {
    const value: Theme = next();
    const root: HTMLElement = document.documentElement;
    // Crossfade every surface over the 400ms settle duration.
    root.classList.add("theme-fade");
    window.setTimeout(() => root.classList.remove("theme-fade"), 450);
    setTheme(value);
    persist(value);
    window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: value }));
  };

  return (
    <button
      id={style.themeToggle}
      type="button"
      aria-label={`Switch to ${next()} mode`}
      title={`Switch to ${next()} mode`}
      onClick={toggle}
    >
      {theme() === "light" ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
