import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import CanvasControl from "./CanvasControl";
import style from "../styles/components/ReaderHeader.module.css";

export interface ReaderHeaderProps {
  title: string;
  typeLabel: string;
  /** Desktop-only source path; omitted for entries with no local Mermaid file. */
  sourcePath?: string;
  sourceOpen: boolean;
  sourceEnabled: boolean;
  fitEnabled: boolean;
  onToggleSource?: () => void;
  onFit?: () => void;
  /** DOM id of the source region controlled by the Source toggle. */
  sourceRegionId: string;
  sourceButtonRef?: (element: HTMLButtonElement) => void;
  /** True when the current graph has a Navigation panel below 75em. */
  navigationEnabled?: boolean;
  navigationOpen?: boolean;
  onToggleNavigation?: () => void;
  /** DOM id of the drawer dialog controlled by the navigation toggle. */
  navigationRegionId?: string;
  navigationButtonRef?: (element: HTMLButtonElement) => void;
}

/**
 * The reader's data-bound header. It stays visible across the loading, error,
 * unsupported, unavailable, and source views; only Not found omits it.
 * Below 60em it collapses to one truncated title line, the chips, and the
 * Source control.
 */
export default function ReaderHeader(props: ReaderHeaderProps): JSX.Element {
  return (
    <header id={style.readerHeader}>
      <div id={style.titleBlock}>
        <h1 id={style.title}>{props.title}</h1>
        <div id={style.meta}>
          <span id={style.typeChip}>{props.typeLabel}</span>
          <Show when={props.sourcePath}>
            {(path) => <span id={style.sourcePath}>{path()}</span>}
          </Show>
        </div>
      </div>
      <div id={style.headerActions}>
        <Show when={props.navigationEnabled}>
          <span id={style.navigationToggle}>
            <CanvasControl
              icon="navigation"
              label={props.navigationOpen ? "Hide navigation" : "Show navigation"}
              expanded={props.navigationOpen ?? false}
              controls={props.navigationRegionId}
              controlsAlways={true}
              onClick={props.onToggleNavigation}
              buttonRef={props.navigationButtonRef}
            />
          </span>
        </Show>
        <CanvasControl
          icon="source"
          label={props.sourceOpen ? "Hide source" : "Show source"}
          expanded={props.sourceOpen}
          controls={props.sourceRegionId}
          disabled={!props.sourceEnabled}
          onClick={props.onToggleSource}
          buttonRef={props.sourceButtonRef}
        />
        <CanvasControl
          icon="fit"
          label="Fit diagram"
          disabled={!props.fitEnabled}
          onClick={props.onFit}
        />
      </div>
    </header>
  );
}
