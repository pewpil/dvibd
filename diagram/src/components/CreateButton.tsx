import type { JSX } from "@solidjs/web";
import Glyph from "./Glyph";
import style from "../styles/components/CreateButton.module.css";

export interface CreateButtonProps {
  /** Unique DOM id of the visible planned note. */
  noteId: string;
  disabled?: boolean;
}

/**
 * The primary create entry. In this pass it is a planned, disabled control:
 * the create flow does not exist yet, so the button is inert and the visible
 * note explains why. The enabled styling stays for the future flow.
 */
export default function CreateButton(props: CreateButtonProps): JSX.Element {
  return (
    <button
      id={style.createButton}
      type="button"
      disabled={props.disabled ?? true}
      aria-describedby={props.noteId}
    >
      <Glyph name="add" />
      <span id={style.label}>New diagram</span>
    </button>
  );
}
