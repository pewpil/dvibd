/**
 * Centre a selected target in the canvas viewport (§19.10).
 *
 * scrollLeft = clamp(centerX * zoom - viewportWidth / 2, 0, scrollWidth - viewportWidth)
 * scrollTop  = clamp(centerY * zoom - viewportHeight / 2, 0, scrollHeight - viewportHeight)
 *
 * When the graph is smaller than the viewport the maximum is at most zero,
 * the clamp is 0, and the canvas CSS margin auto keeps it centred. The scroll
 * is direct, never smooth.
 */
import type { GraphBox } from "./types";

/** The readable subset of a scroll viewport, so the clamp stays pure. */
export interface ScrollViewport {
  scrollLeft: number;
  scrollTop: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
}

export interface ScrollTarget {
  readonly left: number;
  readonly top: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The clamped scroll offsets that centre `box` at `zoom`. */
export function centeredScroll(
  box: GraphBox,
  zoom: number,
  viewport: ScrollViewport,
): ScrollTarget {
  const centerX: number = box.x + box.width / 2;
  const centerY: number = box.y + box.height / 2;
  const maxLeft: number = Math.max(
    0,
    viewport.scrollWidth - viewport.clientWidth,
  );
  const maxTop: number = Math.max(
    0,
    viewport.scrollHeight - viewport.clientHeight,
  );
  return {
    left: clamp(centerX * zoom - viewport.clientWidth / 2, 0, maxLeft),
    top: clamp(centerY * zoom - viewport.clientHeight / 2, 0, maxTop),
  };
}

/** Apply the clamped centre directly to a real viewport. */
export function centerOnViewport(
  viewport: ScrollViewport,
  box: GraphBox,
  zoom: number,
): void {
  const target: ScrollTarget = centeredScroll(box, zoom, viewport);
  viewport.scrollLeft = target.left;
  viewport.scrollTop = target.top;
}
