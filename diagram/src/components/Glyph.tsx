import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import style from "../styles/components/Glyph.module.css";

export type GlyphName =
  | "menu"
  | "close"
  | "add"
  | "search"
  | "chevron"
  | "sun"
  | "moon"
  | "zoom-in"
  | "zoom-out"
  | "fit"
  | "source"
  | "navigation"
  | "travel-in"
  | "travel-out"
  | "travel-self";

export interface GlyphProps {
  name: GlyphName;
}

/**
 * The menu's inline icon set, drawn on the shared 24 unit grid with round caps
 * and joins. Size and colour come from the owning component through
 * `currentColor` and its own `& > svg` rule.
 */
export default function Glyph(props: GlyphProps): JSX.Element {
  return (
    <svg
      id={style.glyph}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <Switch>
        <Match when={props.name === "menu"}>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </Match>
        <Match when={props.name === "close"}>
          <path d="M6 6l12 12M18 6L6 18" />
        </Match>
        <Match when={props.name === "add"}>
          <path d="M12 5v14M5 12h14" />
        </Match>
        <Match when={props.name === "search"}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </Match>
        <Match when={props.name === "chevron"}>
          <path d="M9 6l6 6-6 6" />
        </Match>
        <Match when={props.name === "sun"}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </Match>
        <Match when={props.name === "moon"}>
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </Match>
        <Match when={props.name === "zoom-in"}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5M11 8v6M8 11h6" />
        </Match>
        <Match when={props.name === "zoom-out"}>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5M8 11h6" />
        </Match>
        <Match when={props.name === "fit"}>
          <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
        </Match>
        <Match when={props.name === "source"}>
          <path d="M9 6l-5 6 5 6M15 6l5 6-5 6" />
        </Match>
        <Match when={props.name === "navigation"}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M15 4v16M7 9l3 3-3 3" />
        </Match>
        <Match when={props.name === "travel-out"}>
          <path d="M4 12h14M13 7l5 5-5 5" />
        </Match>
        <Match when={props.name === "travel-in"}>
          <path d="M20 12H6M11 7l-5 5 5 5" />
        </Match>
        <Match when={props.name === "travel-self"}>
          <path d="M8 16a4 4 0 0 1 0-8h8a4 4 0 0 1 0 8h-1M14 13l3 3-3 3" />
        </Match>
      </Switch>
    </svg>
  );
}
