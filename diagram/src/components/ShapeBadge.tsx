import type { JSX } from "@solidjs/web";
import { shapeLabel, type GraphNodeKind } from "../lib/navigation/types";
import style from "../styles/components/ShapeBadge.module.css";

export interface ShapeBadgeProps {
  kind: GraphNodeKind;
}

/**
 * The Navigation panel's shape badge: one small chip naming the node kind
 * (`Process`, `Decision`, `Table`, `Start`, ...). The kind is also its data
 * attribute so a variant can tint it without a second styling system.
 */
export default function ShapeBadge(props: ShapeBadgeProps): JSX.Element {
  return (
    <span id={style.shapeBadge} data-kind={props.kind}>
      {shapeLabel(props.kind)}
    </span>
  );
}
