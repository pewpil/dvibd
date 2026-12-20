import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import type { ErCardinality } from "../lib/er/types";
import type { GraphLineStyle } from "../lib/navigation/types";
import style from "../styles/components/ErEdgeGlyph.module.css";

export interface ErEdgeGlyphProps {
  /** Cardinality touching the glyph's left end. */
  from?: ErCardinality;
  /** Cardinality touching the glyph's right end. */
  to?: ErCardinality;
  line: GraphLineStyle;
  /**
   * True when the row is reversed relative to the stored relationship: the
   * whole glyph is rotated 180 degrees so each marker still touches its own
   * table's field.
   */
  reversed?: boolean;
}

const ANCHOR_LEFT: number = 10;
const ANCHOR_RIGHT: number = 54;
const CENTER_Y: number = 8;

function Tick(props: { x: number }): JSX.Element {
  return <line x1={props.x} y1={3} x2={props.x} y2={13} />;
}

/** One end's marker, drawn outward from its field anchor toward the line. */
function Marker(props: {
  kind: ErCardinality | undefined;
  anchor: number;
  dir: 1 | -1;
}): JSX.Element {
  const behind = (distance: number): number => props.anchor + props.dir * distance;
  const crowFoot = (): string =>
    `M ${behind(8)} ${CENTER_Y} L ${props.anchor} 3 ` +
    `M ${behind(8)} ${CENTER_Y} L ${props.anchor} ${CENTER_Y} ` +
    `M ${behind(8)} ${CENTER_Y} L ${props.anchor} 13`;

  return (
    <Switch>
      <Match when={props.kind === "exactly-one"}>
        <Tick x={props.anchor} />
        <Tick x={behind(4)} />
      </Match>
      <Match when={props.kind === "zero-or-one"}>
        <Tick x={props.anchor} />
        <circle cx={behind(6)} cy={CENTER_Y} r={2.5} />
      </Match>
      <Match when={props.kind === "one-or-more"}>
        <path d={crowFoot()} />
      </Match>
      <Match when={props.kind === "zero-or-more"}>
        <path d={crowFoot()} />
        <circle cx={behind(12)} cy={CENTER_Y} r={2.5} />
      </Match>
    </Switch>
  );
}

/**
 * The ER relationship glyph used by Navigation rows: a short line with the
 * cardinality marker pair at both ends. The row lists the selected table's
 * field on the left, so a reversed row rotates the stored from/to pair rather
 * than redrawing it.
 */
export default function ErEdgeGlyph(props: ErEdgeGlyphProps): JSX.Element {
  return (
    <svg
      id={style.erEdgeGlyph}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 16"
      class={{ [style.dashed]: props.line === "dashed" }}
      aria-hidden="true"
    >
      <g transform={props.reversed ? "rotate(180 32 8)" : undefined}>
        <line
          id={style.edgeLine}
          x1={ANCHOR_LEFT}
          y1={CENTER_Y}
          x2={ANCHOR_RIGHT}
          y2={CENTER_Y}
        />
        <Marker kind={props.from} anchor={ANCHOR_LEFT} dir={1} />
        <Marker kind={props.to} anchor={ANCHOR_RIGHT} dir={-1} />
      </g>
    </svg>
  );
}
