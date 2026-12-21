import { createMemo, createSignal, onSettled, type Accessor } from "solid-js";

/** Narrowest persistent Navigation aside (§19.2). */
export const MIN_ASIDE_WIDTH: number = 240;

/** Widest persistent Navigation aside (§19.2). */
export const MAX_ASIDE_WIDTH: number = 480;

/** Width of the aside before the reader resizes it (§19.2). */
export const DEFAULT_ASIDE_WIDTH: number = 280;

/** Canvas width the clamp always tries to keep free (§19.2). */
export const MIN_CANVAS_WIDTH: number = 320;

/** Keyboard resize step; Shift multiplies it by three (§19.11). */
export const ASIDE_KEYBOARD_STEP: number = 16;

/** The separator's pointer event: the handle is a div. */
export type AsidePointerEvent = PointerEvent & {
  readonly currentTarget: HTMLDivElement;
};

/** The separator's keyboard event: the handle is a div. */
export type AsideKeyEvent = KeyboardEvent & {
  readonly currentTarget: HTMLDivElement;
};

/**
 * The widest the aside may be without starving the canvas. An unmeasured
 * stage (SSR, jsdom, first paint) allows the design maximum; a stage narrower
 * than the canvas minimum still allows the aside minimum, per §19.2.
 */
export function maxAsideWidth(stageWidth: number): number {
  if (!(stageWidth > 0)) {
    return MAX_ASIDE_WIDTH;
  }
  return Math.max(
    MIN_ASIDE_WIDTH,
    Math.min(MAX_ASIDE_WIDTH, stageWidth - MIN_CANVAS_WIDTH),
  );
}

/** The effective aside width: requested, clamped to [240, canvas-safe max]. */
export function clampAsideWidth(
  requested: number,
  stageWidth: number,
): number {
  return Math.min(
    maxAsideWidth(stageWidth),
    Math.max(MIN_ASIDE_WIDTH, requested),
  );
}

/** Clamp a requested width to the fixed design range, ignoring the stage. */
export function clampRequestedWidth(requested: number): number {
  return Math.min(MAX_ASIDE_WIDTH, Math.max(MIN_ASIDE_WIDTH, requested));
}

interface AsideDrag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
  readonly element: HTMLDivElement;
}

export interface ResizableAside {
  /** Stage ref: the element that carries `--navigation-panel-width`. */
  readonly stageRef: (element: HTMLDivElement) => void;
  /** Stage teardown: disconnect, end any drag, and forget the element. */
  readonly releaseStage: () => void;
  /** Effective aside width in px. */
  readonly width: Accessor<number>;
  /** Effective maximum for the current stage width. */
  readonly maxWidth: Accessor<number>;
  /** True while a pointer drag is in progress. */
  readonly resizing: Accessor<boolean>;
  readonly onPointerDown: (event: AsidePointerEvent) => void;
  readonly onPointerMove: (event: AsidePointerEvent) => void;
  readonly onPointerUp: (event: AsidePointerEvent) => void;
  readonly onPointerCancel: (event: AsidePointerEvent) => void;
  /** Capture can be lost while the pointer is down; that ends the drag. */
  readonly onLostPointerCapture: () => void;
  readonly onKeyDown: (event: AsideKeyEvent) => void;
  /** Return to the default width for a new reader or slug. */
  readonly reset: () => void;
}

/**
 * Owns the persistent Navigation aside's resizable width (§19.2, §19.5,
 * §19.11): the requested width, the stage measurement that bounds it, pointer
 * capture and drag state on the separator, and the keyboard steps. The reader
 * keeps this state outside its Source switch, so toggling Source keeps the
 * width; a new reader or slug resets it.
 *
 * The drag is not allowed to depend on pointer capture succeeding: window
 * pointer move/up/cancel listeners run for the duration of the drag, so a
 * pointer released outside the 12px handle still ends it. Lost capture and
 * stage teardown end it too, and every end restores the body's text
 * selection.
 */
