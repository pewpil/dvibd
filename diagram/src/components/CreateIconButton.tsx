import type { JSX } from "@solidjs/web";
import Glyph from "./Glyph";
import style from "../styles/components/CreateIconButton.module.css";

export interface CreateIconButtonProps {
  /** Unique DOM id of the visually hidden planned note. */
  noteId: string;
}

/**
 * The compact create entry in the mobile top bar. It is a planned, disabled
 * control; the planned note is visually hidden because the bar has no room
 * for it, and it stays in the accessibility description.
 */
export default function CreateIconButton(
  props: CreateIconButtonProps,
): JSX.Element {
  return (
    <button
      id={style.createIconButton}
      type="button"
      disabled
      aria-label="New diagram"
      aria-describedby={props.noteId}
    >
      <Glyph name="add" />
      <span id={props.noteId} class={style.srOnly}>
        Diagram creation is planned.
      </span>
    </button>
  );
}
