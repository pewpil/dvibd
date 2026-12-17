import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";
import LibraryPanel, {
  type LibraryDisclosureDefaults,
} from "../../components/LibraryPanel";
import MenuDrawer from "../../components/MenuDrawer";
import MobileTopBar from "../../components/MobileTopBar";
import Reader from "../../components/Reader";
import { DIAGRAMS } from "../../data/diagrams";
import style from "../../styles/pages/(gui)/index.module.css";

/** Desktop library defaults: Mermaid open, Architecture and delivery expanded. */
const SIDEBAR_DEFAULTS: LibraryDisclosureDefaults = {
  source: "mermaid",
  category: "Architecture and delivery",
};

const CREATE_NOTE_MOBILE: string = "create-planned-note-mobile";

export default function DiagramMenu(): JSX.Element {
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
    <div id={style.menu}>
      <LibraryPanel
        variant="sidebar"
        idPrefix="sidebar"
        diagrams={DIAGRAMS}
        defaults={SIDEBAR_DEFAULTS}
      />
      <MobileTopBar
        menuOpen={drawerOpen()}
        onMenu={toggleDrawer}
        menuButtonRef={(element: HTMLButtonElement) => {
          menuButton = element;
        }}
        createNoteId={CREATE_NOTE_MOBILE}
      />
      <Reader />
      <MenuDrawer
        open={drawerOpen()}
        onClose={closeDrawer}
        diagrams={DIAGRAMS}
      />
    </div>
  );
}
