import type { JSX } from "@solidjs/web";
import Glyph from "./Glyph";
import style from "../styles/components/SearchField.module.css";

export interface SearchFieldProps {
  /** Accessible name for the input. */
  label: string;
  placeholder: string;
  value: string;
  onInput: (value: string) => void;
  inputRef?: (element: HTMLInputElement) => void;
}

/** Quiet 44px library filter field with a controlled query. */
export default function SearchField(props: SearchFieldProps): JSX.Element {
  return (
    <search id={style.searchField}>
      <Glyph name="search" />
      <input
        id={style.searchInput}
        ref={(element: HTMLInputElement) => props.inputRef?.(element)}
        type="search"
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.label}
        autocomplete="off"
        spellcheck="false"
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
    </search>
  );
}
