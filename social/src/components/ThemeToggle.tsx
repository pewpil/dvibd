import { createEffect, createSignal, onSettled } from "solid-js";
import { getRequestEvent, isServer } from "@solidjs/web";
import style from "../styles/components/ThemeToggle.module.css";

const THEME_KEY = "dvibd-theme";

const THEME_EVENT = "dvibd-theme-change";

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

function getCookieTheme(): Theme {
  const cookie: string = isServer
    ? (getRequestEvent()?.request.headers.get("cookie") ?? "")
    : document.cookie;
  const match: RegExpMatchArray | null = cookie.match(
    new RegExp(`(?:^|;\\s*)${THEME_KEY}=([^;]+)`),
  );
  return match?.[1] === "dark" ? "dark" : "light";
}

function MoonIcon() {
  return (
    <svg {...iconProps}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

interface ThemeToggleProps {
  placement?: "fixed" | "inline";
  hideOnMobile?: boolean;
}

function ThemeToggle(props: ThemeToggleProps) {
  const [theme, setTheme] = createSignal<Theme>(getCookieTheme());

  const next = (): Theme => (theme() === "light" ? "dark" : "light");

  const isFixed = (): boolean => (props.placement ?? "fixed") === "fixed";

  const classes = (): string =>
    [
      isFixed() ? style.fixed : style.inline,
      props.hideOnMobile === true ? style.hideOnMobile : undefined,
    ]
      .filter(Boolean)
      .join(" ");

  onSettled(() => {
    if (isServer) {
      return;
    }
    const stored: string | null = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") {
      setTheme(stored);
    } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      setTheme("dark");
    }

    const sync = (event: Event): void => {
      const value: Theme = (event as CustomEvent<Theme>).detail;
      setTheme(value);
    };
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  });

  createEffect(
    () => theme(),
    (value: Theme) => {
      if (isServer) {
        return;
      }
      document.documentElement.setAttribute("data-theme", value);
      localStorage.setItem(THEME_KEY, value);
      document.cookie = `${THEME_KEY}=${value};path=/;max-age=31536000;samesite=lax`;
    },
  );

  const toggle = (): void => {
    const value: Theme = next();
    setTheme(value);
    window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: value }));
  };

  return (
    <button
      id={isFixed() ? style.themeToggle : style.themeToggleInline}
      class={classes()}
      type="button"
      aria-label={`Switch to ${next()} mode`}
      title={`Switch to ${next()} mode`}
      onClick={toggle}
    >
      {theme() === "light" ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}

export default ThemeToggle;
