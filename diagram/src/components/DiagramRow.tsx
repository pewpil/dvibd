import type { JSX } from "@solidjs/web";
import style from "../styles/components/DiagramRow.module.css";

export interface DiagramRowProps {
  title: string;
  typeLabel: string;
}

/**
 * One diagram in the library. The reader route is planned and not designed,
 * so the row is a plain list item: no link, no click handler, no fake
 * navigation. Its module already carries the hover, selected and focus
 * variants for when the reader exists.
 */
export default function DiagramRow(props: DiagramRowProps): JSX.Element {
  return (
    <li id={style.diagramRow}>
      <p id={style.title}>{props.title}</p>
      <p id={style.type}>{props.typeLabel}</p>
    </li>
  );
}
