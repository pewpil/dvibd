import type { JSX } from "@solidjs/web";
import style from "../styles/components/MessagePreview.module.css";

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

function SearchIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}

function PhoneIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}

function PlusIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function SendIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />
    </svg>
  );
}

function ReceiptIcon(): JSX.Element {
  return (
    <svg {...iconProps}>
      <path d="M2 12l4 4L14 8M12 18l2 2 8-8" />
    </svg>
  );
}

/**
 * A working preview of the message thread: chat header, three bubbles with
 * their meta and read receipt, and the composer. The same real app copy as
 * the design file.
 */
export default function MessagePreview(): JSX.Element {
  return (
    <article
      id={style.messagePreview}
      aria-label="Preview of a message conversation"
    >
      <header id={style.chatHeader}>
        <span id={style.chatAvatar} aria-hidden="true">
          A
        </span>
        <span id={style.chatWho}>
          <strong>Aria Chen</strong>
          <span id={style.chatMeta}>
            <span>@ariachen</span>
            <span id={style.presence}>Online</span>
          </span>
        </span>
        <span id={style.chatActions} aria-hidden="true">
          <span>
            <SearchIcon />
          </span>
          <span>
            <PhoneIcon />
          </span>
        </span>
      </header>
      <div id={style.thread}>
        <p id={style.date}>Today</p>
        <div>
          <p>
            Hey, good to see you on the message app. How is the new layout
            treating you?
          </p>
          <span>10:29 PM</span>
        </div>
        <div class={style.outgoing}>
          <p>
            I noticed that too. I also like that unread counts only show for
            channels I joined.
          </p>
          <span>
            10:29 PM <ReceiptIcon />
          </span>
        </div>
        <div>
          <p>
            Hey, good to see you on the message app. How is the new layout
            treating you?
          </p>
          <span>10:29 PM</span>
        </div>
      </div>
      <div id={style.composerRow}>
        <span aria-hidden="true">
          <PlusIcon />
        </span>
        <span id={style.composerPlaceholder}>Type a message...</span>
        <span id={style.sendButton} aria-hidden="true">
          <SendIcon />
        </span>
      </div>
    </article>
  );
}
