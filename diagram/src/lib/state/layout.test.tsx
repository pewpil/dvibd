import { describe, expect, test } from "vitest";
import { layoutState } from "./layout";
import type {
  StateBounds,
  StateLayout,
  StatePositionedLabel,
  StatePositionedMarker,
  StatePositionedNode,
  StatePositionedNote,
  StatePositionedTransition,
} from "./layout";
import { DEFAULT_STATE_METRICS } from "./metrics";
import type { StateMetrics } from "./metrics";
import { parseMermaidState } from "./parse-mermaid";
import type { StateDocument, StateEndpoint, StateParseResult } from "./types";

const SOURCE: string = [
  "---",
  "title: Message conversation SSE stream lifecycle",
  "---",
  "stateDiagram-v2",
  "  [*] --> SessionGuard",
  '  state "Current user guard via signed message_session cookie" as SessionGuard',
  '  state "401 no-store Sign in required" as Unauthorized401',
  '  state "ID parameter validation" as IdGuard',
  '  state "200 SSE response open" as SseOpen',
  '  state "Streaming active with ready frame sent" as Streaming',
  '  state "2 second poll timer fires" as PollTick',
  '  state "Emit message frames" as MessageFrames',
  '  state "Poll reschedule" as PollReschedule',
  '  state "Closed after 25 second lifetime" as ClosedLifetime',
  "  SessionGuard --> Unauthorized401: currentUser returns null",
  "  SessionGuard --> IdGuard: signed-in AuthUser found",
  "  IdGuard --> SseOpen: valid conversation id",
  "  SseOpen --> Streaming: enqueue ready frame and start stream timers",
  "  note right of SseOpen",
  "    Status 200 with content-type text/event-stream",
  "    cache-control no-cache, no-transform",
  "  end note",
  "  note right of Streaming: Stream start sends event ready with empty JSON object",
  "  Streaming --> PollTick: 2 second poll timer fires",
  "  PollTick --> MessageFrames: stream is open",
  "  MessageFrames --> PollReschedule: enqueue message frame per DTO",
  "  PollReschedule --> Streaming: stream still open, schedule next 2 second poll",
  "  Streaming --> ClosedLifetime: 25 second lifetime timer fires",
  "  ClosedLifetime --> [*]",
].join("\n");

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function documentOf(source: string): StateDocument {
  const result: StateParseResult = parseMermaidState(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function layoutOf(
  source: string,
  metrics: StateMetrics = DEFAULT_STATE_METRICS,
): StateLayout {
  return layoutState(documentOf(source), metrics);
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function expectNoOverlap(boxes: readonly (Box & { readonly id: string })[]): void {
  for (let i: number = 0; i < boxes.length; i += 1) {
    for (let j: number = i + 1; j < boxes.length; j += 1) {
      if (overlaps(boxes[i], boxes[j])) {
        throw new Error(`Boxes overlap: ${boxes[i].id} and ${boxes[j].id}`);
      }
    }
  }
}

function nodeBoxes(layout: StateLayout): readonly (Box & { readonly id: string })[] {
  return [
    ...layout.states.map((state: StatePositionedNode) => ({
      id: `state:${state.id}`,
      x: state.x,
      y: state.y,
      width: state.width,
      height: state.height,
    })),
    ...layout.markers.map((marker: StatePositionedMarker) => ({
      id: `marker:${marker.id}`,
      x: marker.x,
      y: marker.y,
      width: marker.width,
      height: marker.height,
    })),
  ];
}

function labelBoxes(
  layout: StateLayout,
): readonly (Box & { readonly id: string })[] {
  return layout.transitions.flatMap(
    (transition: StatePositionedTransition, index: number) => {
      const label: StatePositionedLabel | null = transition.label;
      return label === null
        ? []
        : [
            {
              id: `label:${index}`,
              x: label.x,
              y: label.y,
              width: label.width,
              height: label.height,
            },
          ];
    },
  );
}

function noteBoxes(
  layout: StateLayout,
): readonly (Box & { readonly id: string })[] {
  return layout.notes.map((note: StatePositionedNote) => ({
    id: `note:${note.id}`,
    x: note.x,
    y: note.y,
    width: note.width,
    height: note.height,
  }));
}

function expectFinite(value: unknown): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value)).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      expectFinite(entry);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const entry of Object.values(value)) {
      expectFinite(entry);
    }
  }
}

function expectInsideCanvas(layout: StateLayout): void {
  const boxes: readonly Box[] = [
    ...nodeBoxes(layout),
    ...labelBoxes(layout),
    ...noteBoxes(layout),
  ];
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(layout.width + 1e-6);
    expect(box.y + box.height).toBeLessThanOrEqual(layout.height + 1e-6);
  }
}

