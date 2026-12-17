import type { JSX } from "@solidjs/web";
import Glyph from "./Glyph";
import style from "../styles/components/SourceHeading.module.css";

export interface SourceHeadingProps {
  name: string;
  count: number;
  expanded: boolean;
  /** DOM id of the controlled source region. */
  controls: string;
  onToggle: () => void;
}

/** Disclosure header for one diagram source (Mermaid or Archify). */
export default function SourceHeading(props: SourceHeadingProps): JSX.Element {
  return (
    <button
      id={style.sourceHeading}
      type="button"
      aria-expanded={props.expanded ? "true" : "false"}
      aria-controls={props.expanded ? props.controls : undefined}
      onClick={() => props.onToggle()}
    >
      <Glyph name="chevron" />
      <span id={style.name}>{props.name}</span>
      <span id={style.countPill}>{props.count}</span>
    </button>
  );
}
