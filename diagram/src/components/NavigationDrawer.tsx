import type { JSX } from "@solidjs/web";
import { createEffect } from "solid-js";
import type { GraphSelection, GraphViewModel } from "../lib/navigation/types";
import CanvasControl from "./CanvasControl";
import GraphNavigation from "./GraphNavigation";
import style from "../styles/components/NavigationDrawer.module.css";

/** Namespaces the reader's navigation panel ids across aside and drawer. */
export const NAVIGATION_PREFIX: string = "reader-navigation";

/** The dialog id the header toggle points at with `aria-controls`. */
export const NAVIGATION_DRAWER_ID: string = `${NAVIGATION_PREFIX}-dialog`;

export interface NavigationDrawerProps {
  open: boolean;
  model: GraphViewModel;
  selection: GraphSelection;
  onActivateNode: (id: string) => void;
  onActivateEdge: (id: string) => void;
  onActivateConnectionNode: (id: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onClear: () => void;
  onClose: () => void;
}

const FOCUSABLE: string =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])';

/**
 * Below 75em the Navigation panel opens as a right-side modal drawer over a
 * scrim (§19.2, §19.11). It reuses the MenuDrawer mechanics: the layer stays
 * mounted for the entrance and exit, it is inert and hidden while closed,
 * Escape closes it, Tab is trapped inside, the body scroll is locked, and the
 * caller returns focus to the header toggle through `onClose`.
 */
export default function NavigationDrawer(
  props: NavigationDrawerProps,
): JSX.Element {
  let drawerElement: HTMLDivElement | undefined;

  const focusableElements = (): readonly HTMLElement[] => {
    if (drawerElement === undefined) {
      return [];
    }
    const nodes: NodeListOf<HTMLElement> =
      drawerElement.querySelectorAll<HTMLElement>(FOCUSABLE);
    // Rows inside a collapsed disclosure are not keyboard reachable, but its
    // summary is.
    return Array.from(nodes).filter((element: HTMLElement): boolean => {
      const closed: Element | null = element.closest("details:not([open])");
      return closed === null || element.parentElement === closed;
    });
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
      id={style.navigationLayer}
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
        id={NAVIGATION_DRAWER_ID}
        class={style.navigationDrawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${NAVIGATION_PREFIX}-drawer-heading`}
        tabindex="-1"
        ref={(element: HTMLDivElement) => {
          drawerElement = element;
        }}
        onKeyDown={handleKeyDown}
      >
        <div id={style.drawerBar}>
          <CanvasControl
            icon="close"
            label="Close navigation"
            onClick={props.onClose}
          />
        </div>
        <GraphNavigation
          model={props.model}
          selection={props.selection}
          idPrefix={`${NAVIGATION_PREFIX}-drawer`}
          variant="drawer"
          onActivateNode={props.onActivateNode}
          onActivateEdge={props.onActivateEdge}
          onActivateConnectionNode={props.onActivateConnectionNode}
          canGoBack={props.canGoBack}
          canGoForward={props.canGoForward}
          onBack={props.onBack}
          onForward={props.onForward}
          onClear={props.onClear}
        />
      </div>
    </div>
  );
}
