/**
 * Layout invariants proved on synthetic flowcharts authored for these tests.
 *
 * Every fixture is written here, not copied from the local docs tree. The
 * checks use metric fields and geometric relationships, never exact pixel
 * coordinates, so tuning the metrics does not invalidate them.
 */
import { describe, expect, test } from "vitest";
import { layoutFlowchart } from "./layout";
import { DEFAULT_FLOW_METRICS } from "./metrics";
import { parseMermaidFlowchart } from "./parse-mermaid";
import { measureBlock, measureLineWidth } from "./text";
import type {
  FlowDirection,
  FlowDocument,
  FlowEdge,
  FlowEndpoint,
  FlowGroup,
  FlowLayout,
  FlowMetrics,
  FlowNode,
  FlowParseResult,
  FlowPoint,
  FlowPositionedEdge,
  FlowPositionedGroup,
  FlowPositionedLabel,
  FlowPositionedNode,
  FlowShape,
} from "./types";

const METRICS: FlowMetrics = DEFAULT_FLOW_METRICS;
const EPSILON: number = 1e-6;

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

interface Segment {
  readonly a: FlowPoint;
  readonly b: FlowPoint;
}

function documentOf(source: string): FlowDocument {
  const result: FlowParseResult = parseMermaidFlowchart(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function layoutOf(source: string): FlowLayout {
  return layoutFlowchart(documentOf(source), METRICS);
}

function nodeBox(node: FlowPositionedNode): Box {
  return {
    minX: node.x,
    minY: node.y,
    maxX: node.x + node.width,
    maxY: node.y + node.height,
  };
}

function groupBox(group: FlowPositionedGroup): Box {
  return {
    minX: group.x,
    minY: group.y,
    maxX: group.x + group.width,
    maxY: group.y + group.height,
  };
}

function labelBox(label: FlowPositionedLabel): Box {
  return {
    minX: label.x,
    minY: label.y,
    maxX: label.x + label.width,
    maxY: label.y + label.height,
  };
}

/** The title band a group reserves at the top of its box in TB layouts. */
function titleBand(group: FlowPositionedGroup, metrics: FlowMetrics): Box {
  return {
    minX: group.x,
    minY: group.y,
    maxX: group.x + group.width,
    maxY: group.y + metrics.groupLabelHeight,
  };
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.minX < b.maxX - EPSILON &&
    b.minX < a.maxX - EPSILON &&
    a.minY < b.maxY - EPSILON &&
    b.minY < a.maxY - EPSILON
  );
}

function boxContains(outer: Box, inner: Box): boolean {
  return (
    inner.minX >= outer.minX - EPSILON &&
    inner.minY >= outer.minY - EPSILON &&
    inner.maxX <= outer.maxX + EPSILON &&
    inner.maxY <= outer.maxY + EPSILON
  );
}

function segmentsOf(edge: FlowPositionedEdge): readonly Segment[] {
  const segments: Segment[] = [];
  for (let index: number = 1; index < edge.points.length; index += 1) {
    segments.push({ a: edge.points[index - 1], b: edge.points[index] });
  }
  return segments;
}

function isOrthogonal(segment: Segment): boolean {
  return (
    Math.abs(segment.a.x - segment.b.x) < EPSILON ||
    Math.abs(segment.a.y - segment.b.y) < EPSILON
  );
}

/**
 * Whether a segment enters a box's interior. Touching a border or running
 * along it is not an entry: edges attach to node and group borders.
 */
function segmentHitsBoxInterior(segment: Segment, box: Box): boolean {
  const vertical: boolean = Math.abs(segment.a.x - segment.b.x) < EPSILON;
  const horizontal: boolean = Math.abs(segment.a.y - segment.b.y) < EPSILON;
  if (!vertical && !horizontal) {
    // A diagonal is a routing defect on its own; treat its bbox as a hit.
    return boxesOverlap(
      {
        minX: Math.min(segment.a.x, segment.b.x),
        minY: Math.min(segment.a.y, segment.b.y),
        maxX: Math.max(segment.a.x, segment.b.x),
        maxY: Math.max(segment.a.y, segment.b.y),
      },
      box,
    );
  }
  if (vertical) {
    const x: number = segment.a.x;
    if (x <= box.minX + EPSILON || x >= box.maxX - EPSILON) {
      return false;
    }
    const low: number = Math.min(segment.a.y, segment.b.y);
    const high: number = Math.max(segment.a.y, segment.b.y);
    return Math.min(high, box.maxY) - Math.max(low, box.minY) > EPSILON;
  }
  const y: number = segment.a.y;
  if (y <= box.minY + EPSILON || y >= box.maxY - EPSILON) {
    return false;
  }
  const low: number = Math.min(segment.a.x, segment.b.x);
  const high: number = Math.max(segment.a.x, segment.b.x);
  return Math.min(high, box.maxX) - Math.max(low, box.minX) > EPSILON;
}

function endpointNodeIds(edge: FlowPositionedEdge): ReadonlySet<string> {
  const ids: Set<string> = new Set<string>();
  if (edge.from.kind === "node") {
    ids.add(edge.from.id);
  }
  if (edge.to.kind === "node") {
    ids.add(edge.to.id);
  }
  return ids;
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
  }
  for (const group of layout.groups) {
    for (const value of [group.x, group.y, group.width, group.height]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(group.width).toBeGreaterThan(0);
    expect(group.height).toBeGreaterThan(0);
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

function expectNodesInsideCanvas(layout: FlowLayout): void {
  for (const node of layout.nodes) {
    const box: Box = nodeBox(node);
    expect(box.minX).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.minY).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.maxX).toBeLessThanOrEqual(layout.width + EPSILON);
    expect(box.maxY).toBeLessThanOrEqual(layout.height + EPSILON);
  }
}

function expectNoNodeOverlap(layout: FlowLayout): void {
  for (let i: number = 0; i < layout.nodes.length; i += 1) {
    for (let j: number = i + 1; j < layout.nodes.length; j += 1) {
      expect(
        boxesOverlap(nodeBox(layout.nodes[i]), nodeBox(layout.nodes[j])),
      ).toBe(false);
    }
  }
}

function expectNoEdgeThroughUnrelatedNodes(layout: FlowLayout): void {
  for (const edge of layout.edges) {
    const allowed: ReadonlySet<string> = endpointNodeIds(edge);
    for (const segment of segmentsOf(edge)) {
      expect(isOrthogonal(segment)).toBe(true);
      for (const node of layout.nodes) {
        if (allowed.has(node.id)) {
          continue;
        }
        expect(segmentHitsBoxInterior(segment, nodeBox(node))).toBe(false);
      }
    }
  }
}

function labelsOf(layout: FlowLayout): readonly FlowPositionedLabel[] {
  return layout.edges
    .map((edge: FlowPositionedEdge): FlowPositionedLabel | null => edge.label)
    .filter((label): label is FlowPositionedLabel => label !== null);
}

function expectLabelsClear(layout: FlowLayout): void {
  const labels: readonly FlowPositionedLabel[] = labelsOf(layout);
  const labeledEdges: number = layout.edges.filter(
    (edge: FlowPositionedEdge): boolean => edge.label !== null,
  ).length;
  // A label is never dropped.
  expect(labels).toHaveLength(labeledEdges);

  for (const label of labels) {
    const box: Box = labelBox(label);
    expect(Number.isFinite(box.minX)).toBe(true);
    expect(Number.isFinite(box.minY)).toBe(true);
    expect(box.minX).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.minY).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.maxX).toBeLessThanOrEqual(layout.width + EPSILON);
    expect(box.maxY).toBeLessThanOrEqual(layout.height + EPSILON);
    for (const node of layout.nodes) {
      expect(boxesOverlap(box, nodeBox(node))).toBe(false);
    }
  }
  for (let i: number = 0; i < labels.length; i += 1) {
    for (let j: number = i + 1; j < labels.length; j += 1) {
      expect(boxesOverlap(labelBox(labels[i]), labelBox(labels[j]))).toBe(false);
    }
  }
}

