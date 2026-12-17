import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import style from "../styles/components/StatePanel.module.css";

export type StatePanelTone = "noMatches" | "empty";

export interface StatePanelProps {
  tone: StatePanelTone;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * The library's empty and no-matches block. Copy is passed in by the owning
 * surface so it stays verbatim from the design record; the empty tone
 * naturally has no action because no action label is supplied.
 */
export default function StatePanel(props: StatePanelProps): JSX.Element {
  return (
    <section id={style.statePanel} data-tone={props.tone}>
      <h2 id={style.title}>{props.title}</h2>
      <p id={style.body}>{props.body}</p>
      <Show when={props.actionLabel}>
        {(label) => (
          <button
            id={style.action}
            type="button"
            onClick={() => props.onAction?.()}
          >
            {label()}
          </button>
        )}
      </Show>
    </section>
  );
}
