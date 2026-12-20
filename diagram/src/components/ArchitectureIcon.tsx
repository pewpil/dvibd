import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import type { ArchitectureIconKind } from "../lib/architecture/types";
import style from "../styles/components/ArchitectureIcon.module.css";

export interface ArchitectureIconProps {
  /** Which of the six glyph variants to draw. */
  icon: ArchitectureIconKind;
  /** Icon box origin, in the parent's user space. */
  x?: number;
  y?: number;
  /** Icon box size; the glyph is designed for 20. */
  size?: number;
}

/**
 * One 16px line glyph per variant inside a 20 x 20 box, 1.5px `--ink-soft`
 * stroke with round caps and joins. `Unknown` is a rounded square with a
 * question mark, so an unrecognized Mermaid icon is never an empty slot.
 */
const GLYPHS: Record<ArchitectureIconKind, readonly string[]> = {
  cloud: [
    "M6 14.6 H14.2 A2.7 2.7 0 0 0 14.6 9.2 A4.6 4.6 0 0 0 5.6 7.9 A3.4 3.4 0 0 0 6 14.6 Z",
  ],
  database: [
    "M4.5 5.5 C4.5 4.1 7 3 10 3 C13 3 15.5 4.1 15.5 5.5 C15.5 6.9 13 8 10 8 C7 8 4.5 6.9 4.5 5.5 Z",
    "M4.5 5.5 V14.5 C4.5 15.9 7 17 10 17 C13 17 15.5 15.9 15.5 14.5 V5.5",
    "M4.5 10 C4.5 11.4 7 12.5 10 12.5 C13 12.5 15.5 11.4 15.5 10",
  ],
  disk: [
    "M4 4 H13 L16 7 V16 H4 Z",
    "M7 4 V8 H13 V4",
    "M7 11 H13 V16 H7 Z",
  ],
  internet: [
    "M10 3 A7 7 0 1 0 10 17 A7 7 0 1 0 10 3",
    "M3 10 H17",
    "M10 3 C7.4 5.8 7.4 14.2 10 17",
    "M10 3 C12.6 5.8 12.6 14.2 10 17",
  ],
  server: [
    "M4 4.5 H16 V9 H4 Z",
    "M4 11 H16 V15.5 H4 Z",
    "M6.5 6.75 H6.6",
    "M6.5 13.25 H6.6",
  ],
  unknown: [
    "M6 5 H14 A1 1 0 0 1 15 6 V14 A1 1 0 0 1 14 15 H6 A1 1 0 0 1 5 14 V6 A1 1 0 0 1 6 5 Z",
    "M8.2 8.2 A1.8 1.8 0 0 1 11.8 8.8 C11.8 10 10 10.2 10 11.4",
    "M10 13.4 V13.5",
  ],
};

export default function ArchitectureIcon(
  props: ArchitectureIconProps,
): JSX.Element {
  const x = (): number => props.x ?? 0;
  const y = (): number => props.y ?? 0;
  const scale = (): number => (props.size ?? 20) / 20;

  return (
    <g
      id={style.icon}
      data-icon={props.icon}
      aria-hidden="true"
      transform={`translate(${x()} ${y()}) scale(${scale()})`}
    >
      <For each={GLYPHS[props.icon]}>{(d: string) => <path d={d} />}</For>
    </g>
  );
}