function expectDeterministic(source: string): FlowLayout {
  const first: FlowLayout = layoutOf(source);
  const second: FlowLayout = layoutOf(source);
  expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  return first;
}

/** Every label box must match its wrapped text plus the chip padding. */
function expectLabelGeometry(layout: FlowLayout): void {
  const labels: readonly FlowPositionedLabel[] = labelsOf(layout);
  expect(labels.length).toBeGreaterThan(0);
  let wrapped: boolean = false;
  for (const label of labels) {
    const block = measureBlock(
      label.lines,
      METRICS.edgeLabelFontSize,
      METRICS.edgeLabelLineHeight,
      METRICS.edgeLabelCharWidth,
    );
    // Width always follows the text, never the line count: the old LR/RL
    // bug swapped the chip's width and height.
    expect(label.width).toBeGreaterThanOrEqual(
      block.width + METRICS.edgeLabelPaddingX * 2 - EPSILON,
    );
    expect(label.height).toBeCloseTo(
      label.lines.length * METRICS.edgeLabelLineHeight +
        METRICS.edgeLabelPaddingY * 2,
      6,
    );
    for (const line of label.lines) {
      expect(
        measureLineWidth(
          line,
          METRICS.edgeLabelFontSize,
          METRICS.edgeLabelCharWidth,
        ),
      ).toBeLessThanOrEqual(
        METRICS.maxEdgeLabelWidth - METRICS.edgeLabelPaddingX * 2 + EPSILON,
      );
    }
    if (label.lines.length > 1) {
      wrapped = true;
    }
    const box: Box = labelBox(label);
    expect(box.minX).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.minY).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.maxX).toBeLessThanOrEqual(layout.width + EPSILON);
    expect(box.maxY).toBeLessThanOrEqual(layout.height + EPSILON);
  }
  expect(wrapped).toBe(true);
}

