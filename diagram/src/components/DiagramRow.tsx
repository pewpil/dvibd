import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import style from "../styles/components/DiagramRow.module.css";

export interface DiagramRowProps {
  title: string;
  typeLabel: string;
  /** A client-side route for a readable diagram; absent keeps the row inert. */
  href?: string;
  selected?: boolean;
  /** Called after a link row activates, e.g. to close the mobile drawer. */
  onNavigate?: () => void;
}

/**
 * One diagram in the library. Only entries the reader can open get a link;
 * the rest stay inert list items with no dead navigation. A link row is a
 * plain anchor: Solid Router intercepts same-origin anchors for client
 * navigation (this router version has no A component).
 */
export default function DiagramRow(props: DiagramRowProps): JSX.Element {
  return (
    <li id={style.diagramRow}>
      <Switch>
        <Match when={props.href}>
          {(href) => (
            <a
              id={style.rowControl}
              class={{ [style.selected]: props.selected }}
              href={href()}
              aria-current={props.selected ? "page" : undefined}
              onClick={() => props.onNavigate?.()}
            >
              <span id={style.title}>{props.title}</span>
              <span id={style.type}>{props.typeLabel}</span>
            </a>
          )}
        </Match>
        <Match when={!props.href}>
          <div
            id={style.rowControl}
            class={{ [style.selected]: props.selected }}
          >
            <span id={style.title}>{props.title}</span>
            <span id={style.type}>{props.typeLabel}</span>
          </div>
        </Match>
      </Switch>
    </li>
  );
}
