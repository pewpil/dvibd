import type { JSX } from "@solidjs/web";
import Glyph, { type GlyphName } from "./Glyph";
import style from "../styles/components/CanvasControl.module.css";

export interface CanvasControlProps {
  icon: GlyphName;
  /** The accessible name; the control shows only an icon. */
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Set for disclosure controls such as the Source toggle. */
  expanded?: boolean;
  controls?: string;
  /** Keep `aria-controls` while collapsed, for toggles that always own a region. */
  controlsAlways?: boolean;
  buttonRef?: (element: HTMLButtonElement) => void;
}

/** The 44x44 transparent canvas control shared by the header and toolbar. */
export default function CanvasControl(props: CanvasControlProps): JSX.Element {
  return (
    <button
      id={style.canvasControl}
      type="button"
      aria-label={props.label}
      aria-expanded={
        props.expanded === undefined
          ? undefined
          : props.expanded
            ? "true"
            : "false"
      }
      aria-controls={
        props.expanded || props.controlsAlways ? props.controls : undefined
      }
      disabled={props.disabled ?? false}
      ref={(element: HTMLButtonElement) => props.buttonRef?.(element)}
      onClick={() => props.onClick?.()}
    >
      <Glyph name={props.icon} />
    </button>
  );
}