function crossStart(node: FlowPositionedNode, horizontal: boolean): number {
  return horizontal ? node.y : node.x;
}

function crossEnd(node: FlowPositionedNode, horizontal: boolean): number {
  return horizontal ? node.y + node.height : node.x + node.width;
}

function expectSameRankSpacing(layout: FlowLayout): void {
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
    const sorted: readonly FlowPositionedNode[] = [...nodes].sort(
      (a: FlowPositionedNode, b: FlowPositionedNode): number =>
        crossStart(a, horizontal) - crossStart(b, horizontal),
    );
    for (let index: number = 1; index < sorted.length; index += 1) {
      const previous: FlowPositionedNode = sorted[index - 1];
      const current: FlowPositionedNode = sorted[index];
      const gap: number =
        crossStart(current, horizontal) - crossEnd(previous, horizontal);
      expect(gap).toBeGreaterThanOrEqual(METRICS.nodeGap - EPSILON);
      if (
        previous.groupId !== null &&
        current.groupId !== null &&
        previous.groupId !== current.groupId
      ) {
        expect(gap).toBeGreaterThanOrEqual(
          METRICS.nodeGap + METRICS.groupGap - EPSILON,
        );
      }
    }
  }
}

function expectNodeSizes(layout: FlowLayout): void {
  for (const node of layout.nodes) {
    expect(node.width).toBeGreaterThanOrEqual(METRICS.minNodeWidth - EPSILON);
    expect(node.height).toBeGreaterThanOrEqual(METRICS.minNodeHeight - EPSILON);
  }
}

function expectLabelsWrapped(layout: FlowLayout): void {
  const maxTextWidth: number =
    METRICS.maxNodeWidth - METRICS.labelPaddingX * 2;
  for (const node of layout.nodes) {
    if (node.shape !== "rectangle") {
      // A diamond scales past maxNodeWidth by design.
      continue;
    }
    expect(node.width).toBeLessThanOrEqual(METRICS.maxNodeWidth + EPSILON);
    expect(node.lines.length).toBeGreaterThan(0);
    for (const line of node.lines) {
      expect(
        measureLineWidth(line, METRICS.labelFontSize, METRICS.labelCharWidth),
      ).toBeLessThanOrEqual(maxTextWidth + EPSILON);
    }
  }
}

function membersOfGroup(document: FlowDocument, groupId: string): Set<string> {
  const members: Set<string> = new Set<string>();
  const visit = (id: string): void => {
    for (const node of document.nodes) {
      if (node.groupId === id) {
        members.add(node.id);
      }
    }
    for (const group of document.groups) {
      if (group.parentId === id) {
        visit(group.id);
      }
    }
  };
  visit(groupId);
  return members;
}

function isAncestor(
  document: FlowDocument,
  ancestorId: string,
  groupId: string,
): boolean {
  let current: string | null = groupId;
  const seen: Set<string> = new Set<string>();
  while (current !== null && !seen.has(current)) {
    if (current === ancestorId) {
      return true;
    }
    seen.add(current);
    const group: FlowGroup | undefined = document.groups.find(
      (candidate: FlowGroup): boolean => candidate.id === current,
    );
    current = group?.parentId ?? null;
  }
  return false;
}

function expectGroupLanes(document: FlowDocument, layout: FlowLayout): void {
  const groups: readonly FlowPositionedGroup[] = layout.groups;
  // Every group box stays inside the canvas.
  for (const group of groups) {
    const box: Box = groupBox(group);
    expect(box.minX).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.minY).toBeGreaterThanOrEqual(-EPSILON);
    expect(box.maxX).toBeLessThanOrEqual(layout.width + EPSILON);
    expect(box.maxY).toBeLessThanOrEqual(layout.height + EPSILON);
  }

  // Unrelated group boxes never overlap; a nested child stays inside its parent.
  for (let i: number = 0; i < groups.length; i += 1) {
    for (let j: number = i + 1; j < groups.length; j += 1) {
      const a: FlowPositionedGroup = groups[i];
      const b: FlowPositionedGroup = groups[j];
      if (isAncestor(document, a.id, b.id)) {
        expect(boxContains(groupBox(a), groupBox(b))).toBe(true);
      } else if (isAncestor(document, b.id, a.id)) {
        expect(boxContains(groupBox(b), groupBox(a))).toBe(true);
      } else {
        expect(boxesOverlap(groupBox(a), groupBox(b))).toBe(false);
      }
    }
  }

  for (const group of groups) {
    const members: ReadonlySet<string> = membersOfGroup(document, group.id);
    expect(members.size).toBeGreaterThan(0);
    for (const node of layout.nodes) {
      if (members.has(node.id)) {
        expect(boxContains(groupBox(group), nodeBox(node))).toBe(true);
      } else {
        expect(boxesOverlap(groupBox(group), nodeBox(node))).toBe(false);
      }
    }
  }
}