type ShapeKind = "rectangle" | "choice" | "circle";

interface ShapeBox extends Box {
  readonly kind: ShapeKind;
}

function shapeOf(
  layout: StateLayout,
  endpoint: StateEndpoint,
): ShapeBox | null {
  if (endpoint.kind === "state") {
    const state: StatePositionedNode | undefined = layout.states.find(
      (candidate: StatePositionedNode): boolean => candidate.id === endpoint.id,
    );
    if (state === undefined) {
      return null;
    }
    return {
      kind: state.kind === "choice" ? "choice" : "rectangle",
      x: state.x,
      y: state.y,
      width: state.width,
      height: state.height,
    };
  }
  const marker: StatePositionedMarker | undefined = layout.markers.find(
    (candidate: StatePositionedMarker): boolean => candidate.id === endpoint.id,
  );
  if (marker === undefined) {
    return null;
  }
  return {
    kind: "circle",
    x: marker.x,
    y: marker.y,
    width: marker.width,
    height: marker.height,
  };
}

const ATTACH_TOLERANCE: number = 0.75;

function onBoundary(point: { readonly x: number; readonly y: number }, shape: ShapeBox): boolean {
  const cx: number = shape.x + shape.width / 2;
  const cy: number = shape.y + shape.height / 2;
  if (shape.kind === "circle") {
    const radius: number = Math.min(shape.width, shape.height) / 2;
    return (
      Math.abs(Math.hypot(point.x - cx, point.y - cy) - radius) <=
      ATTACH_TOLERANCE
    );
  }
  if (shape.kind === "choice") {
    const hw: number = Math.max(0.001, shape.width / 2);
    const hh: number = Math.max(0.001, shape.height / 2);
    return (
      Math.abs(Math.abs(point.x - cx) / hw + Math.abs(point.y - cy) / hh - 1) <=
      0.05
    );
  }
  const eps: number = ATTACH_TOLERANCE;
  const insideX: boolean =
    point.x >= shape.x - eps && point.x <= shape.x + shape.width + eps;
  const insideY: boolean =
    point.y >= shape.y - eps && point.y <= shape.y + shape.height + eps;
  const onSide: boolean =
    Math.abs(point.x - shape.x) <= eps ||
    Math.abs(point.x - (shape.x + shape.width)) <= eps ||
    Math.abs(point.y - shape.y) <= eps ||
    Math.abs(point.y - (shape.y + shape.height)) <= eps;
  return insideX && insideY && onSide;
}

