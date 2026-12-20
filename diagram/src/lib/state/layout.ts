/**
 * Deterministic state-diagram layout.
 *
 * The graph work (ranking, ordering, orthogonal routing, label placement,
 * back edges and self loops) is the flowchart layout, reused through an
 * adapter: states become rectangle nodes, choices diamonds, start/end markers
 * circle nodes, and transitions solid arrows. The result is mapped back into
 * state-specific types, then notes are placed in a deterministic post-pass:
 * adjacent to their target on the requested side, rejecting any overlap with
 * states, markers, transition labels or other notes, and falling back to a
 * column right of the graph when no adjacent slot is free.
 *
 * Notes never move the graph: the bounds grow to include them. A note may
 * cross a transition edge, because an edge is not an obstacle for a note.
 * The whole function is pure and deterministic: no DOM, no time, no
 * randomness, and every coordinate is finite.
 */
import type {
  FlowDocument,
  FlowEdge,
  FlowEndpoint,
  FlowLayout,
  FlowMetrics,
  FlowNode,
  FlowPositionedEdge,
  FlowPositionedLabel,
  FlowPositionedNode,
} from "../flowchart/types";
import { layoutFlowchart } from "../flowchart/layout";
import { measureBlock, wrapLines } from "../flowchart/text";
import type {
  StateDirection,
  StateDocument,
  StateEndpoint,
  StateKind,
  StateMarkerKind,
  StateNoteSide,
  StateTransition,
} from "./types";
import { DEFAULT_STATE_METRICS, type StateMetrics } from "./metrics";

export interface StatePoint {
  readonly x: number;
  readonly y: number;
}

export interface StateBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out state. `x`/`y` is the top-left corner of its box. */
export interface StatePositionedNode {
  readonly id: string;
  readonly kind: StateKind;
  readonly parentId: string | null;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rank: number;
  readonly order: number;
}

