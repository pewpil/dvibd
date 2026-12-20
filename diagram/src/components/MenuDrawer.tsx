import type { JSX } from "@solidjs/web";
import { createEffect } from "solid-js";
import type { DiagramEntry } from "../data/diagrams";
import LibraryPanel, {
  type LibraryDisclosureDefaults,
} from "./LibraryPanel";
import style from "../styles/components/MenuDrawer.module.css";

export interface MenuDrawerProps {
  open: boolean;
  onClose: () => void;
  diagrams: readonly DiagramEntry[];
  /** Marks the row of the diagram currently open in the reader. */
  selectedSlug?: string;
}

/** Mobile drawer defaults: Mermaid open, Routes and UI states expanded. */
const DRAWER_DEFAULTS: LibraryDisclosureDefaults = {
  source: "mermaid",
  category: "Routes and UI states",
};

const DRAWER_PREFIX: string = "drawer";

const FOCUSABLE: string =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Below 60em, the library as a modal drawer over a scrim.
 *
 * The layer stays mounted so the 400ms entrance and 240ms exit can play; it is
 * inert and hidden while closed, which also keeps the closed drawer and its
 * duplicate DOM ids out of the tab order and the accessibility tree on the
 * server-rendered first paint. Escape closes it, Tab is trapped inside, and
 * the page restores focus to the menu button through `onClose`.
 */
export default function MenuDrawer(props: MenuDrawerProps): JSX.Element {
  let drawerElement: HTMLDivElement | undefined;

  const focusableElements = (): readonly HTMLElement[] => {
    if (drawerElement === undefined) {
      return [];
    }
    const nodes: NodeListOf<HTMLElement> =
      drawerElement.querySelectorAll<HTMLElement>(FOCUSABLE);
    return Array.from(nodes);
  };

  createEffect(
    () => props.open,
    (open: boolean): void => {
      if (!open || drawerElement === undefined) {
        return;
      }
      const items: readonly HTMLElement[] = focusableElements();
      const first: HTMLElement | undefined = items[0];
      first?.focus();
    },
  );

  createEffect(
    () => props.open,
    (open: boolean): (() => void) | undefined => {
      if (!open) {
        return undefined;
      }
      const body: HTMLElement = document.body;
      const previous: string = body.style.overflow;
      body.style.overflow = "hidden";
      return (): void => {
        body.style.overflow = previous;
      };
    },
  );

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onClose();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }

    const items: readonly HTMLElement[] = focusableElements();
    if (items.length === 0) {
      event.preventDefault();
      return;
    }

    const first: HTMLElement = items[0];
    const last: HTMLElement = items[items.length - 1];
    const active: Element | null = document.activeElement;

    if (event.shiftKey && (active === first || active === drawerElement)) {
      event.preventDefault();
      last.focus();
      return;
    }
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      id={style.menuLayer}
      class={{ [style.open]: props.open }}
      inert={!props.open}
      aria-hidden={props.open ? undefined : "true"}
    >
      <div
        id={style.scrim}
        aria-hidden="true"
        onClick={() => props.onClose()}
      />
      <div
        id={style.drawer}
        role="dialog"
        aria-modal="true"
        aria-label="Library menu"
        tabindex="-1"
        ref={(element: HTMLDivElement) => {
          drawerElement = element;
        }}
        onKeyDown={handleKeyDown}
      >
        <LibraryPanel
          variant="drawer"
          idPrefix={DRAWER_PREFIX}
          diagrams={props.diagrams}
          defaults={DRAWER_DEFAULTS}
          selectedSlug={props.selectedSlug}
          onDiagramNavigate={props.onClose}
          onClose={props.onClose}
        />
      </div>
    </div>
  );
}