describe("layoutState", () => {
  test("is deterministic for the same document and metrics", () => {
    const document: StateDocument = documentOf(SOURCE);
    const first: StateLayout = layoutState(document);
    const second: StateLayout = layoutState(document);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  test("keeps every coordinate finite and every element inside the canvas", () => {
    const layout: StateLayout = layoutOf(SOURCE);
    expectFinite(layout);
    expectInsideCanvas(layout);
    expect(layout.states).toHaveLength(9);
    expect(layout.markers).toHaveLength(2);
    expect(layout.transitions).toHaveLength(11);
    expect(layout.notes).toHaveLength(2);
  });

  test("never overlaps states or markers", () => {
    expectNoOverlap(nodeBoxes(layoutOf(SOURCE)));
  });

  test("keeps transition labels off states and markers", () => {
    const layout: StateLayout = layoutOf(SOURCE);
    expectNoOverlap([...nodeBoxes(layout), ...labelBoxes(layout)]);
  });

  test("places notes without overlapping states, labels or notes", () => {
    const layout: StateLayout = layoutOf(SOURCE);
    expectNoOverlap([
      ...nodeBoxes(layout),
      ...labelBoxes(layout),
      ...noteBoxes(layout),
    ]);
  });

  test("keeps a left note on the left when the target has room", () => {
    const layout: StateLayout = layoutOf(
      [
        "stateDiagram-v2",
        "  A --> B",
        "  A --> C",
        "  B --> D",
        "  C --> D",
        "  note left of C : left text",
      ].join("\n"),
    );
    const state: StatePositionedNode | undefined = layout.states.find(
      (candidate: StatePositionedNode): boolean => candidate.id === "C",
    );
    if (state === undefined) {
      throw new Error("Expected state C");
    }
    expect(layout.notes).toHaveLength(1);
    expect(layout.notes[0].side).toBe("left");
    expect(layout.notes[0].x + layout.notes[0].width).toBeLessThanOrEqual(
      state.x,
    );
  });

  test("falls back to the overflow column when the adjacent side is blocked", () => {
    const metrics: StateMetrics = { ...DEFAULT_STATE_METRICS, noteSearchSteps: 0 };
    const layout: StateLayout = layoutOf(
      "stateDiagram-v2\n  direction LR\n  A --> B\n  note right of A : no room beside A\n",
      metrics,
    );
    const rightmost: number = Math.max(
      ...nodeBoxes(layout).map((box): number => box.x + box.width),
    );
    expect(layout.notes).toHaveLength(1);
    expect(layout.notes[0].x).toBeGreaterThanOrEqual(rightmost);
    expectNoOverlap([...nodeBoxes(layout), ...noteBoxes(layout)]);
  });

  test("routes back edges and self loops", () => {
    const layout: StateLayout = layoutOf(
      "stateDiagram-v2\n  A --> B\n  B --> A\n  A --> A\n",
    );
    expect(
      layout.transitions.filter(
        (transition: StatePositionedTransition): boolean => transition.back,
      ),
    ).toHaveLength(1);
    expect(
      layout.transitions.filter(
        (transition: StatePositionedTransition): boolean =>
          transition.selfLoop,
      ),
    ).toHaveLength(1);
    expectFinite(layout);
    expectNoOverlap(nodeBoxes(layout));
  });

  test("attaches every transition endpoint to the drawn shape", () => {
    const layout: StateLayout = layoutOf(
      [
        "stateDiagram-v2",
        "  [*] --> A",
        "  A --> B",
        "  B --> c",
        "  c --> A",
        "  A --> [*]",
        "  state c <<choice>>",
      ].join("\n"),
    );
    for (const transition of layout.transitions) {
      const from: ShapeBox | null = shapeOf(layout, transition.from);
      const to: ShapeBox | null = shapeOf(layout, transition.to);
      if (from === null || to === null || transition.points.length === 0) {
        throw new Error(`Missing route for ${transition.id}`);
      }
      const first = transition.points[0];
      const last = transition.points[transition.points.length - 1];
      expect(onBoundary(first, from)).toBe(true);
      expect(onBoundary(last, to)).toBe(true);
    }
    expect(
      layout.markers.every(
        (marker: StatePositionedMarker): boolean =>
          Math.abs(marker.width - marker.height) < 1e-6,
      ),
    ).toBe(true);
  });

  test("flattens a composite into the same non-overlapping graph", () => {
    const layout: StateLayout = layoutOf(
      [
        "stateDiagram-v2",
        "  state Outer {",
        "    [*] --> Inner",
        "    Inner --> Deeper",
        "  }",
        "  Deeper --> Done",
      ].join("\n"),
    );
    expect(
      layout.states.find(
        (state: StatePositionedNode): boolean => state.id === "Inner",
      )?.parentId,
    ).toBe("Outer");
    expectNoOverlap(nodeBoxes(layout));
  });

  test("handles an empty diagram with only the canvas margin", () => {
    const layout: StateLayout = layoutOf("stateDiagram-v2");
    const margin: number = DEFAULT_STATE_METRICS.flow.margin;
    expect(layout.states).toEqual([]);
    expect(layout.markers).toEqual([]);
    expect(layout.notes).toEqual([]);
    expect(layout.width).toBe(margin * 2);
    expect(layout.height).toBe(margin * 2);
    const bounds: StateBounds = layout.bounds;
    expect(bounds.width).toBe(0);
    expect(bounds.height).toBe(0);
  });

  test("handles a marker-only diagram", () => {
    const layout: StateLayout = layoutOf("stateDiagram-v2\n  [*] --> [*]\n");
    expect(layout.states).toHaveLength(0);
    expect(layout.markers).toHaveLength(2);
    expect(layout.transitions).toHaveLength(1);
    const from: ShapeBox | null = shapeOf(layout, layout.transitions[0].from);
    const to: ShapeBox | null = shapeOf(layout, layout.transitions[0].to);
    if (from === null || to === null) {
      throw new Error("Expected both markers");
    }
    const points = layout.transitions[0].points;
    expect(onBoundary(points[0], from)).toBe(true);
    expect(onBoundary(points[points.length - 1], to)).toBe(true);
    expectFinite(layout);
  });

  test("expands the bounds to include every note", () => {
    const layout: StateLayout = layoutOf(
      "stateDiagram-v2\n  A --> B\n  note right of B : a note far right\n",
    );
    const note: StatePositionedNote | undefined = layout.notes[0];
    if (note === undefined) {
      throw new Error("Expected a note");
    }
    expect(note.x + note.width).toBeLessThanOrEqual(layout.width);
    expect(note.y + note.height).toBeLessThanOrEqual(layout.height);
    expect(layout.bounds.maxX).toBeGreaterThanOrEqual(note.x + note.width);
  });
});