/** A laid-out `[*]` marker. The box is square for a circle. */
export interface StatePositionedMarker {
  readonly id: string;
  readonly kind: StateMarkerKind;
  readonly scopeId: string | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out transition label chip. `x`/`y` is its top-left corner. */
export interface StatePositionedLabel {
  readonly text: string;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A routed transition. `points` run from source to target in drawing order. */
export interface StatePositionedTransition {
  readonly id: string;
  readonly from: StateEndpoint;
  readonly to: StateEndpoint;
  readonly back: boolean;
  readonly selfLoop: boolean;
  readonly points: readonly StatePoint[];
  readonly path: string;
  readonly label: StatePositionedLabel | null;
}

/** A placed note card. */
export interface StatePositionedNote {
  readonly id: string;
  readonly targetId: string;
  readonly side: StateNoteSide;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The complete, deterministic layout result. */
export interface StateLayout {
  readonly direction: StateDirection;
  readonly width: number;
  readonly height: number;
  readonly bounds: StateBounds;
  readonly states: readonly StatePositionedNode[];
  readonly markers: readonly StatePositionedMarker[];
  readonly transitions: readonly StatePositionedTransition[];
  readonly notes: readonly StatePositionedNote[];
}

const STATE_PREFIX: string = "state:";
const MARKER_PREFIX: string = "marker:";

function stateKey(id: string): string {
  return `${STATE_PREFIX}${id}`;
}

function markerKey(id: string): string {
  return `${MARKER_PREFIX}${id}`;
}

function toFlowEndpoint(endpoint: StateEndpoint): FlowEndpoint {
  return {
    kind: "node",
    id: endpoint.kind === "state" ? stateKey(endpoint.id) : markerKey(endpoint.id),
  };
}

/** Build the flowchart model the state graph is ranked and routed as. */
function toFlowDocument(document: StateDocument): FlowDocument {
  const nodes: FlowNode[] = [];
  const known: Set<string> = new Set<string>();
  const addNode = (node: FlowNode): void => {
    if (known.has(node.id)) {
      return;
    }
    known.add(node.id);
    nodes.push(node);
  };
  for (const state of document.states) {
    addNode({
      id: stateKey(state.id),
      label: state.label,
      lines: state.lines,
      shape: state.kind === "choice" ? "diamond" : "rectangle",
      groupId: null,
    });
  }
  for (const marker of document.markers) {
    addNode({
      id: markerKey(marker.id),
      label: "",
      lines: [],
      shape: "circle",
      groupId: null,
    });
  }
  const edges: FlowEdge[] = document.transitions.map(
    (transition: StateTransition): FlowEdge => {
      const from: FlowEndpoint = toFlowEndpoint(transition.from);
      const to: FlowEndpoint = toFlowEndpoint(transition.to);
      for (const endpoint of [from, to]) {
        addNode({
          id: endpoint.id,
          label: "",
          lines: [],
          shape: endpoint.id.startsWith(MARKER_PREFIX)
            ? "circle"
            : "rectangle",
          groupId: null,
        });
      }
      return {
        id: transition.id,
        from,
        to,
        label: transition.label,
        lines: transition.lines,
        line: "solid",
        arrow: true,
      };
    },
  );
  return {
    direction: document.direction,
    title: document.title,
    nodes,
    edges,
    groups: [],
  };
}

interface Rect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function rectOf(x: number, y: number, width: number, height: number): Rect {
  return { minX: x, minY: y, maxX: x + width, maxY: y + height };
}

function overlaps(a: Rect, b: Rect, clearance: number): boolean {
  return (
    a.minX < b.maxX + clearance &&
    b.minX < a.maxX + clearance &&
    a.minY < b.maxY + clearance &&
    b.minY < a.maxY + clearance
  );
}

function unionOf(rects: readonly Rect[]): Rect {
  if (rects.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX: number = rects[0].minX;
  let minY: number = rects[0].minY;
  let maxX: number = rects[0].maxX;
  let maxY: number = rects[0].maxY;
  for (const rect of rects) {
    minX = Math.min(minX, rect.minX);
    minY = Math.min(minY, rect.minY);
    maxX = Math.max(maxX, rect.maxX);
    maxY = Math.max(maxY, rect.maxY);
  }
  return { minX, minY, maxX, maxY };
}

interface MeasuredNote {
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
}

function measureNote(
  lines: readonly string[],
  metrics: StateMetrics,
): MeasuredNote {
  const wrapped: readonly string[] = wrapLines(
    lines.length > 0 ? lines : [""],
    {
      maxWidth: Math.max(1, metrics.noteMaxWidth - metrics.notePaddingX * 2),
      fontSize: metrics.noteFontSize,
      charWidth: metrics.noteCharWidth,
    },
  );
  const block = measureBlock(
    wrapped,
    metrics.noteFontSize,
    metrics.noteLineHeight,
    metrics.noteCharWidth,
  );
  return {
    lines: wrapped,
    width: Math.min(
      metrics.noteMaxWidth,
      Math.max(metrics.noteMinWidth, block.width + metrics.notePaddingX * 2),
    ),
    height: block.height + metrics.notePaddingY * 2,
  };
}

/**
 * Lay out a parsed state diagram. All visual numbers come from `metrics`;
 * the result is deterministic for the same document and metrics.
 */
export function layoutState(
  document: StateDocument,
  metrics: StateMetrics = DEFAULT_STATE_METRICS,
): StateLayout {
  const margin: number = metrics.flow.margin;
  if (document.states.length === 0 && document.markers.length === 0) {
    const empty: StateBounds = {
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      width: 0,
      height: 0,
    };
    return {
      direction: document.direction,
      width: margin * 2,
      height: margin * 2,
      bounds: empty,
      states: [],
      markers: [],
      transitions: [],
      notes: [],
    };
  }

  // A circle node's fixed diameter is the minimum node height.
  const flowMetrics: FlowMetrics = {
    ...metrics.flow,
    minNodeHeight: metrics.markerSize,
  };
  const flowLayout: FlowLayout = layoutFlowchart(
    toFlowDocument(document),
    flowMetrics,
  );

  const flowNodes: ReadonlyMap<string, FlowPositionedNode> = new Map<
    string,
    FlowPositionedNode
  >(
    flowLayout.nodes.map(
      (node: FlowPositionedNode): [string, FlowPositionedNode] => [
        node.id,
        node,
      ],
    ),
  );
  const flowEdges: ReadonlyMap<string, FlowPositionedEdge> = new Map<
    string,
    FlowPositionedEdge
  >(
    flowLayout.edges.map(
      (edge: FlowPositionedEdge): [string, FlowPositionedEdge] => [
        edge.id,
        edge,
      ],
    ),
  );

  const states: readonly StatePositionedNode[] = document.states.flatMap(
    (state): readonly StatePositionedNode[] => {
      const node: FlowPositionedNode | undefined = flowNodes.get(
        stateKey(state.id),
      );
      if (node === undefined) {
        return [];
      }
      return [
        {
          id: state.id,
          kind: state.kind,
          parentId: state.parentId,
          lines: node.lines,
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
          rank: node.rank,
          order: node.order,
        },
      ];
    },
  );

  const markers: readonly StatePositionedMarker[] = document.markers.flatMap(
    (marker): readonly StatePositionedMarker[] => {
      const node: FlowPositionedNode | undefined = flowNodes.get(
        markerKey(marker.id),
      );
      if (node === undefined) {
        return [];
      }
      return [
        {
          id: marker.id,
          kind: marker.kind,
          scopeId: marker.scopeId,
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        },
      ];
    },
  );

  const transitions: readonly StatePositionedTransition[] =
    document.transitions.map(
      (transition: StateTransition): StatePositionedTransition => {
        const edge: FlowPositionedEdge | undefined = flowEdges.get(
          transition.id,
        );
        const label: FlowPositionedLabel | null = edge?.label ?? null;
        return {
          id: transition.id,
          from: transition.from,
          to: transition.to,
          back: edge?.back ?? false,
          selfLoop: edge?.selfLoop ?? false,
          points: edge?.points ?? [],
          path: edge?.path ?? "",
          label:
            label === null
              ? null
              : {
                  text: label.text,
                  lines: label.lines,
                  x: label.x,
                  y: label.y,
                  width: label.width,
                  height: label.height,
                },
        };
      },
    );

  /*
   * Notes: adjacent to their target when a slot is free, otherwise stacked in
   * a column right of everything. States, markers, transition chips and
   * already-placed notes are obstacles; edges and their paths are not.
   */
  const occupied: Rect[] = [];
  for (const state of states) {
    occupied.push(rectOf(state.x, state.y, state.width, state.height));
  }
  for (const marker of markers) {
    occupied.push(rectOf(marker.x, marker.y, marker.width, marker.height));
  }
  for (const transition of transitions) {
    if (transition.label !== null) {
      occupied.push(
        rectOf(
          transition.label.x,
          transition.label.y,
          transition.label.width,
          transition.label.height,
        ),
      );
    }
  }
  const stateRect: ReadonlyMap<string, Rect> = new Map<string, Rect>(
    states.map((state): [string, Rect] => [
      state.id,
      rectOf(state.x, state.y, state.width, state.height),
    ]),
  );

  const offsets: number[] = [0];
  for (let step: number = 1; step <= metrics.noteSearchSteps; step += 1) {
    offsets.push(step, -step);
  }

  const notes: StatePositionedNote[] = [];
  let overflowX: number | null = null;
  let overflowY: number = flowLayout.bounds.minY;

  for (const note of document.notes) {
    const measured: MeasuredNote = measureNote(note.lines, metrics);
    const target: Rect | undefined = stateRect.get(note.targetId);
    let chosen: Rect | null = null;

    if (target !== undefined) {
      for (const offset of offsets) {
        const y: number =
          (target.minY + target.maxY) / 2 -
          measured.height / 2 +
          offset * (measured.height + metrics.noteClearance);
        const x: number =
          note.side === "right"
            ? target.maxX + metrics.noteGap
            : target.minX - metrics.noteGap - measured.width;
        if (x < 0 || y < 0) {
          continue;
        }
        const candidate: Rect = rectOf(x, y, measured.width, measured.height);
        const blocked: boolean = occupied.some(
          (other: Rect): boolean =>
            overlaps(candidate, other, metrics.noteClearance),
        );
        if (!blocked) {
          chosen = candidate;
          break;
        }
      }
    }

    if (chosen === null) {
      if (overflowX === null) {
        const widest: number = occupied.reduce(
          (right: number, rect: Rect): number => Math.max(right, rect.maxX),
          flowLayout.bounds.maxX,
        );
        overflowX = widest + metrics.noteGap;
      }
      chosen = rectOf(overflowX, overflowY, measured.width, measured.height);
      overflowY += measured.height + metrics.noteGap;
    }

    occupied.push(chosen);
    notes.push({
      id: note.id,
      targetId: note.targetId,
      side: note.side,
      lines: measured.lines,
      x: chosen.minX,
      y: chosen.minY,
      width: measured.width,
      height: measured.height,
    });
  }

  const content: Rect = unionOf([
    rectOf(
      flowLayout.bounds.minX,
      flowLayout.bounds.minY,
      flowLayout.bounds.width,
      flowLayout.bounds.height,
    ),
    ...notes.map((note: StatePositionedNote): Rect =>
      rectOf(note.x, note.y, note.width, note.height),
    ),
  ]);
  const bounds: StateBounds = {
    minX: content.minX,
    minY: content.minY,
    maxX: content.maxX,
    maxY: content.maxY,
    width: content.maxX - content.minX,
    height: content.maxY - content.minY,
  };

  return {
    direction: document.direction,
    width: Math.max(flowLayout.width, content.maxX + margin),
    height: Math.max(flowLayout.height, content.maxY + margin),
    bounds,
    states,
    markers,
    transitions,
    notes,
  };
}
