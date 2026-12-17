import type { JSX } from "@solidjs/web";
import BrandMark from "./BrandMark";
import style from "../styles/components/SocialPreview.module.css";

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

function HeartIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z" />
    </svg>
  );
}

function ViewsIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function RepostIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" />
    </svg>
  );
}

function SaveIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function ShareIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13" />
    </svg>
  );
}

function ImageIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="9" cy="9" r="2" />
      <path d="M21 15l-5-5L5 21" />
    </svg>
  );
}

/**
 * A working preview of the social feed: header, composer and one post with
 * its media placeholder. Placeholder media and an initial avatar stand in
 * because no brand photography or user images exist.
 */
export default function SocialPreview(): JSX.Element {
  return (
    <article id={style.socialPreview} aria-label="Preview of the social feed">
      <header id={style.feedHeader}>
        <span id={style.appName}>
          social
          <BrandMark brand="social" size={40} />
        </span>
        <div id={style.tabs} aria-hidden="true">
          <span class={style.tabActive}>Discover</span>
          <span>Following</span>
        </div>
      </header>
      <div id={style.composerRow}>
        <span id={style.avatarInitial} aria-hidden="true">
          A
        </span>
        <span id={style.composerPrompt}>What&apos;s happening?</span>
        <span id={style.postPill} aria-hidden="true">
          Post
        </span>
      </div>
      <div id={style.postArea}>
        <article id={style.postCard}>
          <header id={style.postHeader}>
            <span id={style.postAvatar} aria-hidden="true">
              A
            </span>
            <span id={style.postWho}>
              <strong>Aria Chen</strong>
              <span>@ariachen</span>
            </span>
            <span id={style.postTime}>2h</span>
          </header>
          <p id={style.postBody}>
            Slow social means every post gets room to breathe. No feeds that
            punish you for stepping away.
          </p>
          <ul id={style.postActions}>
            <li>
              <HeartIcon /> 89
            </li>
            <li>
              <ViewsIcon /> 0
            </li>
            <li>
              <RepostIcon /> 12
            </li>
            <li>
              <SaveIcon /> 6
            </li>
            <li>
              <ShareIcon />
            </li>
          </ul>
          <div
            id={style.mediaPlaceholder}
            role="img"
            aria-label="Placeholder for post media"
          >
            <ImageIcon />
            <span id={style.mediaDots} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </div>
        </article>
      </div>
    </article>
  );
}
