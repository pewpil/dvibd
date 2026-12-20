import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onSettled } from "solid-js";
import CanvasControl from "./CanvasControl";
import FlowchartView from "./FlowchartView";
import type { FlowLayout } from "../lib/flowchart/types";
import style from "../styles/components/FlowCanvas.module.css";

export interface FlowCanvasProps {
  layout: FlowLayout;
  title: string;
  slug: string;
  zoom: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** Arbitrary zoom target (wheel and pinch), clamped by the owner. */
  onZoom: (next: number) => void;
  onReset: () => void;
  onFit: () => void;
  /** Hands the scroll viewport to the owner so Fit can measure it. */
  viewportRef?: (element: HTMLDivElement) => void;
}

interface PointerPosition {
  readonly x: number;
  readonly y: number;
}

interface DragState {
  readonly x: number;
  readonly y: number;
  readonly left: number;
  readonly top: number;
}

interface PinchState {
  readonly distance: number;
  readonly zoom: number;
}

type ViewportPointerEvent = PointerEvent & {
  readonly currentTarget: HTMLDivElement;
};

type ViewportKeyEvent = KeyboardEvent & {
  readonly currentTarget: HTMLDivElement;
};

const PAN_STEP: number = 32;

/**
 * The pan and zoom viewport plus its floating toolbar. The graph itself is
 * presentational; this component owns only pointer gestures and keyboard
 * navigation, while the zoom value and its clamping stay with the reader so
 * the header Fit control can share them.
 */
export default function FlowCanvas(props: FlowCanvasProps): JSX.Element {
  let viewport: HTMLDivElement | undefined;
  const pointers: Map<number, PointerPosition> = new Map<number, PointerPosition>();
  const [dragging, setDragging] = createSignal<boolean>(false);
  let drag: DragState | null = null;
  let pinch: PinchState | null = null;

  /*
   * The first view is centered across the flow so the entry node of a wide
   * graph is visible instead of an empty top-left corner. The layout is fixed
   * for the lifetime of this canvas; zoom changes keep their own anchor.
   */
  createEffect(
    () => props.layout,
    (current: FlowLayout): void => {
      const element: HTMLDivElement | undefined = viewport;
      if (element === undefined) {
        return;
      }
      element.scrollLeft = Math.max(
        0,
        (current.width - element.clientWidth) / 2,
      );
    },
  );

  onSettled(() => {
    const element: HTMLDivElement | undefined = viewport;
    if (element === undefined) {
      return;
    }
    const handleWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      props.onZoom(props.zoom * (event.deltaY < 0 ? 1.25 : 0.8));
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  });

  const handlePointerDown = (event: ViewportPointerEvent): void => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setDragging(true);
    if (pointers.size === 1) {
      drag = {
        x: event.clientX,
        y: event.clientY,
        left: event.currentTarget.scrollLeft,
        top: event.currentTarget.scrollTop,
      };
      pinch = null;
    } else if (pointers.size === 2) {
      drag = null;
      const positions: PointerPosition[] = Array.from<PointerPosition>(
        pointers.values(),
      );
      pinch = {
        distance: Math.hypot(
          positions[0].x - positions[1].x,
          positions[0].y - positions[1].y,
        ),
        zoom: props.zoom,
      };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ViewportPointerEvent): void => {
    if (!pointers.has(event.pointerId)) {
      return;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size >= 2 && pinch !== null) {
      const positions: PointerPosition[] = Array.from<PointerPosition>(
        pointers.values(),
      );
      const distance: number = Math.hypot(
        positions[0].x - positions[1].x,
        positions[0].y - positions[1].y,
      );
      if (pinch.distance > 0) {
        props.onZoom(pinch.zoom * (distance / pinch.distance));
      }
      return;
    }

    if (drag !== null) {
      event.currentTarget.scrollLeft =
        drag.left - (event.clientX - drag.x);
      event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
    }
  };

  const handlePointerEnd = (event: ViewportPointerEvent): void => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) {
      pinch = null;
    }
    if (pointers.size === 0) {
      drag = null;
      setDragging(false);
    }
  };

  const handleKeyDown = (event: ViewportKeyEvent): void => {
    const element: HTMLDivElement = event.currentTarget;
    switch (event.key) {
      case "ArrowLeft":
        element.scrollLeft -= PAN_STEP;
        event.preventDefault();
        break;
      case "ArrowRight":
        element.scrollLeft += PAN_STEP;
        event.preventDefault();
        break;
      case "ArrowUp":
        element.scrollTop -= PAN_STEP;
        event.preventDefault();
        break;
      case "ArrowDown":
        element.scrollTop += PAN_STEP;
        event.preventDefault();
        break;
      case "+":
      case "=":
        props.onZoomIn();
        event.preventDefault();
        break;
      case "-":
        props.onZoomOut();
        event.preventDefault();
        break;
      case "0":
        props.onReset();
        event.preventDefault();
        break;
      case "f":
      case "F":
        props.onFit();
        event.preventDefault();
        break;
      default:
        break;
    }
  };

  return (
    <div id={style.flowCanvas}>
      <div
        id={style.viewport}
        class={{ [style.grabbing]: dragging() }}
        tabindex="0"
        aria-label={`Flowchart canvas for ${props.title}`}
        ref={(element: HTMLDivElement) => {
          viewport = element;
          props.viewportRef?.(element);
        }}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <div
          id={style.sizer}
          style={{
            width: `${props.layout.width * props.zoom}px`,
            height: `${props.layout.height * props.zoom}px`,
          }}
        >
          <div
            id={style.scaler}
            style={{
              width: `${props.layout.width}px`,
              height: `${props.layout.height}px`,
              transform: `scale(${props.zoom})`,
            }}
          >
            <FlowchartView
              layout={props.layout}
              title={props.title}
              slug={props.slug}
            />
          </div>
        </div>
      </div>
      <div id={style.toolbar} role="toolbar" aria-label="Canvas controls">
        <CanvasControl
          icon="zoom-out"
          label="Zoom out"
          disabled={!props.canZoomOut}
          onClick={props.onZoomOut}
        />
        <span
          id={style.zoomValue}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {Math.round(props.zoom * 100)}%
        </span>
        <CanvasControl
          icon="zoom-in"
          label="Zoom in"
          disabled={!props.canZoomIn}
          onClick={props.onZoomIn}
        />
        <span id={style.toolbarDivider} aria-hidden="true" />
        <CanvasControl icon="fit" label="Fit diagram" onClick={props.onFit} />
      </div>
    </div>
  );
}
