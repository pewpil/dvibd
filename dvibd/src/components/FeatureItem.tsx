import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import style from "../styles/components/FeatureItem.module.css";

export interface FeatureItemProps {
  glyph: "feed" | "chat" | "presence";
  title: string;
  body: string;
  compact?: boolean;
}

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

function FeedGlyph(): JSX.Element {
  return (
    <svg {...iconProps}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M7 9h10M7 13h7" />
    </svg>
  );
}

function ChatGlyph(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M20 15a3 3 0 0 1-3 3H8l-4 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z" />
    </svg>
  );
}

function PresenceGlyph(): JSX.Element {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function FeatureItem(props: FeatureItemProps): JSX.Element {
  return (
    <li
      id={style.featureItem}
      class={props.compact === true ? style.compact : undefined}
    >
      <span id={style.featureGlyph}>
        <Switch>
          <Match when={props.glyph === "feed"}>
            <FeedGlyph />
          </Match>
          <Match when={props.glyph === "chat"}>
            <ChatGlyph />
          </Match>
          <Match when={props.glyph === "presence"}>
            <PresenceGlyph />
          </Match>
        </Switch>
      </span>
      <div id={style.featureText}>
        <h3>{props.title}</h3>
        <p>{props.body}</p>
      </div>
    </li>
  );
}
