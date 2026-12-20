import { describe, expect, test } from "vitest";
import { layoutFlowchart } from "./layout";
import { DEFAULT_FLOW_METRICS } from "./metrics";
import { parseMermaidFlowchart } from "./parse-mermaid";
import { measureLineWidth } from "./text";
import type {
  FlowDocument,
  FlowLayout,
  FlowMetrics,
  FlowParseResult,
  FlowPoint,
  FlowPositionedEdge,
  FlowPositionedGroup,
  FlowPositionedLabel,
  FlowPositionedNode,
} from "./types";

const METRICS: FlowMetrics = DEFAULT_FLOW_METRICS;

const MIXED_GRAPH: string = [
  "flowchart TB",
  "  subgraph one[Group One]",
  "    A[Start] --> B{Check}",
  "  end",
  "  B -->|yes| C[(Store)]",
  "  C -.-> A",
  "  B --> D[Done]",
].join("\n");

function documentOf(source: string): FlowDocument {
  const result: FlowParseResult = parseMermaidFlowchart(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function layoutOf(source: string, metrics: FlowMetrics = METRICS): FlowLayout {
  return layoutFlowchart(documentOf(source), metrics);
}

function nodeById(layout: FlowLayout, id: string): FlowPositionedNode {
  const found: FlowPositionedNode | undefined = layout.nodes.find(
    (candidate: FlowPositionedNode): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a laid-out node ${id}`);
  }
  return found;
}

function expectFiniteLayout(layout: FlowLayout): void {
  expect(Number.isFinite(layout.width)).toBe(true);
  expect(Number.isFinite(layout.height)).toBe(true);
  expect(layout.width).toBeGreaterThan(0);
  expect(layout.height).toBeGreaterThan(0);

  for (const node of layout.nodes) {
    for (const value of [node.x, node.y, node.width, node.height]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(node.width).toBeGreaterThan(0);
    expect(node.height).toBeGreaterThan(0);
    expect(node.x).toBeGreaterThanOrEqual(0);
    expect(node.y).toBeGreaterThanOrEqual(0);
    expect(node.x + node.width).toBeLessThanOrEqual(layout.width + 1e-6);
    expect(node.y + node.height).toBeLessThanOrEqual(layout.height + 1e-6);
  }

  for (const edge of layout.edges) {
    expect(edge.points.length).toBeGreaterThan(0);
    expect(edge.path.startsWith("M ")).toBe(true);
    expect(edge.path).not.toContain("NaN");
    expect(edge.path).not.toContain("Infinity");
    for (const point of edge.points) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
  }
}

function expectNoSameRankOverlap(layout: FlowLayout): void {
  const horizontal: boolean =
    layout.direction === "LR" || layout.direction === "RL";
  const byRank: Map<number, FlowPositionedNode[]> = new Map<
    number,
    FlowPositionedNode[]
  >();
  for (const node of layout.nodes) {
    const list: FlowPositionedNode[] = byRank.get(node.rank) ?? [];
    list.push(node);
    byRank.set(node.rank, list);
  }
  for (const nodes of byRank.values()) {
    for (let i: number = 0; i < nodes.length; i += 1) {
      for (let j: number = i + 1; j < nodes.length; j += 1) {
        const a: FlowPositionedNode = nodes[i];
        const b: FlowPositionedNode = nodes[j];
        const disjoint: boolean = horizontal
          ? a.y + a.height <= b.y + 1e-6 || b.y + b.height <= a.y + 1e-6
          : a.x + a.width <= b.x + 1e-6 || b.x + b.width <= a.x + 1e-6;
        expect(disjoint).toBe(true);
      }
    }
  }
}

describe("layoutFlowchart determinism", () => {
  test("returns byte-identical geometry for the same document and metrics", () => {
    const first: FlowLayout = layoutOf(MIXED_GRAPH);
    const second: FlowLayout = layoutOf(MIXED_GRAPH);

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  test("keeps every coordinate finite and inside the canvas", () => {
    const layout: FlowLayout = layoutOf(MIXED_GRAPH);

    expectFiniteLayout(layout);
    expect(layout.nodes.map((node): string => node.id).sort()).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
    expect(layout.groups).toHaveLength(1);
  });
});

describe("layoutFlowchart ranking", () => {
  test("increases rank along every forward edge in TB and LR", () => {
    for (const direction of ["TB", "LR"] as const) {
      const layout: FlowLayout = layoutOf(
        `flowchart ${direction}\n  A --> B\n  B --> C\n  A --> C\n`,
      );
      for (const edge of layout.edges) {
        if (edge.back || edge.selfLoop) {
          continue;
        }
        expect(nodeById(layout, edge.to.id).rank).toBeGreaterThan(
          nodeById(layout, edge.from.id).rank,
        );
      }
    }
  });

  test("marks a cycle's back edge and draws it toward a lower rank", () => {
    const layout: FlowLayout = layoutOf(
      "flowchart TB\n  A --> B\n  B --> C\n  C --> A\n",
    );

    const back = layout.edges.filter((edge): boolean => edge.back);
    expect(back).toHaveLength(1);
    const edge = back[0];
    expect(nodeById(layout, edge.to.id).rank).toBeLessThan(
      nodeById(layout, edge.from.id).rank,
    );
    expectFiniteLayout(layout);
  });

  test("keeps nodes in one rank from overlapping", () => {
    const layout: FlowLayout = layoutOf(
      "flowchart TB\n  A --> B\n  A --> C\n  A --> D\n  B --> E\n  C --> E\n  D --> E\n",
    );

    expectNoSameRankOverlap(layout);
  });

  test("places isolated nodes side by side without overlap", () => {
    const layout: FlowLayout = layoutOf(
      "flowchart TB\n  A[One]\n  B[Two]\n  C[Three]\n",
    );

    expect(layout.nodes.map((node): number => node.rank)).toEqual([0, 0, 0]);
    expectNoSameRankOverlap(layout);
    expectFiniteLayout(layout);
  });
});

describe("layoutFlowchart shapes and edges", () => {
  test("handles a self loop", () => {
    const layout: FlowLayout = layoutOf("flowchart TB\n  A[Loop] --> A\n");

    expect(layout.edges).toHaveLength(1);
    expect(layout.edges[0].selfLoop).toBe(true);
    expect(layout.edges[0].back).toBe(false);
    expect(layout.edges[0].points.length).toBeGreaterThanOrEqual(4);
    expect(layout.edges[0].path.length).toBeGreaterThan(0);
    expectFiniteLayout(layout);
  });

  test("positions an edge label inside the canvas", () => {
    const layout: FlowLayout = layoutOf(
      "flowchart TB\n  A[Start] -->|A label| B[Done]\n",
    );
    const label = layout.edges[0].label;

    expect(label).not.toBeNull();
    if (label === null) {
      throw new Error("Expected an edge label");
    }
    expect(label.text).toBe("A label");
    expect(label.width).toBeGreaterThan(0);
    expect(label.height).toBeGreaterThan(0);
    expect(label.x).toBeGreaterThanOrEqual(0);
    expect(label.y).toBeGreaterThanOrEqual(0);
    expect(label.x + label.width).toBeLessThanOrEqual(layout.width + 1e-6);
    expect(label.y + label.height).toBeLessThanOrEqual(layout.height + 1e-6);
  });

  test("wraps a long node label within the node width budget", () => {
    const layout: FlowLayout = layoutOf(
      "flowchart TB\n  A[An extremely long node label that must wrap across several lines inside the node width budget]\n",
    );
    const node: FlowPositionedNode = nodeById(layout, "A");
    const textMaxWidth: number =
      METRICS.maxNodeWidth - METRICS.labelPaddingX * 2;

    expect(node.width).toBeLessThanOrEqual(METRICS.maxNodeWidth + 1e-6);
    expect(node.lines.length).toBeGreaterThan(1);
    for (const line of node.lines) {
      expect(
        measureLineWidth(line, METRICS.labelFontSize, METRICS.labelCharWidth),
      ).toBeLessThanOrEqual(textMaxWidth + 1e-6);
    }
  });
});

describe("layoutFlowchart groups", () => {
  test("contains member nodes inside their group box", () => {
    const layout: FlowLayout = layoutOf(MIXED_GRAPH);
    const group = layout.groups[0];

    expect(group.id).toBe("one");
    for (const id of ["A", "B"]) {
      const node: FlowPositionedNode = nodeById(layout, id);
      expect(node.x).toBeGreaterThanOrEqual(group.x - 1e-6);
      expect(node.y).toBeGreaterThanOrEqual(group.y - 1e-6);
      expect(node.x + node.width).toBeLessThanOrEqual(
        group.x + group.width + 1e-6,
      );
      expect(node.y + node.height).toBeLessThanOrEqual(
        group.y + group.height + 1e-6,
      );
    }

    const outside: FlowPositionedNode = nodeById(layout, "D");
    const contained: boolean =
      outside.x >= group.x &&
      outside.y >= group.y &&
      outside.x + outside.width <= group.x + group.width &&
      outside.y + outside.height <= group.y + group.height;
    expect(contained).toBe(false);
  });
});

describe("layoutFlowchart directions and metrics", () => {
  test("lays out all five directions with finite geometry", () => {
    for (const direction of ["TB", "TD", "BT", "LR", "RL"] as const) {
      const layout: FlowLayout = layoutOf(
        `flowchart ${direction}\n  A[Start] --> B{Done}\n`,
      );
      expect(layout.direction).toBe(direction);
      expectFiniteLayout(layout);

      const a: FlowPositionedNode = nodeById(layout, "A");
      const b: FlowPositionedNode = nodeById(layout, "B");
      const mirrored: boolean = direction === "BT" || direction === "RL";
      const horizontal: boolean = direction === "LR" || direction === "RL";
      const aFirst: number = horizontal ? a.x : a.y;
      const bFirst: number = horizontal ? b.x : b.y;
      if (mirrored) {
        expect(aFirst).toBeGreaterThan(bFirst);
      } else {
        expect(aFirst).toBeLessThan(bFirst);
      }
    }
  });

  test("uses the injected metrics instead of fixed numbers", () => {
    const source: string = "flowchart TB\n  A[One]\n  B[Two]\n";
    const compact: FlowLayout = layoutOf(source);
    const spaced: FlowLayout = layoutOf(source, {
      ...METRICS,
      nodeGap: METRICS.nodeGap + 100,
    });

    expect(spaced.width).toBeGreaterThan(compact.width);
  });

  test("lays out an empty document gracefully", () => {
    const empty: FlowDocument = {
      direction: "TB",
      title: null,
      nodes: [],
      edges: [],
      groups: [],
    };
    const layout: FlowLayout = layoutFlowchart(empty, METRICS);

    expect(layout.direction).toBe("TB");
    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(layout.groups).toEqual([]);
    expect(Number.isFinite(layout.width)).toBe(true);
    expect(Number.isFinite(layout.height)).toBe(true);
    expect(layout.width).toBeGreaterThanOrEqual(0);
    expect(layout.height).toBeGreaterThanOrEqual(0);
  });
});

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Segment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

function rectOfNode(node: FlowPositionedNode): Rect {
  return node;
}

function rectOfLabel(label: FlowPositionedLabel): Rect {
  return label;
}

function rectOfGroup(group: FlowPositionedGroup): Rect {
  return group;
}

function labelsOf(layout: FlowLayout): readonly FlowPositionedLabel[] {
  const labels: FlowPositionedLabel[] = [];
  for (const edge of layout.edges) {
    if (edge.label !== null) {
      labels.push(edge.label);
    }
  }
  return labels;
}

function segmentsOf(points: readonly FlowPoint[]): readonly Segment[] {
  const segments: Segment[] = [];
  for (let index: number = 1; index < points.length; index += 1) {
    segments.push({
      x1: points[index - 1].x,
      y1: points[index - 1].y,
      x2: points[index].x,
      y2: points[index].y,
    });
  }
  return segments;
}

/** Strict interior overlap: touching edges are allowed. */
function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function segmentEntersRect(segment: Segment, rect: Rect, inset: number): boolean {
  const minX: number = Math.min(segment.x1, segment.x2);
  const maxX: number = Math.max(segment.x1, segment.x2);
  const minY: number = Math.min(segment.y1, segment.y2);
  const maxY: number = Math.max(segment.y1, segment.y2);
  return (
    maxX > rect.x + inset &&
    minX < rect.x + rect.width - inset &&
    maxY > rect.y + inset &&
    minY < rect.y + rect.height - inset
  );
}

function expectNoNodeOverlap(layout: FlowLayout): void {
  const nodes: readonly FlowPositionedNode[] = layout.nodes;
  for (let first: number = 0; first < nodes.length; first += 1) {
    for (let second: number = first + 1; second < nodes.length; second += 1) {
      expect(overlaps(rectOfNode(nodes[first]), rectOfNode(nodes[second]))).toBe(
        false,
      );
    }
  }
}

function expectLabelsInsideCanvas(layout: FlowLayout): void {
  for (const label of labelsOf(layout)) {
    const rect: Rect = rectOfLabel(label);
    expect(Number.isFinite(rect.x)).toBe(true);
    expect(Number.isFinite(rect.y)).toBe(true);
    expect(Number.isFinite(rect.width)).toBe(true);
    expect(Number.isFinite(rect.height)).toBe(true);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(layout.width + 1e-6);
    expect(rect.y + rect.height).toBeLessThanOrEqual(layout.height + 1e-6);
  }
}

function expectLabelCollisionSafety(layout: FlowLayout): void {
  expectLabelsInsideCanvas(layout);
  const labels: readonly FlowPositionedLabel[] = labelsOf(layout);
  for (let first: number = 0; first < labels.length; first += 1) {
    for (let second: number = first + 1; second < labels.length; second += 1) {
      expect(
        overlaps(rectOfLabel(labels[first]), rectOfLabel(labels[second])),
      ).toBe(false);
    }
  }
  for (const label of labels) {
    for (const node of layout.nodes) {
      expect(overlaps(rectOfLabel(label), rectOfNode(node))).toBe(false);
    }
  }
  // Group title bands sit at the top of the box for top-down layouts.
  if (layout.direction === "TB" || layout.direction === "TD") {
    for (const group of layout.groups) {
      const band: Rect = {
        x: group.x,
        y: group.y,
        width: group.width,
        height: METRICS.groupLabelHeight,
      };
      for (const label of labels) {
        expect(overlaps(rectOfLabel(label), band)).toBe(false);
      }
    }
  }
}

function expectLabelsClearOfOtherEdges(
  layout: FlowLayout,
  residuals: readonly EdgeClearanceResidual[] = [],
): void {
  const used: Set<string> = new Set<string>();
  for (let edgeIndex: number = 0; edgeIndex < layout.edges.length; edgeIndex += 1) {
    const edge: FlowPositionedEdge = layout.edges[edgeIndex];
    const label: FlowPositionedLabel | null = edge.label;
    if (label === null) {
      continue;
    }
    const rect: Rect = rectOfLabel(label);
    for (let other: number = 0; other < layout.edges.length; other += 1) {
      if (other === edgeIndex) {
        continue;
      }
      const otherEdge: FlowPositionedEdge = layout.edges[other];
      for (const segment of segmentsOf(otherEdge.points)) {
        if (!segmentEntersRect(segment, rect, -2)) {
          continue;
        }
        const residual: EdgeClearanceResidual | undefined = residuals.find(
          (candidate: EdgeClearanceResidual): boolean =>
            candidate.label === label.text &&
            candidate.otherEdgeId === otherEdge.id,
        );
        if (residual === undefined) {
          expect(
            segmentEntersRect(segment, rect, -2),
            `label ${JSON.stringify(label.text)} on ${edge.id} overlaps ${otherEdge.id}`,
          ).toBe(false);
          continue;
        }
        // The documented residual is bounded, not an open-ended excuse.
        expect(penetrationDepth(segment, rect)).toBeLessThanOrEqual(
          residual.maxDepth,
        );
        used.add(`${label.text}:${otherEdge.id}`);
      }
    }
  }
  // Every declared residual must still be observed: stale exceptions fail.
  expect(used.size).toBe(residuals.length);
}

interface EdgeClearanceResidual {
  readonly label: string;
  readonly otherEdgeId: string;
  readonly maxDepth: number;
}

/** How far an orthogonal segment reaches into a rect from its nearest side. */
function penetrationDepth(segment: Segment, rect: Rect): number {
  const minX: number = Math.min(segment.x1, segment.x2);
  const maxX: number = Math.max(segment.x1, segment.x2);
  const minY: number = Math.min(segment.y1, segment.y2);
  const maxY: number = Math.max(segment.y1, segment.y2);
  const alongY: number =
    Math.min(maxY, rect.y + rect.height) - Math.max(minY, rect.y);
  const alongX: number =
    Math.min(maxX, rect.x + rect.width) - Math.max(minX, rect.x);
  if (Math.abs(segment.x1 - segment.x2) < 1e-6) {
    // Vertical line: depth is its distance to the nearest vertical side.
    return Math.min(
      Math.min(minX - rect.x, rect.x + rect.width - minX),
      alongY,
    );
  }
  return Math.min(
    Math.min(minY - rect.y, rect.y + rect.height - minY),
    alongX,
  );
}

interface OwnRun {
  readonly segmentIndex: number;
  readonly horizontal: boolean;
  readonly fixed: number;
  readonly lo: number;
  readonly hi: number;
}

/**
 * Straight runs of an edge, mirroring the layout's `straightRuns`: collinear
 * and duplicate vertices merge, corner trims apply only at real turns bounded
 * by adjacent non-collinear halves, and the arrowhead is trimmed at the final
 * run's target end. Mirrors the canonical helper in
 * layout-invariants.test.tsx.
 */
function usableRuns(
  edge: FlowPositionedEdge,
  metrics: FlowMetrics,
): readonly OwnRun[] {
  interface OpenRun {
    a: FlowPoint;
    b: FlowPoint;
    horizontal: boolean;
    fixed: number;
    firstSegment: number;
    lastSegment: number;
  }
  const segmentLengths: number[] = [];
  const open: OpenRun[] = [];
  const points: readonly FlowPoint[] = edge.points;
  for (let index: number = 1; index < points.length; index += 1) {
    const a: FlowPoint = points[index - 1];
    const b: FlowPoint = points[index];
    const dx: number = b.x - a.x;
    const dy: number = b.y - a.y;
    const length: number = Math.hypot(dx, dy);
    if (length < 0.001) {
      continue;
    }
    const segment: number = segmentLengths.length;
    segmentLengths.push(length);
    let horizontal: boolean | null = null;
    if (Math.abs(dy) <= 0.5 && Math.abs(dx) > 0.5) {
      horizontal = true;
    } else if (Math.abs(dx) <= 0.5 && Math.abs(dy) > 0.5) {
      horizontal = false;
    }
    if (horizontal === null) {
      continue;
    }
    const fixed: number = horizontal ? a.y : a.x;
    const last: OpenRun | undefined = open[open.length - 1];
    if (
      last !== undefined &&
      last.horizontal === horizontal &&
      Math.abs(last.fixed - fixed) < 0.5
    ) {
      last.b = b;
      last.lastSegment = segment;
    } else {
      open.push({
        a,
        b,
        horizontal,
        fixed,
        firstSegment: segment,
        lastSegment: segment,
      });
    }
  }
  const final: FlowPoint | undefined = points[points.length - 1];
  return open.map((run: OpenRun): OwnRun => {
    const length: number = run.horizontal
      ? Math.abs(run.b.x - run.a.x)
      : Math.abs(run.b.y - run.a.y);
    const positive: boolean = run.horizontal
      ? run.b.x >= run.a.x
      : run.b.y >= run.a.y;
    const beforeLength: number = segmentLengths[run.firstSegment - 1] ?? 0;
    const afterLength: number = segmentLengths[run.lastSegment + 1] ?? 0;
    const startTrim: number = Math.min(
      metrics.edgeCornerRadius,
      length / 2,
      beforeLength / 2,
    );
    const endTrim: number = Math.min(
      metrics.edgeCornerRadius,
      length / 2,
      afterLength / 2,
    );
    const aAlong: number = run.horizontal ? run.a.x : run.a.y;
    const bAlong: number = run.horizontal ? run.b.x : run.b.y;
    let lo: number = Math.min(aAlong, bAlong) + (positive ? startTrim : endTrim);
    let hi: number = Math.max(aAlong, bAlong) - (positive ? endTrim : startTrim);
    const reachesEnd: boolean =
      final !== undefined &&
      Math.abs(run.b.x - final.x) < 0.001 &&
      Math.abs(run.b.y - final.y) < 0.001;
    if (reachesEnd && edge.arrow) {
      if (positive) {
        hi -= metrics.arrowLength;
      } else {
        lo += metrics.arrowLength;
      }
    }
    if (hi < lo) {
      const middle: number = (lo + hi) / 2;
      lo = middle;
      hi = middle;
    }
    return {
      segmentIndex: run.lastSegment,
      horizontal: run.horizontal,
      fixed: run.fixed,
      lo,
      hi,
    };
  });
}

/** Runs whose usable span fully contains the chip on its centerline. */
function owningRuns(edge: FlowPositionedEdge): readonly OwnRun[] {
  const label: FlowPositionedLabel | null = edge.label;
  if (label === null) {
    return [];
  }
  const cx: number = label.x + label.width / 2;
  const cy: number = label.y + label.height / 2;
  return usableRuns(edge, METRICS).filter((run: OwnRun): boolean => {
    const cross: number = run.horizontal ? cy : cx;
    const along: number = run.horizontal ? cx : cy;
    const half: number = run.horizontal ? label.width / 2 : label.height / 2;
    return (
      Math.abs(cross - run.fixed) <= 0.5 &&
      along - half >= run.lo - 0.5 &&
      along + half <= run.hi + 0.5
    );
  });
}

/**
 * Every chip is centred on one of its own edge's runs; when a run can fit it,
 * the whole chip is inside the trimmed run (never on a corner or arrowhead),
 * and when none can, the chip is the documented midpoint fallback.
 */
function expectLabelsCentred(layout: FlowLayout): number {
  let checked: number = 0;
  for (const edge of layout.edges) {
    const label: FlowPositionedLabel | null = edge.label;
    if (label === null) {
      continue;
    }
    checked += 1;
    const cx: number = label.x + label.width / 2;
    const cy: number = label.y + label.height / 2;
    const runs: readonly OwnRun[] = usableRuns(edge, METRICS);
    expect(runs.length, `labeled edge ${edge.id} has no straight run`).toBeGreaterThan(0);
    const matching: readonly OwnRun[] = runs.filter((run: OwnRun): boolean => {
      const cross: number = run.horizontal ? cy : cx;
      const along: number = run.horizontal ? cx : cy;
      return (
        Math.abs(cross - run.fixed) <= 0.5 &&
        along >= run.lo - 0.5 &&
        along <= run.hi + 0.5
      );
    });
    expect(
      matching.length,
      `label ${JSON.stringify(label.text)} is not centred on edge ${edge.id}`,
    ).toBeGreaterThan(0);
    const canFit: boolean = runs.some(
      (run: OwnRun): boolean =>
        run.hi - run.lo >=
        (run.horizontal ? label.width : label.height) - 1e-6,
    );
    if (canFit) {
      const contained: boolean = matching.some((run: OwnRun): boolean => {
        const along: number = run.horizontal ? cx : cy;
        const half: number = run.horizontal ? label.width / 2 : label.height / 2;
        return along - half >= run.lo - 0.5 && along + half <= run.hi + 0.5;
      });
      expect(
        contained,
        `label ${JSON.stringify(label.text)} straddles a corner or arrowhead`,
      ).toBe(true);
    } else {
      const atMidpoint: boolean = matching.some((run: OwnRun): boolean => {
        const along: number = run.horizontal ? cx : cy;
        return Math.abs(along - (run.lo + run.hi) / 2) <= 0.5;
      });
      expect(atMidpoint).toBe(true);
    }
  }
  return checked;
}

interface CentredCandidate {
  readonly rect: Rect;
  readonly segmentIndex: number;
  readonly positionIndex: number;
  readonly hits: readonly string[];
}

const LABEL_FRACTIONS: readonly number[] = [0.5, 0.35, 0.65, 0.2, 0.8];

/**
 * Every centred candidate the layout considers for one chip, with the other
 * edges its rect touches at the scoring clearance. Mirrors the production
 * candidate generation so a residual claim can be falsified: if any candidate
 * had no hit, the placer could have scored it clean.
 */
function centredCandidates(
  layout: FlowLayout,
  edge: FlowPositionedEdge,
): readonly CentredCandidate[] {
  const label: FlowPositionedLabel | null = edge.label;
  if (label === null) {
    return [];
  }
  const runs: readonly OwnRun[] = usableRuns(edge, METRICS);
  const fitting: readonly OwnRun[] = runs.filter(
    (run: OwnRun): boolean =>
      run.hi - run.lo >=
      (run.horizontal ? label.width : label.height) - 1e-6,
  );
  const usable: readonly OwnRun[] = fitting.length > 0 ? fitting : runs;
  const candidates: CentredCandidate[] = [];
  for (const run of usable) {
    const span: number = run.horizontal ? label.width : label.height;
    const half: number = span / 2;
    const positions: readonly number[] =
      fitting.length > 0
        ? LABEL_FRACTIONS.map(
            (fraction: number): number =>
              run.lo + half + (run.hi - run.lo - span) * fraction,
          )
        : [(run.lo + run.hi) / 2];
    positions.forEach((position: number, positionIndex: number): void => {
      const rect: Rect = run.horizontal
        ? {
            x: position - label.width / 2,
            y: run.fixed - label.height / 2,
            width: label.width,
            height: label.height,
          }
        : {
            x: run.fixed - label.width / 2,
            y: position - label.height / 2,
            width: label.width,
            height: label.height,
          };
      const hits: string[] = [];
      for (const other of layout.edges) {
        if (other.id === edge.id) {
          continue;
        }
        if (
          segmentsOf(other.points).some((segment: Segment): boolean =>
            segmentEntersRect(segment, rect, -2),
          )
        ) {
          hits.push(other.id);
        }
      }
      candidates.push({
        rect,
        segmentIndex: run.segmentIndex,
        positionIndex,
        hits,
      });
    });
  }
  return candidates;
}

function expectEdgeRoutingClear(layout: FlowLayout): void {
  for (const edge of layout.edges) {
    const segments: readonly Segment[] = segmentsOf(edge.points);
    expect(segments.length).toBeGreaterThan(0);
    const own: Set<string> = new Set<string>([edge.from.id, edge.to.id]);
    for (const node of layout.nodes) {
      if (own.has(node.id)) {
        continue;
      }
      for (const segment of segments) {
        expect(segmentEntersRect(segment, rectOfNode(node), 0.5)).toBe(false);
      }
    }
    if (edge.selfLoop) {
      const ownNode: FlowPositionedNode | undefined = layout.nodes.find(
        (node: FlowPositionedNode): boolean => node.id === edge.from.id,
      );
      if (ownNode !== undefined) {
        for (const segment of segments) {
          expect(segmentEntersRect(segment, rectOfNode(ownNode), 0.5)).toBe(
            false,
          );
        }
      }
    }
  }
}

function expectFlatGroupLanes(layout: FlowLayout): void {
  const groups = layout.groups;
  for (let first: number = 0; first < groups.length; first += 1) {
    for (let second: number = first + 1; second < groups.length; second += 1) {
      expect(
        overlaps(rectOfGroup(groups[first]), rectOfGroup(groups[second])),
      ).toBe(false);
    }
  }
  const labels: readonly FlowPositionedLabel[] = labelsOf(layout);
  for (const group of groups) {
    const rect: Rect = rectOfGroup(group);
    for (const node of layout.nodes) {
      const inside: boolean = contains(rect, rectOfNode(node));
      if (node.groupId === group.id) {
        expect(inside).toBe(true);
      } else {
        expect(inside).toBe(false);
      }
    }
    const band: Rect = {
      x: group.x,
      y: group.y,
      width: group.width,
      height: METRICS.groupLabelHeight,
    };
    for (const node of layout.nodes) {
      expect(overlaps(band, rectOfNode(node))).toBe(false);
    }
    for (const label of labels) {
      expect(overlaps(band, rectOfLabel(label))).toBe(false);
    }
  }
}

function expectRankAndCrossSpacing(layout: FlowLayout): void {
  const byRank: Map<number, FlowPositionedNode[]> = new Map<
    number,
    FlowPositionedNode[]
  >();
  for (const node of layout.nodes) {
    const list: FlowPositionedNode[] = byRank.get(node.rank) ?? [];
    list.push(node);
    byRank.set(node.rank, list);
  }
  for (const nodes of byRank.values()) {
    const sorted: FlowPositionedNode[] = [...nodes].sort(
      (a: FlowPositionedNode, b: FlowPositionedNode): number => a.x - b.x,
    );
    for (let index: number = 1; index < sorted.length; index += 1) {
      const gap: number =
        sorted[index].x - (sorted[index - 1].x + sorted[index - 1].width);
      expect(gap).toBeGreaterThanOrEqual(METRICS.nodeGap - 1e-6);
    }
  }
  const ranks: number[] = [...byRank.keys()].sort(
    (a: number, b: number): number => a - b,
  );
  for (let index: number = 1; index < ranks.length; index += 1) {
    if (ranks[index] - ranks[index - 1] !== 1) {
      continue;
    }
    for (const lower of byRank.get(ranks[index - 1]) ?? []) {
      for (const upper of byRank.get(ranks[index]) ?? []) {
        expect(upper.y - (lower.y + lower.height)).toBeGreaterThanOrEqual(
          METRICS.rankGap - 1e-6,
        );
      }
    }
  }
}

function expectNodeTextFits(layout: FlowLayout): void {
  for (const node of layout.nodes) {
    expect(node.width).toBeGreaterThanOrEqual(METRICS.minNodeWidth - 1e-6);
    expect(node.height).toBeGreaterThanOrEqual(METRICS.minNodeHeight - 1e-6);
    for (const line of node.lines) {
      expect(
        measureLineWidth(line, METRICS.labelFontSize, METRICS.labelCharWidth) +
          METRICS.labelPaddingX * 2,
      ).toBeLessThanOrEqual(node.width + 1e-6);
    }
    if (node.shape === "rectangle") {
      expect(node.height + 1e-6).toBeGreaterThanOrEqual(
        node.lines.length * METRICS.labelLineHeight +
          METRICS.labelPaddingY * 2,
      );
    }
  }
}

const LABEL_GRAPH: string = [
  "flowchart TB",
  "  A[Start] --> B{Choose}",
  "  subgraph flow[Flow Group]",
  "    B",
  "    C[One]",
  "  end",
  "  B -->|short| C",
  "  B -->|a longer branch label| D[Two]",
  "  B -->|mid label| E[Three]",
  "  C -->|next step| F[Four]",
  "  D -->|merge| F",
  "  E -->|merge again| F",
  "  F -->|final long label here| G[Done]",
].join("\n");

describe("layoutFlowchart node placement regressions", () => {
  test("places every edge label clear of nodes, groups, and other labels", () => {
    const layout: FlowLayout = layoutOf(LABEL_GRAPH);

    expectFiniteLayout(layout);
    expectLabelCollisionSafety(layout);
    expectLabelsClearOfOtherEdges(layout, [
      // Documented 13.23 cross-axis crowding residual: the merge chip is
      // centred on its own horizontal track lane but the perpendicular run of
      // e4 crosses its right side. Still bounded and scoped to that one edge.
      { label: "merge", otherEdgeId: "e4", maxDepth: 10.7 },
    ]);
    expect(expectLabelsCentred(layout)).toBe(labelsOf(layout).length);
    expect(labelsOf(layout).length).toBeGreaterThan(4);
  });

  test("documents the merge chip's unavoidable cross-axis residual", () => {
    const layout: FlowLayout = layoutOf(LABEL_GRAPH);
    const merge: FlowPositionedEdge | undefined = layout.edges.find(
      (edge: FlowPositionedEdge): boolean => edge.label?.text === "merge",
    );
    if (merge === undefined || merge.label === null) {
      throw new Error("Expected the merge edge");
    }

    const candidates: readonly CentredCandidate[] = centredCandidates(
      layout,
      merge,
    );
    expect(candidates.length).toBeGreaterThan(0);
    // No centred candidate on the owning route is clean of other edges: the
    // residual is not a scoring choice the placer could have avoided.
    for (const candidate of candidates) {
      expect(candidate.hits.length).toBeGreaterThan(0);
    }
    const chosen: CentredCandidate | undefined = candidates.find(
      (candidate: CentredCandidate): boolean =>
        Math.abs(candidate.rect.x - merge.label!.x) < 1e-6 &&
        Math.abs(candidate.rect.y - merge.label!.y) < 1e-6,
    );
    expect(chosen).toBeDefined();
    // The least-bad chip overlaps only e4's perpendicular run.
    expect([...(chosen?.hits ?? [])].sort()).toEqual(["e4"]);
  });

  test("spaces adjacent labelled track lanes to clear both chips and both lines", () => {
    const layout: FlowLayout = layoutOf(LABEL_GRAPH);
    const edgeOf = (text: string): FlowPositionedEdge => {
      const edge: FlowPositionedEdge | undefined = layout.edges.find(
        (candidate: FlowPositionedEdge): boolean =>
          candidate.label?.text === text,
      );
      if (edge === undefined || edge.label === null) {
        throw new Error(`Expected the ${text} edge`);
      }
      return edge;
    };
    /** The screen-horizontal track lane a chip is centred on. */
    const laneOf = (text: string): number => {
      const horizontal: readonly OwnRun[] = owningRuns(edgeOf(text)).filter(
        (run: OwnRun): boolean => run.horizontal,
      );
      expect(horizontal.length).toBeGreaterThan(0);
      return horizontal[0].fixed;
    };
    const trackGap: number = METRICS.edgeTrackGap ?? 12;
    const upper: number = laneOf("next step");
    const labelled: number = laneOf("merge");
    const upperLabel: FlowPositionedLabel = edgeOf("next step").label as FlowPositionedLabel;
    const lowerLabel: FlowPositionedLabel = edgeOf("merge").label as FlowPositionedLabel;

    // Two adjacent labelled lanes: both chip halves plus the 2px clearance.
    expect(labelled - upper).toBeGreaterThanOrEqual(
      upperLabel.height / 2 + lowerLabel.height / 2 + 2 - 0.01,
    );
    // The chips themselves stay clear...
    expect(
      overlaps(rectOfLabel(upperLabel), rectOfLabel(lowerLabel)),
    ).toBe(false);
    // ...and each chip keeps 2px from the other lane's line.
    expect(lowerLabel.y - upper).toBeGreaterThanOrEqual(2 - 0.01);
    expect(
      labelled - (upperLabel.y + upperLabel.height),
    ).toBeGreaterThanOrEqual(2 - 0.01);

    // The next lane below the chip is pushed off the baseline as well.
    const lowerLane: number = Math.min(
      ...layout.edges
        .filter((edge: FlowPositionedEdge): boolean => edge.id !== edgeOf("merge").id)
        .flatMap((edge: FlowPositionedEdge): number[] =>
          usableRuns(edge, METRICS)
            .filter(
              (run: OwnRun): boolean =>
                run.horizontal && run.fixed > labelled + 5,
            )
            .map((run: OwnRun): number => run.fixed),
        ),
    );
    expect(lowerLane - labelled).toBeGreaterThan(trackGap + 1e-6);
    expect(
      lowerLane - (lowerLabel.y + lowerLabel.height),
    ).toBeGreaterThanOrEqual(2 - 0.01);
    // Lane order is preserved: upper chip, its chip, the pushed lane.
    expect(upper).toBeLessThan(labelled);
    expect(labelled).toBeLessThan(lowerLane);
  });

  test("routes long, back, parallel, crossing, self, and disconnected edges clear of nodes", () => {
    const source: string = [
      "flowchart TB",
      "  A[Start] --> B[Middle]",
      "  B --> C[End]",
      "  A --> C",
      "  C --> A",
      "  A --> D[Side]",
      "  B --> D",
      "  A --> B",
      "  D --> D",
      "  E[Alone]",
    ].join("\n");
    const layout: FlowLayout = layoutOf(source);

    expectFiniteLayout(layout);
    expectEdgeRoutingClear(layout);
    expect(
      layout.edges.some((edge: FlowPositionedEdge): boolean => edge.back),
    ).toBe(true);
    expect(
      layout.edges.some((edge: FlowPositionedEdge): boolean => edge.selfLoop),
    ).toBe(true);
    expect(JSON.stringify(layout)).toBe(JSON.stringify(layoutOf(source)));
  });

  test("keeps side-by-side group boxes in separate lanes", () => {
    const source: string = [
      "flowchart TB",
      "  subgraph one[Group One]",
      "    A1[One first]",
      "    A2[One second]",
      "  end",
      "  subgraph two[Group Two]",
      "    B1[Two first]",
      "    B2[Two second]",
      "  end",
      "  subgraph three[Group Three]",
      "    C1[Three first]",
      "    C2[Three second]",
      "  end",
      "  A1 --> B1",
      "  B1 --> C1",
      "  A2 --> C2",
      "  C2 --> B2",
      "  Z[Ungrouped] --> A1",
    ].join("\n");
    const layout: FlowLayout = layoutOf(source);

    expect(layout.groups).toHaveLength(3);
    expectFiniteLayout(layout);
    expectFlatGroupLanes(layout);
    expect(JSON.stringify(layout)).toBe(JSON.stringify(layoutOf(source)));
  });

  test("nests child group boxes inside their parent", () => {
    const source: string = [
      "flowchart TB",
      "  subgraph outer[Outer]",
      "    subgraph inner[Inner]",
      "      A[Inside]",
      "    end",
      "    B[Outer node]",
      "  end",
      "  C[Outside]",
    ].join("\n");
    const layout: FlowLayout = layoutOf(source);

    const outer = layout.groups.find(
      (group): boolean => group.id === "outer",
    );
    const inner = layout.groups.find(
      (group): boolean => group.id === "inner",
    );
    if (outer === undefined || inner === undefined) {
      throw new Error("Expected both nested groups");
    }
    expect(contains(rectOfGroup(outer), rectOfGroup(inner))).toBe(true);
    expect(
      contains(rectOfGroup(inner), rectOfNode(nodeById(layout, "A"))),
    ).toBe(true);
    expect(
      contains(rectOfGroup(outer), rectOfNode(nodeById(layout, "B"))),
    ).toBe(true);
    expect(
      contains(rectOfGroup(outer), rectOfNode(nodeById(layout, "C"))),
    ).toBe(false);
    expectFiniteLayout(layout);
  });

  test("spaces a wide mixed-shape rank and fits its text", () => {
    const source: string = [
      "flowchart TB",
      "  R[Root] --> A[Short]",
      "  R --> B{A wider decision}",
      "  R --> C[(Stored data)]",
      "  R --> D[A much longer label that will wrap across the node width]",
      "  R --> E[Fifth]",
      "  R --> F[Sixth]",
    ].join("\n");
    const layout: FlowLayout = layoutOf(source);

    expectFiniteLayout(layout);
    expectNoNodeOverlap(layout);
    expectRankAndCrossSpacing(layout);
    expectNodeTextFits(layout);
    expect(
      layout.nodes.filter(
        (node: FlowPositionedNode): boolean => node.rank === 1,
      ),
    ).toHaveLength(6);
  });

  test("lays out a dense synthetic graph with no overlaps", () => {
    const lines: string[] = ["flowchart TB"];
    const nodeCount: number = 26;
    for (let index: number = 0; index < nodeCount; index += 1) {
      if (index % 7 === 0) {
        lines.push(`  N${index}{Node ${index}}`);
      } else if (index % 5 === 0) {
        lines.push(`  N${index}[(Node ${index})]`);
      } else {
        lines.push(`  N${index}[Node ${index}]`);
      }
    }
    for (let index: number = 0; index < nodeCount - 1; index += 1) {
      lines.push(`  N${index} --> N${index + 1}`);
    }
    for (let index: number = 0; index < 16; index += 1) {
      const from: number = index % (nodeCount - 5);
      const to: number = from + 3 + (index % 4);
      lines.push(`  N${from} -->|step ${index}| N${to}`);
    }
    lines.push(`  N${nodeCount - 1} -.-> N0`);
    const source: string = lines.join("\n");

    const layout: FlowLayout = layoutOf(source);

    expect(layout.nodes).toHaveLength(nodeCount);
    expect(layout.edges.length).toBeGreaterThanOrEqual(35);
    expectFiniteLayout(layout);
    expectNoNodeOverlap(layout);
    expectLabelCollisionSafety(layout);
    expect(expectLabelsCentred(layout)).toBe(labelsOf(layout).length);
    expectEdgeRoutingClear(layout);
    expect(JSON.stringify(layout)).toBe(JSON.stringify(layoutOf(source)));
  });
});
