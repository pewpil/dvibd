import type { JSX } from "@solidjs/web";
import BrandLockup from "./BrandLockup";
import CreateIconButton from "./CreateIconButton";
import IconButton from "./IconButton";
import ThemeToggle from "./ThemeToggle";
import style from "../styles/components/MobileTopBar.module.css";

export interface MobileTopBarProps {
  menuOpen: boolean;
  onMenu: () => void;
  menuButtonRef?: (element: HTMLButtonElement) => void;
  /** Unique DOM id of the visually hidden planned create note. */
  createNoteId: string;
}

/** Below 60em: the compact glass bar above the reader. */
export default function MobileTopBar(props: MobileTopBarProps): JSX.Element {
  return (
    <header id={style.topBar}>
      <IconButton
        icon="menu"
        label={props.menuOpen ? "Close menu" : "Open menu"}
        expanded={props.menuOpen}
        hasPopup="dialog"
        buttonRef={props.menuButtonRef}
        onClick={() => props.onMenu()}
      />
      <BrandLockup grow />
      <CreateIconButton noteId={props.createNoteId} />
      <ThemeToggle />
    </header>
  );
}