export function useResizableAside(): ResizableAside {
  const [requested, setRequested] = createSignal<number>(DEFAULT_ASIDE_WIDTH);
  const [stageWidth, setStageWidth] = createSignal<number>(0);
  const [resizing, setResizing] = createSignal<boolean>(false);

  let stageElement: HTMLDivElement | undefined;
  let observer: ResizeObserver | undefined;
  let drag: AsideDrag | null = null;
  let previousUserSelect: string | null = null;

  const width = createMemo<number>((): number =>
    clampAsideWidth(requested(), stageWidth()),
  );

  const maxWidth = createMemo<number>((): number => maxAsideWidth(stageWidth()));

  const measure = (): void => {
    const element: HTMLDivElement | undefined = stageElement;
    if (element === undefined || !element.isConnected) {
      return;
    }
    const measured: number = element.getBoundingClientRect().width;
    setStageWidth(Number.isFinite(measured) && measured > 0 ? measured : 0);
  };

  const applyRequested = (next: number): void => {
    setRequested(clampRequestedWidth(next));
  };

  const suppressSelection = (): void => {
    if (previousUserSelect !== null) {
      return;
    }
    previousUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
  };

  const restoreSelection = (): void => {
    if (previousUserSelect === null) {
      return;
    }
    document.body.style.userSelect = previousUserSelect;
    previousUserSelect = null;
  };

  const handleWindowPointerMove = (event: PointerEvent): void => {
    const current: AsideDrag | null = drag;
    if (current === null || event.pointerId !== current.pointerId) {
      return;
    }
    // Dragging left widens the aside, dragging right narrows it (§19.2).
    applyRequested(current.startWidth + (current.startX - event.clientX));
  };

  const handleWindowPointerEnd = (event: PointerEvent): void => {
    endDrag(event.pointerId);
  };

  const detachWindowDrag = (): void => {
    window.removeEventListener("pointermove", handleWindowPointerMove);
    window.removeEventListener("pointerup", handleWindowPointerEnd);
    window.removeEventListener("pointercancel", handleWindowPointerEnd);
  };

  const attachWindowDrag = (): void => {
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerEnd);
    window.addEventListener("pointercancel", handleWindowPointerEnd);
  };

  /**
   * End the active drag (or the one for `pointerId`, when given) and put the
   * page back the way it was. Safe to call twice: the drag is cleared before
   * capture is released, so a synchronous lost-capture event is a no-op.
   */
  const endDrag = (pointerId: number | null): void => {
    const current: AsideDrag | null = drag;
    if (current === null) {
      return;
    }
    if (pointerId !== null && pointerId !== current.pointerId) {
      return;
    }
    drag = null;
    setResizing(false);
    detachWindowDrag();
    restoreSelection();
    const element: HTMLDivElement = current.element;
    if (
      typeof element.hasPointerCapture === "function" &&
      typeof element.releasePointerCapture === "function" &&
      element.hasPointerCapture(current.pointerId)
    ) {
      try {
        element.releasePointerCapture(current.pointerId);
      } catch {
        // Capture may already be gone; ending the drag is what matters.
      }
    }
  };

  const stageRef = (element: HTMLDivElement): void => {
    if (stageElement === element) {
      return;
    }
    // A new stage means the previous one is gone: end its drag and observer.
    endDrag(null);
    stageElement = element;
    if (observer !== undefined) {
      observer.disconnect();
      observer = undefined;
    }
    /*
     * The ref runs before the element is attached, so measure once the DOM
     * insertion has finished. The observer then keeps the width current.
     */
    queueMicrotask(measure);
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((): void => measure());
      observer.observe(element);
    }
  };

  const releaseStage = (): void => {
    endDrag(null);
    if (observer !== undefined) {
      observer.disconnect();
      observer = undefined;
    }
    stageElement = undefined;
  };

  const onPointerDown = (event: AsidePointerEvent): void => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    const element: HTMLDivElement = event.currentTarget;
    element.focus();
    endDrag(null);
    if (typeof element.setPointerCapture === "function") {
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Capture is an enhancement; the window listeners still end the drag.
      }
    }
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: width(),
      element,
    };
    setResizing(true);
    suppressSelection();
    attachWindowDrag();
  };

  const onPointerMove = (event: AsidePointerEvent): void => {
    const current: AsideDrag | null = drag;
    if (current === null || event.pointerId !== current.pointerId) {
      return;
    }
    applyRequested(current.startWidth + (current.startX - event.clientX));
  };

  const onPointerUp = (event: AsidePointerEvent): void => {
    endDrag(event.pointerId);
  };

  const onPointerCancel = (event: AsidePointerEvent): void => {
    endDrag(event.pointerId);
  };

  const onLostPointerCapture = (): void => {
    const current: AsideDrag | null = drag;
    if (current !== null) {
      endDrag(current.pointerId);
    }
  };

  const onKeyDown = (event: AsideKeyEvent): void => {
    const step: number = event.shiftKey
      ? ASIDE_KEYBOARD_STEP * 3
      : ASIDE_KEYBOARD_STEP;
    switch (event.key) {
      case "ArrowLeft":
        applyRequested(width() + step);
        event.preventDefault();
        break;
      case "ArrowRight":
        applyRequested(width() - step);
        event.preventDefault();
        break;
      case "Home":
        applyRequested(MIN_ASIDE_WIDTH);
        event.preventDefault();
        break;
      case "End":
        applyRequested(maxWidth());
        event.preventDefault();
        break;
      default:
        break;
    }
  };

  const reset = (): void => {
    endDrag(null);
    setRequested(DEFAULT_ASIDE_WIDTH);
  };

  onSettled(() => {
    window.addEventListener("resize", measure);
    return (): void => {
      // Disposal runs in an owned cleanup scope: no signal writes here.
      window.removeEventListener("resize", measure);
      detachWindowDrag();
      drag = null;
      restoreSelection();
      if (observer !== undefined) {
        observer.disconnect();
        observer = undefined;
      }
      stageElement = undefined;
    };
  });

  return {
    stageRef,
    releaseStage,
    width,
    maxWidth,
    resizing,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
    onKeyDown,
    reset,
  };
}
