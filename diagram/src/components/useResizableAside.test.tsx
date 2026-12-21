import { readFileSync } from "node:fs";
import type { JSX } from "@solidjs/web";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  clampAsideWidth,
  DEFAULT_ASIDE_WIDTH,
  MAX_ASIDE_WIDTH,
  maxAsideWidth,
  MIN_ASIDE_WIDTH,
  useResizableAside,
} from "./useResizableAside";

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observed: Element[] = [];
  disconnected: boolean = false;

  constructor(_callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target);
  }

  unobserve(target: Element): void {
    const index: number = this.observed.indexOf(target);
    if (index !== -1) {
      this.observed.splice(index, 1);
    }
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.length = 0;
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  FakeResizeObserver.instances.length = 0;
});

describe("clampAsideWidth", () => {
  test("keeps the requested width between the design bounds", () => {
    expect(clampAsideWidth(DEFAULT_ASIDE_WIDTH, 0)).toBe(280);
    expect(clampAsideWidth(100, 0)).toBe(240);
    expect(clampAsideWidth(600, 0)).toBe(480);
    expect(clampAsideWidth(280, 1000)).toBe(280);
    expect(clampAsideWidth(480, 1000)).toBe(480);
  });

  test("never lets the aside starve the canvas below 320", () => {
    expect(clampAsideWidth(480, 900)).toBe(480);
    expect(clampAsideWidth(480, 700)).toBe(380);
    expect(clampAsideWidth(280, 600)).toBe(280);
    expect(clampAsideWidth(280, 560)).toBe(240);
    expect(clampAsideWidth(280, 540)).toBe(240);
    expect(clampAsideWidth(280, 500)).toBe(240);
  });

  test("never returns below the 240 minimum, even on a tiny stage", () => {
    expect(clampAsideWidth(0, 100)).toBe(240);
    expect(clampAsideWidth(240, 400)).toBe(240);
    expect(clampAsideWidth(480, 1)).toBe(240);
  });

  test("treats an unmeasured stage as the full design maximum", () => {
    expect(maxAsideWidth(0)).toBe(MAX_ASIDE_WIDTH);
    expect(maxAsideWidth(Number.NaN)).toBe(MAX_ASIDE_WIDTH);
    expect(maxAsideWidth(800)).toBe(480);
    expect(maxAsideWidth(650)).toBe(330);
    expect(maxAsideWidth(400)).toBe(MIN_ASIDE_WIDTH);
  });
});

interface HarnessProps {
  /** Toggles the stage element to simulate a Source-view unmount. */
  readonly stageShown?: boolean;
}

function Harness(props: HarnessProps): JSX.Element {
  const aside = useResizableAside();
  return (
    <div>
      <Show when={props.stageShown ?? true}>
        <div ref={aside.stageRef}>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize navigation panel"
            tabindex="0"
            aria-valuemin={MIN_ASIDE_WIDTH}
            aria-valuemax={aside.maxWidth()}
            aria-valuenow={Math.round(aside.width())}
            class={{ resizing: aside.resizing() }}
            onPointerDown={aside.onPointerDown}
            onPointerMove={aside.onPointerMove}
            onPointerUp={aside.onPointerUp}
            onPointerCancel={aside.onPointerCancel}
            onLostPointerCapture={aside.onLostPointerCapture}
            onKeyDown={aside.onKeyDown}
          />
        </div>
      </Show>
      <button type="button" onClick={() => aside.reset()}>
        Reset width
      </button>
    </div>
  );
}

function separatorOf(result: ReturnType<typeof render>): HTMLElement {
  return result.getByRole("separator", { name: "Resize navigation panel" });
}