function expectTitleBandsClear(
  layout: FlowLayout,
  metrics: FlowMetrics,
): void {
  const labels: readonly FlowPositionedLabel[] = labelsOf(layout);
  for (const group of layout.groups) {
    const band: Box = titleBand(group, metrics);
    for (const node of layout.nodes) {
      expect(boxesOverlap(band, nodeBox(node))).toBe(false);
    }
    for (const label of labels) {
      expect(boxesOverlap(band, labelBox(label))).toBe(false);
    }
  }
}

function endpoint(id: string): FlowEndpoint {
  return { kind: "node", id };
}

function positionedNode(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
): FlowPositionedNode {
  return {
    id,
    shape: "rectangle",
    groupId: null,
    lines: [id],
    x,
    y,
    width,
    height,
    rank: 0,
    order: 0,
  };
}

function flowNode(
  id: string,
  groupId: string | null,
  shape: FlowShape = "rectangle",
): FlowNode {
  const label: string = `Node ${id}`;
  return { id, label, lines: [label], shape, groupId };
}

function flowEdge(
  id: string,
  from: string,
  to: string,
  label: string | null,
): FlowEdge {
  return {
    id,
    from: endpoint(from),
    to: endpoint(to),
    label,
    lines: label === null ? [] : [label],
    line: "solid",
    arrow: true,
  };
}

function nestedDocument(): FlowDocument {
  return {
    direction: "TB",
    title: null,
    nodes: [
      flowNode("P1", "outer"),
      flowNode("C1", "inner"),
      flowNode("C2", "inner", "diamond"),
      flowNode("P2", "outer"),
      flowNode("F1", null),
    ],
    edges: [
      flowEdge("e0", "P1", "C1", "into child"),
      flowEdge("e1", "C1", "C2", "child chain"),
      flowEdge("e2", "C2", "P2", "out of child"),
      flowEdge("e3", "P2", "F1", "to free"),
    ],
    groups: [
      { id: "outer", label: "Outer group", lines: ["Outer group"], parentId: null },
      { id: "inner", label: "Inner group", lines: ["Inner group"], parentId: "outer" },
    ],
  };
}

