import type { JSX } from "@solidjs/web";
import Glyph, { type GlyphName } from "./Glyph";
import style from "../styles/components/IconButton.module.css";

export interface IconButtonProps {
  icon: GlyphName;
  label: string;
  onClick?: () => void;
  buttonRef?: (element: HTMLButtonElement) => void;
  /** Present only for disclosure triggers such as the menu button. */
  expanded?: boolean;
  hasPopup?: "dialog";
}

/** A 44x44 paper icon control. The label is the accessible name. */
export default function IconButton(props: IconButtonProps): JSX.Element {
  return (
    <button
      id={style.iconButton}
      type="button"
      aria-label={props.label}
      aria-expanded={
        props.expanded === undefined
          ? undefined
          : props.expanded
            ? "true"
            : "false"
      }
      aria-haspopup={props.hasPopup}
      ref={(element: HTMLButtonElement) => props.buttonRef?.(element)}
      onClick={() => props.onClick?.()}
    >
      <Glyph name={props.icon} />
    </button>
  );
}
