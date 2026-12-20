import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";
import { DIAGRAMS } from "../data/diagrams";
import LibraryPanel, {
  type LibraryDisclosureDefaults,
} from "./LibraryPanel";
import MenuDrawer from "./MenuDrawer";
import MobileTopBar from "./MobileTopBar";
import style from "../styles/components/DiagramWorkspace.module.css";

export interface DiagramWorkspaceProps {
  /** The reader area: the menu welcome or a diagram reader. */
  reader: JSX.Element;
  /** Marks the library row of the diagram currently open. */
  selectedSlug?: string;
}

/** Desktop library defaults: Mermaid open, Architecture and delivery expanded. */
const SIDEBAR_DEFAULTS: LibraryDisclosureDefaults = {
  source: "mermaid",
  category: "Architecture and delivery",
};

const CREATE_NOTE_MOBILE: string = "create-planned-note-mobile";

/**
 * The shared reader workspace: library sidebar on desktop, top bar and
 * drawer on mobile, and one reader slot. Both the menu route and the reader
 * route compose it so the shell stays identical across them.
 */
export default function DiagramWorkspace(
  props: DiagramWorkspaceProps,
): JSX.Element {
  const [drawerOpen, setDrawerOpen] = createSignal<boolean>(false);
  let menuButton: HTMLButtonElement | undefined;

  const openDrawer = (): void => {
    setDrawerOpen(true);
  };

  const closeDrawer = (): void => {
    setDrawerOpen(false);
    menuButton?.focus();
  };

  const toggleDrawer = (): void => {
    if (drawerOpen()) {
      closeDrawer();
    } else {
      openDrawer();
    }
  };

  return (
    <div id={style.workspace}>
      <LibraryPanel
        variant="sidebar"
        idPrefix="sidebar"
        diagrams={DIAGRAMS}
        defaults={SIDEBAR_DEFAULTS}
        selectedSlug={props.selectedSlug}
      />
      <MobileTopBar
        menuOpen={drawerOpen()}
        onMenu={toggleDrawer}
        menuButtonRef={(element: HTMLButtonElement) => {
          menuButton = element;
        }}
        createNoteId={CREATE_NOTE_MOBILE}
      />
      {props.reader}
      <MenuDrawer
        open={drawerOpen()}
        onClose={closeDrawer}
        diagrams={DIAGRAMS}
        selectedSlug={props.selectedSlug}
      />
    </div>
  );
}