describe("invariant helpers", () => {
  test("a segment entering a box interior is a hit; border contact is not", () => {
    const box: Box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

    expect(
      segmentHitsBoxInterior({ a: { x: 5, y: -5 }, b: { x: 5, y: 15 } }, box),
    ).toBe(true);
    expect(
      segmentHitsBoxInterior({ a: { x: -5, y: 5 }, b: { x: 15, y: 5 } }, box),
    ).toBe(true);
    expect(
      segmentHitsBoxInterior({ a: { x: 0, y: -5 }, b: { x: 0, y: 15 } }, box),
    ).toBe(false);
    expect(
      segmentHitsBoxInterior({ a: { x: -5, y: 0 }, b: { x: 15, y: 0 } }, box),
    ).toBe(false);
    expect(
      segmentHitsBoxInterior({ a: { x: 12, y: -5 }, b: { x: 12, y: 15 } }, box),
    ).toBe(false);
  });

  test("touching boxes do not count as overlapping", () => {
    expect(
      boxesOverlap(
        { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        { minX: 10, minY: 0, maxX: 20, maxY: 10 },
      ),
    ).toBe(false);
    expect(
      boxesOverlap(
        { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        { minX: 9, minY: 9, maxX: 20, maxY: 20 },
      ),
    ).toBe(true);
  });

  test("the routing invariant rejects an edge through an unrelated node", () => {
    const layout: FlowLayout = {
      direction: "TB",
      width: 200,
      height: 200,
      bounds: { minX: 0, minY: 0, maxX: 200, maxY: 200, width: 200, height: 200 },
      nodes: [
        positionedNode("A", 0, 0, 40, 40),
        positionedNode("B", 100, 0, 40, 40),
        // Sits between A and B, in the way of the routed segment.
        positionedNode("C", 40, 10, 40, 40),
      ],
      edges: [
        {
          id: "e0",
          from: endpoint("A"),
          to: endpoint("B"),
          line: "solid",
          arrow: true,
          back: false,
          selfLoop: false,
          points: [
            { x: 40, y: 20 },
            { x: 100, y: 20 },
          ],
          path: "M 40 20 L 100 20",
          label: null,
        },
      ],
      groups: [],
    };

    expect(() => expectNoEdgeThroughUnrelatedNodes(layout)).toThrow();
  });
});

const LABEL_COLLISION_GRAPH: string = [
  "flowchart TB",
  "  Start[Start] -->|open| Decide{Choose}",
  "  Decide -->|left| Left[Left path]",
  "  Decide -->|right| Right[Right path]",
  "  Left -->|merge left| Merge[Merge]",
  "  Right -->|merge right| Merge",
  "  Merge -->|finish| End[End]",
  "  Start -->|skip ahead| End",
  "  Left -->|cross over| Right",
  "  Start -->|wide fan| Right",
].join("\n");

const ROUTING_GRAPH: string = [
  "flowchart TB",
  "  A[Start] --> B[Middle]",
  "  B --> C[End]",
  "  C --> A",
  "  A --> C",
  "  A -.-> C",
  "  A --> D[Side]",
  "  D --> B",
  "  B --> D",
  "  D --> D",
  "  E[Loose one]",
  "  F[Loose two]",
].join("\n");

const GROUP_LANES_GRAPH: string = [
  "flowchart TB",
  "  subgraph alpha[Alpha group]",
  "    A1[Alpha one] --> A2[Alpha two]",
  "  end",
  "  subgraph beta[Beta group]",
  "    B1[Beta one] --> B2[Beta two]",
  "  end",
  "  subgraph gamma[Gamma group]",
  "    G1[Gamma one] --> G2[Gamma two]",
  "  end",
  "  A2 --> B2",
  "  B2 --> G2",
  "  G2 --> A2",
  "  A1 --> U1[Free one]",
  "  U1 --> B2",
  "  C1[Free two]",
].join("\n");

const WIDE_FANOUT_GRAPH: string = [
  "flowchart TB",
  "  Root[Root node] --> S1[Short]",
  "  Root --> S2{A decision with a fairly long label}",
  "  Root --> S3[(Store)]",
  "  Root --> S4[A very long node label that has to wrap across lines inside the width budget]",
  "  Root --> S5[Medium label]",
  "  Root --> S6[Mid]",
  "  Root --> S7[Tiny]",
  "  S1 --> Tail[Tail]",
  "  S2 --> Tail",
  "  S3 --> Tail",
  "  S4 --> Tail",
  "  S5 --> Tail",
  "  S6 --> Tail",
  "  S7 --> Tail",
].join("\n");

function denseGraphSource(): string {
  const layerSizes: readonly number[] = [5, 6, 6, 6, 5];
  const lines: string[] = ["flowchart TB"];
  const idsByLayer: string[][] = [];
  let nodeCount: number = 0;
  for (const size of layerSizes) {
    const ids: string[] = [];
    for (let index: number = 0; index < size; index += 1) {
      const id: string = `N${nodeCount}`;
      const shape: string =
        nodeCount % 11 === 0
          ? `[(Store ${nodeCount})]`
          : nodeCount % 7 === 0
            ? `{Decision ${nodeCount}}`
            : `[Node ${nodeCount}]`;
      lines.push(`  ${id}${shape}`);
      ids.push(id);
      nodeCount += 1;
    }
    idsByLayer.push(ids);
  }
  let edgeCount: number = 0;
  const addEdge = (from: string, to: string, dotted: boolean): void => {
    lines.push(
      `  ${from} ${dotted ? "-.->" : "-->"}|edge ${edgeCount}| ${to}`,
    );
    edgeCount += 1;
  };
  for (let layer: number = 0; layer < idsByLayer.length - 1; layer += 1) {
    const current: readonly string[] = idsByLayer[layer];
    const next: readonly string[] = idsByLayer[layer + 1];
    for (let index: number = 0; index < current.length; index += 1) {
      addEdge(current[index], next[index % next.length], false);
      if ((index + layer) % 3 === 0) {
        addEdge(current[index], next[(index + 2) % next.length], true);
      }
      if (index % 2 === 0) {
        addEdge(current[index], next[(index + 1) % next.length], false);
      }
    }
  }
  addEdge(
    idsByLayer[idsByLayer.length - 1][0],
    idsByLayer[0][0],
    true,
  );
  addEdge(idsByLayer[0][1], idsByLayer[idsByLayer.length - 1][2], true);
  return lines.join("\n");
}

describe("layout invariants: edge labels", () => {
  test("keeps every label inside the canvas and clear of nodes and other labels", () => {
    const layout: FlowLayout = layoutOf(LABEL_COLLISION_GRAPH);

    expectFiniteLayout(layout);
    expectLabelsClear(layout);
  });

  test("is deterministic for a graph with fan-out, fan-in, and a long labeled edge", () => {
    const layout: FlowLayout = expectDeterministic(LABEL_COLLISION_GRAPH);

    expect(labelsOf(layout).length).toBeGreaterThan(0);
  });
});

describe("layout invariants: edge routing", () => {
  test("routes long, back, parallel, crossing, self-loop, and isolated edges clear of unrelated nodes", () => {
    const layout: FlowLayout = layoutOf(ROUTING_GRAPH);

    // The fixture really exercises the hard cases.
    expect(layout.edges.some((edge: FlowPositionedEdge): boolean => edge.back)).toBe(
      true,
    );
    expect(
      layout.edges.some((edge: FlowPositionedEdge): boolean => edge.selfLoop),
    ).toBe(true);
    const pairCounts: Map<string, number> = new Map<string, number>();
    for (const edge of layout.edges) {
      const key: string = `${edge.from.id}->${edge.to.id}`;
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    }
    expect(
      [...pairCounts.values()].some((count: number): boolean => count >= 2),
    ).toBe(true);
    const touched: Set<string> = new Set<string>();
    for (const edge of layout.edges) {
      if (edge.from.kind === "node") {
        touched.add(edge.from.id);
      }
      if (edge.to.kind === "node") {
        touched.add(edge.to.id);
      }
    }
    expect(layout.nodes.some((node: FlowPositionedNode): boolean => !touched.has(node.id))).toBe(
      true,
    );

    expectFiniteLayout(layout);
    expectNodesInsideCanvas(layout);
    expectNoNodeOverlap(layout);
    expectNoEdgeThroughUnrelatedNodes(layout);
  });

  test("draws a self loop outside its own node", () => {
    const layout: FlowLayout = layoutOf(ROUTING_GRAPH);
    const selfEdges: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean => edge.selfLoop,
    );

    expect(selfEdges.length).toBeGreaterThan(0);
    for (const edge of selfEdges) {
      const own: FlowPositionedNode | undefined = layout.nodes.find(
        (node: FlowPositionedNode): boolean => node.id === edge.from.id,
      );
      if (own === undefined) {
        throw new Error(`Expected the self-loop node ${edge.from.id}`);
      }
      const box: Box = nodeBox(own);
      for (const segment of segmentsOf(edge)) {
        expect(segmentHitsBoxInterior(segment, box)).toBe(false);
      }
      const outside: boolean = edge.points.some(
        (point: FlowPoint): boolean =>
          point.x < box.minX - EPSILON ||
          point.x > box.maxX + EPSILON ||
          point.y < box.minY - EPSILON ||
          point.y > box.maxY + EPSILON,
      );
      expect(outside).toBe(true);
    }
  });

  test("is deterministic with cycles and disconnected nodes", () => {
    expectDeterministic(ROUTING_GRAPH);
  });
});

describe("layout invariants: group lanes", () => {
  test("keeps interleaved group boxes disjoint and their members contained", () => {
    const layout: FlowLayout = layoutOf(GROUP_LANES_GRAPH);

    expect(layout.groups).toHaveLength(3);
    const groupsByRank: Map<number, Set<string>> = new Map<number, Set<string>>();
    for (const node of layout.nodes) {
      if (node.groupId === null) {
        continue;
      }
      const set: Set<string> = groupsByRank.get(node.rank) ?? new Set<string>();
      set.add(node.groupId);
      groupsByRank.set(node.rank, set);
    }
    // Members of different groups share at least one rank (interleaved lanes).
    expect(
      [...groupsByRank.values()].some((set: Set<string>): boolean => set.size >= 2),
    ).toBe(true);

    expectFiniteLayout(layout);
    expectNoNodeOverlap(layout);
    expectGroupLanes(documentOf(GROUP_LANES_GRAPH), layout);
    expectTitleBandsClear(layout, METRICS);
    expectNoEdgeThroughUnrelatedNodes(layout);
  });

  test("nests a child group inside its parent without enclosing foreign nodes", () => {
    const document: FlowDocument = nestedDocument();
    const layout: FlowLayout = layoutFlowchart(document, METRICS);
    const again: FlowLayout = layoutFlowchart(nestedDocument(), METRICS);

    expect(JSON.stringify(layout)).toBe(JSON.stringify(again));
    expectFiniteLayout(layout);
    expectNoNodeOverlap(layout);
    expectGroupLanes(document, layout);
    expectTitleBandsClear(layout, METRICS);

    const outer: FlowPositionedGroup | undefined = layout.groups.find(
      (group: FlowPositionedGroup): boolean => group.id === "outer",
    );
    const inner: FlowPositionedGroup | undefined = layout.groups.find(
      (group: FlowPositionedGroup): boolean => group.id === "inner",
    );
    if (outer === undefined || inner === undefined) {
      throw new Error("Expected both nested group boxes");
    }
    expect(boxContains(groupBox(outer), groupBox(inner))).toBe(true);
  });

  test("keeps group boxes disjoint in the mirrored BT direction", () => {
    const source: string = GROUP_LANES_GRAPH.replace(
      "flowchart TB",
      "flowchart BT",
    );
    const layout: FlowLayout = layoutOf(source);

    expectFiniteLayout(layout);
    expectNoNodeOverlap(layout);
    expectGroupLanes(documentOf(source), layout);
  });
});

describe("layout invariants: spacing and mixed shapes", () => {
  test("keeps a wide mixed fan-out free of node overlaps with nodeGap spacing", () => {
    for (const direction of ["TB", "LR"] as const) {
      const source: string = WIDE_FANOUT_GRAPH.replace(
        "flowchart TB",
        `flowchart ${direction}`,
      );
      const layout: FlowLayout = layoutOf(source);

      expectFiniteLayout(layout);
      expectNoNodeOverlap(layout);
      expectSameRankSpacing(layout);
      expectNodeSizes(layout);
      expectLabelsWrapped(layout);
      expectLabelsClear(layout);
      expectNoEdgeThroughUnrelatedNodes(layout);
    }
  });

  test("is deterministic for a wide fan-out", () => {
    expectDeterministic(WIDE_FANOUT_GRAPH);
  });
});

describe("layout invariants: dense graph", () => {
  test("lays out a dense labeled graph without collisions or edge-through-node hits", () => {
    const source: string = denseGraphSource();
    const startedAt: number = performance.now();
    const layout: FlowLayout = layoutOf(source);
    const duration: number = performance.now() - startedAt;

    expect(layout.nodes.length).toBeGreaterThanOrEqual(25);
    expect(layout.nodes.length).toBeLessThanOrEqual(35);
    const edgeCount: number = layout.edges.length;
    expect(edgeCount).toBeGreaterThanOrEqual(35);
    expect(edgeCount).toBeLessThanOrEqual(50);
    expect(duration).toBeLessThan(10_000);

    expectFiniteLayout(layout);
    expectNodesInsideCanvas(layout);
    expectNoNodeOverlap(layout);
    expectLabelsClear(layout);
    expectNoEdgeThroughUnrelatedNodes(layout);
    expectLabelsWrapped(layout);
  });

  test("is deterministic for a dense graph", () => {
    expectDeterministic(denseGraphSource());
  });
});

const DIRECTIONS: readonly FlowDirection[] = ["TB", "TD", "BT", "LR", "RL"];

function inDirection(source: string, direction: FlowDirection): string {
  return source.replace(/^flowchart \w+/, `flowchart ${direction}`);
}

/** Decision, fan-out, same-rank, and multi-rank edges with long labels. */
const DIRECTION_LABEL_GRAPH: string = [
  "flowchart TB",
  "  Start[Start] -->|open| Decide{Choose}",
  "  Decide -->|a much longer branch label that has to wrap across lines| Left[Left path]",
  "  Decide -->|right| Right[Right path]",
  "  Left -->|merge left with a fairly long label| Merge[Merge]",
  "  Right -->|merge right| Merge",
  "  Merge -->|finish| End[End]",
  "  Start -->|skip ahead| End",
  "  Left -->|cross to right| Right",
].join("\n");

/** Two groups with internal, cross-group, and outgoing labeled edges. */
const DIRECTION_GROUP_TITLE_GRAPH: string = [
  "flowchart TB",
  "  subgraph alpha[Alpha group]",
  "    A1[Alpha one] -->|inside alpha| A2[Alpha two]",
  "  end",
  "  subgraph beta[Beta group]",
  "    B1[Beta one] -->|inside beta| B2[Beta two]",
  "  end",
  "  A2 -->|cross group edge| B2",
  "  B2 -->|back to alpha| A1",
  "  A1 -->|long outgoing label that wraps across the group boundary| U1[Free one]",
].join("\n");

describe("layout invariants: label geometry in every direction", () => {
  test("sizes every label chip from its wrapped text and keeps it in bounds", () => {
    for (const direction of DIRECTIONS) {
      const layout: FlowLayout = layoutOf(
        inDirection(DIRECTION_LABEL_GRAPH, direction),
      );

      expect(layout.direction).toBe(direction);
      expectFiniteLayout(layout);
      expectLabelGeometry(layout);
      expectLabelsClear(layout);
    }
  });

  test("is deterministic for the labeled graph in every direction", () => {
    for (const direction of DIRECTIONS) {
      expectDeterministic(inDirection(DIRECTION_LABEL_GRAPH, direction));
    }
  });
});

describe("layout invariants: direction-aware group title clearance", () => {
  test("keeps labels and nodes out of the title band in every direction", () => {
    for (const direction of DIRECTIONS) {
      const layout: FlowLayout = layoutOf(
        inDirection(DIRECTION_GROUP_TITLE_GRAPH, direction),
      );

      expect(layout.direction).toBe(direction);
      expect(layout.groups.length).toBeGreaterThanOrEqual(2);
      expect(labelsOf(layout).length).toBeGreaterThan(0);

      // The renderer paints the title at the final top-left of the group box,
      // so the reserved band is the top band in every direction.
      expectTitleBandsClear(layout, METRICS);

      for (const group of layout.groups) {
        const box: Box = groupBox(group);
        for (const node of layout.nodes) {
          if (node.groupId !== group.id) {
            continue;
          }
          // Members sit below the title band, not just clear of it.
          expect(nodeBox(node).minY).toBeGreaterThanOrEqual(
            box.minY + METRICS.groupLabelHeight - EPSILON,
          );
        }
      }

      for (const label of labelsOf(layout)) {
        for (const node of layout.nodes) {
          expect(boxesOverlap(labelBox(label), nodeBox(node))).toBe(false);
        }
      }
    }
  });
});

function parallelLabeledGraphSource(count: number, words: number): string {
  const lines: string[] = ["flowchart TB", "  S[Source] --> T[Sink]"];
  for (let index: number = 0; index < count; index += 1) {
    lines.push(`  S -->|"${index} ${"word ".repeat(words)}end"| T`);
  }
  return lines.join("\n");
}

/**
 * The uniform rank gap, derived from node geometry: after normalization each
 * rank band is [min node start, max node end] along the flow axis, and the
 * empty space between two adjacent bands is exactly the layout's rank gap.
 */
function derivedRankGaps(layout: FlowLayout): readonly number[] {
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
  const band = (nodes: readonly FlowPositionedNode[]): { start: number; end: number } => ({
    start: Math.min(
      ...nodes.map((node: FlowPositionedNode): number =>
        horizontal ? node.x : node.y,
      ),
    ),
    end: Math.max(
      ...nodes.map((node: FlowPositionedNode): number =>
        horizontal ? node.x + node.width : node.y + node.height,
      ),
    ),
  });
  const ranks: number[] = [...byRank.keys()].sort(
    (a: number, b: number): number => a - b,
  );
  const gaps: number[] = [];
  for (let index: number = 1; index < ranks.length; index += 1) {
    if (ranks[index] - ranks[index - 1] !== 1) {
      continue;
    }
    const previous = band(byRank.get(ranks[index - 1]) ?? []);
    const current = band(byRank.get(ranks[index]) ?? []);
    gaps.push(
      Math.max(previous.start, current.start) -
        Math.min(previous.end, current.end),
    );
  }
  return gaps;
}

describe("layout invariants: track-driven rank gaps and label retry", () => {
  test("grows the rank gap for its tracks past the 320 label retry cap with many parallel labeled edges", () => {
    /*
     * 41 parallel edges (one plain plus 40 labeled) need 41 track lanes in the
     * single rank gap: 41*12+24 = 516, above the 320 label retry cap. The gap
     * must follow the tracks, not stop at the cap.
     */
    const source: string = parallelLabeledGraphSource(40, 10);
    const layout: FlowLayout = expectDeterministic(source);

    expectFiniteLayout(layout);
    expect(labelsOf(layout)).toHaveLength(40);
    expectLabelsClear(layout);
    expectNoNodeOverlap(layout);
    expectNoEdgeThroughUnrelatedNodes(layout);

    const trackGap: number = METRICS.edgeTrackGap ?? 12;
    const tracks: number = layout.edges.length;
    expect(tracks).toBe(41);
    const trackFloor: number = tracks * trackGap + trackGap * 2;

    const gaps: readonly number[] = derivedRankGaps(layout);
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) {
      // Track expansion wins over the cap instead of being clipped by it.
      expect(gap).toBeGreaterThan(320);
      expect(gap).toBeGreaterThanOrEqual(trackFloor - EPSILON);
      expect(gap).toBeLessThanOrEqual(Math.max(320, trackFloor) + EPSILON);
    }
  });

  test("keeps every rank gap at or below 320 when labels alone force retries", () => {
    /*
     * Nine tracks need 9*12+24 = 132, well under the cap, but the long labels
     * keep the placer retrying until the cap. The gap must grow past the track
     * floor and then stop at 320, never beyond it.
     */
    const source: string = parallelLabeledGraphSource(8, 30);
    const layout: FlowLayout = expectDeterministic(source);

    expectFiniteLayout(layout);
    expect(labelsOf(layout)).toHaveLength(8);

    const trackGap: number = METRICS.edgeTrackGap ?? 12;
    const tracks: number = layout.edges.length;
    expect(tracks).toBe(9);
    const trackFloor: number = tracks * trackGap + trackGap * 2;

    const gaps: readonly number[] = derivedRankGaps(layout);
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) {
      expect(gap).toBeLessThanOrEqual(320 + EPSILON);
      // The retry pass, not the tracks, is what grew this gap.
      expect(gap).toBeGreaterThan(trackFloor);
    }
  });
});