describe("useResizableAside", () => {
  test("starts at the default width with the unmeasured stage maximum", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);
    expect(separator).toHaveAttribute("aria-valuemin", "240");
    expect(separator).toHaveAttribute("aria-valuemax", "480");
    expect(separator).toHaveAttribute("aria-valuenow", "280");
  });

  test("resizes with the arrow keys, Shift, Home, and End", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);

    fireEvent.keyDown(separator, { key: "ArrowLeft" });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "296");

    fireEvent.keyDown(separator, { key: "ArrowRight" });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "280");

    fireEvent.keyDown(separator, { key: "ArrowLeft", shiftKey: true });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "328");

    fireEvent.keyDown(separator, { key: "Home" });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "240");

    fireEvent.keyDown(separator, { key: "End" });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "480");

    fireEvent.keyDown(separator, { key: "ArrowLeft", shiftKey: true });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "480");
  });

  test("drags with the pointer, clamps, and ends on up or cancel", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);

    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 500, button: 0 });
    flush();
    expect(separator.className).toContain("resizing");
    expect(document.body.style.userSelect).toBe("none");

    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 400 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "380");

    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 1000 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "240");

    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 0 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "480");

    fireEvent.pointerUp(separator, { pointerId: 1, clientX: 0 });
    flush();
    expect(separator.className).not.toContain("resizing");
    expect(document.body.style.userSelect).toBe("");

    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 300 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "480");

    fireEvent.keyDown(separator, { key: "Home" });
    flush();
    fireEvent.pointerDown(separator, { pointerId: 2, clientX: 500, button: 0 });
    fireEvent.pointerMove(separator, { pointerId: 2, clientX: 450 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "290");

    fireEvent.pointerCancel(separator, { pointerId: 2, clientX: 450 });
    flush();
    expect(separator.className).not.toContain("resizing");
    expect(document.body.style.userSelect).toBe("");

    fireEvent.pointerMove(separator, { pointerId: 2, clientX: 300 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "290");
  });

  test("re-clamps to the stage without losing the requested width", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);
    const stage: HTMLElement = separator.parentElement as HTMLElement;
    const stageWidth = (width: number): void => {
      vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
        width,
        height: 400,
        top: 0,
        left: 0,
        right: width,
        bottom: 400,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      window.dispatchEvent(new Event("resize"));
      flush();
    };

    fireEvent.keyDown(separator, { key: "End" });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "480");

    stageWidth(600);
    expect(separator).toHaveAttribute("aria-valuemax", "280");
    expect(separator).toHaveAttribute("aria-valuenow", "280");

    stageWidth(900);
    expect(separator).toHaveAttribute("aria-valuemax", "480");
    expect(separator).toHaveAttribute("aria-valuenow", "480");
  });

  test("restores text selection when the reader unmounts mid-drag", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    fireEvent.pointerDown(separatorOf(result), {
      pointerId: 3,
      clientX: 500,
      button: 0,
    });
    flush();
    expect(document.body.style.userSelect).toBe("none");
    result.unmount();
    expect(document.body.style.userSelect).toBe("");
  });

  test("ends the drag when pointer capture is lost", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);
    fireEvent.pointerDown(separator, { pointerId: 4, clientX: 500, button: 0 });
    fireEvent.pointerMove(separator, { pointerId: 4, clientX: 400 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "380");
    expect(document.body.style.userSelect).toBe("none");

    separator.dispatchEvent(new Event("lostpointercapture"));
    flush();
    expect(separator.className).not.toContain("resizing");
    expect(document.body.style.userSelect).toBe("");

    fireEvent.pointerMove(separator, { pointerId: 4, clientX: 200 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "380");
  });

  test("ends the drag on a pointer released outside when capture fails", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);
    Object.defineProperty(separator, "setPointerCapture", {
      configurable: true,
      value: (): void => {
        throw new DOMException("No active pointer", "NotFoundError");
      },
    });

    fireEvent.pointerDown(separator, { pointerId: 5, clientX: 500, button: 0 });
    flush();
    expect(document.body.style.userSelect).toBe("none");

    fireEvent.pointerMove(document.body, { pointerId: 5, clientX: 400 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "380");

    fireEvent.pointerUp(document.body, { pointerId: 5 });
    flush();
    expect(separator.className).not.toContain("resizing");
    expect(document.body.style.userSelect).toBe("");

    fireEvent.pointerMove(document.body, { pointerId: 5, clientX: 200 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "380");
  });

  test("reset ends an in-flight drag and returns to the default width", () => {
    const result: ReturnType<typeof render> = render(() => <Harness />);
    flush();
    const separator: HTMLElement = separatorOf(result);
    fireEvent.pointerDown(separator, { pointerId: 6, clientX: 500, button: 0 });
    fireEvent.pointerMove(separator, { pointerId: 6, clientX: 400 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "380");
    expect(document.body.style.userSelect).toBe("none");

    fireEvent.click(result.getByRole("button", { name: "Reset width" }));
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "280");
    expect(separator.className).not.toContain("resizing");
    expect(document.body.style.userSelect).toBe("");

    fireEvent.pointerMove(separator, { pointerId: 6, clientX: 300 });
    flush();
    expect(separator).toHaveAttribute("aria-valuenow", "280");
  });

  test("re-attaches the stage observer after a remount and keeps the width", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const [stageShown, setStageShown] = createSignal<boolean>(true);
    const result: ReturnType<typeof render> = render(() => (
      <Harness stageShown={stageShown()} />
    ));
    flush();
    expect(FakeResizeObserver.instances).toHaveLength(1);
    const first: FakeResizeObserver = FakeResizeObserver.instances[0];
    expect(first.observed).toHaveLength(1);

    fireEvent.keyDown(separatorOf(result), { key: "ArrowLeft" });
    flush();
    expect(separatorOf(result)).toHaveAttribute("aria-valuenow", "296");

    setStageShown(false);
    flush();
    setStageShown(true);
    flush();
    expect(first.disconnected).toBe(true);
    expect(FakeResizeObserver.instances).toHaveLength(2);
    const second: FakeResizeObserver = FakeResizeObserver.instances[1];
    expect(second.observed).toHaveLength(1);
    expect(separatorOf(result)).toHaveAttribute("aria-valuenow", "296");
  });
});

describe("resize CSS contract", () => {
  function readStyle(relativePath: string): string {
    return readFileSync(new URL(relativePath, import.meta.url), "utf8");
  }

  test("the aside width follows the stage custom property at 75em", () => {
    const css: string = readStyle(
      "../styles/components/GraphNavigation.module.css",
    );
    expect(css).toMatch(/@media \(min-width: 75em\)/);
    expect(css).toContain("width: var(--navigation-panel-width, 17.5rem)");
  });

  test("the separator is a 75em-only 12px col-resize hit area", () => {
    const css: string = readStyle(
      "../styles/components/DiagramReader.module.css",
    );
    expect(css).toContain("cursor: col-resize");
    expect(css).toContain("touch-action: none");
    expect(css).toContain("margin-inline: -6px");
    expect(css).toMatch(/@media \(min-width: 75em\)[\s\S]*display: block/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none/,
    );
  });
});
