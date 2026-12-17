import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import style from "../styles/components/BrandMark.module.css";

export interface BrandMarkProps {
  brand: "dvibd" | "social" | "message";
  size?: 40 | 64;
  label?: string;
}

/*
 * Brand constants, not UI tokens (design-system §3.9). They never enter the
 * token layer; the dvibd accent matches the light --accent value.
 */
const BRAND_ACCENT = {
  dvibd: "#6d5dfc",
  social: "#e11d48",
  message: "#0284c7",
} as const;

const GLYPH = "#ffffff";

export default function BrandMark(props: BrandMarkProps): JSX.Element {
  return (
    <svg
      id={style.brandMark}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={props.size ?? 40}
      height={props.size ?? 40}
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
    >
      <rect
        width="64"
        height="64"
        rx="18"
        fill={BRAND_ACCENT[props.brand]}
      />
      <Switch>
        <Match when={props.brand === "dvibd"}>
          <g
            fill="none"
            stroke={GLYPH}
            stroke-width="6"
            stroke-linecap="round"
          >
            <line x1="43" y1="14" x2="43" y2="50" />
            <circle cx="32" cy="39" r="11" />
          </g>
        </Match>
        <Match when={props.brand === "social"}>
          <g stroke={GLYPH} stroke-width="4">
            <line x1="32" y1="32" x2="18" y2="18" />
            <line x1="32" y1="32" x2="46" y2="18" />
            <line x1="32" y1="32" x2="18" y2="46" />
            <line x1="32" y1="32" x2="46" y2="46" />
          </g>
          <circle cx="32" cy="32" r="6" fill={GLYPH} />
          <circle cx="18" cy="18" r="5" fill={GLYPH} />
          <circle cx="46" cy="18" r="5" fill={GLYPH} />
          <circle cx="18" cy="46" r="5" fill={GLYPH} />
          <circle cx="46" cy="46" r="5" fill={GLYPH} />
        </Match>
        <Match when={props.brand === "message"}>
          <rect x="13" y="13" width="38" height="30" rx="9" fill={GLYPH} />
          <path d="M17 43 L9 52 L26 43 Z" fill={GLYPH} />
          <circle cx="23" cy="28" r="3" fill={BRAND_ACCENT.message} />
          <circle cx="32" cy="28" r="3" fill={BRAND_ACCENT.message} />
          <circle cx="41" cy="28" r="3" fill={BRAND_ACCENT.message} />
        </Match>
      </Switch>
    </svg>
  );
}
