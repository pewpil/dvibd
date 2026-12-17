import type { JSX } from "@solidjs/web";
import Glyph from "./Glyph";
import style from "../styles/components/CategoryHeader.module.css";

export interface CategoryHeaderProps {
  name: string;
  count: number;
  expanded: boolean;
  /** DOM id of the controlled category region. */
  controls: string;
  onToggle: () => void;
}

/** Disclosure header for one Mermaid manifest category. */
export default function CategoryHeader(
  props: CategoryHeaderProps,
): JSX.Element {
  return (
    <button
      id={style.categoryHeader}
      type="button"
      aria-expanded={props.expanded ? "true" : "false"}
      aria-controls={props.expanded ? props.controls : undefined}
      onClick={() => props.onToggle()}
    >
      <Glyph name="chevron" />
      <span id={style.name}>{props.name}</span>
      <span id={style.count}>{props.count}</span>
    </button>
  );
}
