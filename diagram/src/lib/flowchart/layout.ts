/**
 * Deterministic layered flowchart layout (a Sugiyama-style pipeline).
 *
 * Pipeline: normalize -> rank (longest path on a cycle-broken DAG, then a
 * median pull-down pass) -> insert dummy nodes for long forward edges -> order
 * each rank with median sweeps (declaration order breaks ties) -> assign cross
 * coordinates -> route orthogonal edges through the dummy channels -> map the
 * rank/cross space onto x/y for the requested direction.
 *
 * The whole algorithm is pure and deterministic: no DOM, no randomness, no
 * time. Coordinates are always finite. Subgraphs do not constrain ranking
 * (groups are flattened for the graph); their boxes are computed around their
 * members afterwards, so two interleaved groups can overlap.
 */
import type {
  FlowBounds,
  FlowDirection,
  FlowDocument,
  FlowEdge,
  FlowEndpoint,
  FlowGroup,
  FlowHop,
  FlowLayout,
  FlowMetrics,
  FlowNode,
  FlowPoint,
  FlowPositionedEdge,
  FlowPositionedGroup,
  FlowPositionedLabel,
  FlowPositionedNode,
  FlowShape,
} from "./types";
import { measureBlock, wrapLines } from "./text";

interface RcPoint {
  readonly rank: number;
  readonly cross: number;
}

interface RcRect {
  readonly rankStart: number;
  readonly rankEnd: number;
  readonly crossStart: number;
  readonly crossEnd: number;
}

interface NodeSize {
  readonly width: number;
  readonly height: number;
}

interface LayerElement {
  readonly key: string;
  readonly kind: "node" | "dummy";
  readonly nodeId: string | null;
  readonly edgeIndex: number;
  readonly groupId: string | null;
  readonly rank: number;
  readonly seed: number;
  readonly crossSize: number;
  readonly rankSize: number;
  order: number;
  cross: number;
}

interface RankEdge {
  readonly from: string;
  readonly to: string;
  readonly edgeIndex: number;
}

interface Chain {
  readonly elementKeys: readonly string[];
}

type EdgeDirection = "forward" | "back" | "same" | "self";

interface EdgeRoute {
  readonly direction: EdgeDirection;
  readonly points: readonly RcPoint[];
}

interface LabelBox {
  readonly text: string;
  readonly lines: readonly string[];
  readonly rect: RcRect;
}

interface PortRequest {
  readonly edgeIndex: number;
  readonly side: string;
  readonly otherCross: number;
}

function edgeKey(from: string, to: string): string {
  return `${from}\u0000${to}`;
}

function nodeKey(id: string): string {
  return `n:${id}`;
}

function dummyKey(edgeIndex: number, rank: number): string {
  return `d:${edgeIndex}:${rank}`;
}

function portKey(edgeIndex: number, side: string): string {
  return `${edgeIndex}:${side}`;
}

function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted: readonly number[] = [...values].sort(
    (a: number, b: number): number => a - b,
  );
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function centerOf(rect: RcRect): RcPoint {
  return {
    rank: (rect.rankStart + rect.rankEnd) / 2,
    cross: (rect.crossStart + rect.crossEnd) / 2,
  };
}

function nodeSize(
  node: FlowNode,
  metrics: FlowMetrics,
): { readonly size: NodeSize; readonly lines: readonly string[] } {
  const textMaxWidth: number = Math.max(
    1,
    metrics.maxNodeWidth - metrics.labelPaddingX * 2,
  );
  const fixed: readonly string[] = node.lines.length > 0 ? node.lines : [node.id];
  const lines: readonly string[] = wrapLines(fixed, {
    maxWidth: textMaxWidth,
    fontSize: metrics.labelFontSize,
    charWidth: metrics.labelCharWidth,
  });
  const block = measureBlock(
    lines,
    metrics.labelFontSize,
    metrics.labelLineHeight,
    metrics.labelCharWidth,
  );
  let width: number = Math.min(
    metrics.maxNodeWidth,
    Math.max(metrics.minNodeWidth, block.width + metrics.labelPaddingX * 2),
  );
  let height: number = Math.max(
    metrics.minNodeHeight,
    block.height + metrics.labelPaddingY * 2,
  );
  if (node.shape === "circle") {
    /*
     * A circle is a square. A labelled one grows to fit its text with the
     * usual padding; a label-less one (a state start/end marker) takes the
     * minimum node height as its fixed diameter and draws no text.
     */
    const hasText: boolean = node.lines.some(
      (line: string): boolean => line.trim() !== "",
    );
    if (!hasText) {
      return {
        size: { width: metrics.minNodeHeight, height: metrics.minNodeHeight },
        lines: [],
      };
    }
    const diameter: number = Math.min(
      metrics.maxNodeWidth,
      Math.max(
        metrics.minNodeHeight,
        block.width + metrics.labelPaddingX * 2,
        block.height + metrics.labelPaddingY * 2,
      ),
    );
    return { size: { width: diameter, height: diameter }, lines };
  }
  if (node.shape === "diamond") {
    width *= metrics.diamondScale;
    height *= metrics.diamondScale;
  }
  if (node.shape === "cylinder") {
    height += metrics.cylinderCapHeight;
  }
  return { size: { width, height }, lines };
}

function computeGroupMembers(
  nodes: readonly FlowNode[],
  groups: readonly FlowGroup[],
): ReadonlyMap<string, readonly string[]> {
  const direct: Map<string, string[]> = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.groupId === null) {
      continue;
    }
    const list: string[] = direct.get(node.groupId) ?? [];
    list.push(node.id);
    direct.set(node.groupId, list);
  }
  const children: Map<string, string[]> = new Map<string, string[]>();
  for (const group of groups) {
    if (group.parentId === null) {
      continue;
    }
    const list: string[] = children.get(group.parentId) ?? [];
    list.push(group.id);
    children.set(group.parentId, list);
  }
  const result: Map<string, readonly string[]> = new Map<
    string,
    readonly string[]
  >();
  const resolve = (id: string, stack: Set<string>): readonly string[] => {
    const cached: readonly string[] | undefined = result.get(id);
    if (cached !== undefined) {
      return cached;
    }
    if (stack.has(id)) {
      return [];
    }
    stack.add(id);
    const members: string[] = [...(direct.get(id) ?? [])];
    for (const child of children.get(id) ?? []) {
      members.push(...resolve(child, stack));
    }
    stack.delete(id);
    result.set(id, members);
    return members;
  };
  for (const group of groups) {
    resolve(group.id, new Set<string>());
  }
  return result;
}

function groupDepth(id: string, groups: ReadonlyMap<string, FlowGroup>): number {
  let depth: number = 0;
  let current: string | null = id;
  const seen: Set<string> = new Set<string>();
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    const group: FlowGroup | undefined = groups.get(current);
    current = group?.parentId ?? null;
    if (current !== null) {
      depth += 1;
    }
  }
  return depth;
}

function simplifyPoints(points: readonly FlowPoint[]): readonly FlowPoint[] {
  const output: FlowPoint[] = [];
  for (const point of points) {
    const last: FlowPoint | undefined = output[output.length - 1];
    if (
      last !== undefined &&
      Math.abs(last.x - point.x) < 0.001 &&
      Math.abs(last.y - point.y) < 0.001
    ) {
      continue;
    }
    output.push(point);
  }
  let changed: boolean = true;
  while (changed) {
    changed = false;
    for (let i: number = 1; i < output.length - 1; i += 1) {
      const a: FlowPoint = output[i - 1];
      const b: FlowPoint = output[i];
      const c: FlowPoint = output[i + 1];
      const cross: number =
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const dot: number =
        (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      if (Math.abs(cross) < 0.001 && dot >= 0) {
        output.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return output;
}

function pointTowards(
  from: FlowPoint,
  to: FlowPoint,
  distance: number,
): FlowPoint {
  const dx: number = to.x - from.x;
  const dy: number = to.y - from.y;
  const length: number = Math.hypot(dx, dy);
  if (length < 0.001) {
    return from;
  }
  const scale: number = distance / length;
  return { x: from.x + dx * scale, y: from.y + dy * scale };
}

/**
 * Like `roundedPath`, but breaks straight runs with small arcs at hop
 * positions. The arc bridges the crossing line so the two edges read as not
 * intersecting; the other edge continues straight underneath.
 */
function hopAxisHorizontal(hops: readonly FlowHop[]): boolean {
  const first: FlowHop | undefined = hops[0];
  return first === undefined || first.axis === "horizontal";
}

function roundedPathWithHops(
  points: readonly FlowPoint[],
  cornerRadius: number,
  hops: readonly FlowHop[],
): string {
  if (points.length === 0) {
    return "";
  }
  const first: FlowPoint = points[0];
  let path: string = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i: number = 1; i < points.length; i += 1) {
    const a: FlowPoint = points[i - 1];
    const b: FlowPoint = points[i];
    const next: FlowPoint | undefined = points[i + 1];
    const inLength: number = Math.hypot(b.x - a.x, b.y - a.y);
    const corner: number =
      next === undefined
        ? 0
        : Math.min(cornerRadius, inLength / 2, Math.hypot(next.x - b.x, next.y - b.y) / 2);
    const end: FlowPoint = next === undefined ? b : pointTowards(b, a, corner);
    /*
     * The arc must follow the segment's travel direction: enter on the side
     * the path comes from, bridge to the far side, then continue. The sweep
     * flips with the direction so the bridge always bulges to the same
     * visual side (up for horizontal hops, right for vertical ones). Hops are
     * visited in travel order, not ascending coordinate order.
     */
    const positive: boolean =
      hopAxisHorizontal(
        hops.filter((hop: FlowHop): boolean => hop.segment === i),
      )
        ? b.x >= a.x
        : b.y >= a.y;
    const segmentHops: readonly FlowHop[] = hops
      .filter((hop: FlowHop): boolean => hop.segment === i)
      .slice()
      .sort((x: FlowHop, y: FlowHop): number => {
        const dx: number = x.axis === "horizontal" ? x.x - y.x : x.y - y.y;
        return positive ? dx : -dx;
      });
    for (const hop of segmentHops) {
      const sweep: number = positive ? 1 : 0;
      if (hop.axis === "horizontal") {
        const entry: number = positive
          ? hop.x - hop.radius
          : hop.x + hop.radius;
        const exit: number = positive
          ? hop.x + hop.radius
          : hop.x - hop.radius;
        path += ` L ${entry.toFixed(2)} ${hop.y.toFixed(2)}`;
        path += ` A ${hop.radius.toFixed(2)} ${hop.radius.toFixed(2)} 0 0 ${sweep} ${exit.toFixed(2)} ${hop.y.toFixed(2)}`;
      } else {
        const entry: number = positive
          ? hop.y - hop.radius
          : hop.y + hop.radius;
        const exit: number = positive
          ? hop.y + hop.radius
          : hop.y - hop.radius;
        path += ` L ${hop.x.toFixed(2)} ${entry.toFixed(2)}`;
        path += ` A ${hop.radius.toFixed(2)} ${hop.radius.toFixed(2)} 0 0 ${sweep} ${hop.x.toFixed(2)} ${exit.toFixed(2)}`;
      }
    }
    path += ` L ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
    if (next !== undefined) {
      const after: FlowPoint = pointTowards(b, next, corner);
      path += ` Q ${b.x.toFixed(2)} ${b.y.toFixed(2)} ${after.x.toFixed(2)} ${after.y.toFixed(2)}`;
    }
  }
  return path;
}

function toBounds(rects: readonly FlowBounds[]): FlowBounds {
  if (rects.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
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
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

interface RcSegment {
  readonly a: RcPoint;
  readonly b: RcPoint;
}

interface PendingLabel {
  readonly edgeIndex: number;
  readonly text: string;
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly points: readonly RcPoint[];
  readonly arrow: boolean;
}

/*
 * Deterministic anchor positions along a segment's usable run, as fractions
 * of the free interval. The candidate sort owns the final order; this list
 * only fixes which positions exist.
 */
const LABEL_FRACTIONS: readonly number[] = [0.5, 0.35, 0.65, 0.2, 0.8];

/** Minimum breathing room between a chip and the gap bounds reserved for it. */
const LABEL_CLEARANCE: number = 2;

/** Cap for label-driven rank-gap growth; track demand may still exceed it. */
const LABEL_GAP_CAP: number = 320;

function segmentsOf(points: readonly RcPoint[]): readonly RcSegment[] {
  const segments: RcSegment[] = [];
  for (let i: number = 1; i < points.length; i += 1) {
    segments.push({ a: points[i - 1], b: points[i] });
  }
  return segments;
}

interface StraightRun {
  readonly a: RcPoint;
  readonly b: RcPoint;
  readonly alongRank: boolean;
  readonly fixed: number;
  readonly length: number;
  readonly positive: boolean;
  readonly endIndex: number;
  /** Length of the adjacent non-collinear segment before the run, if any. */
  readonly beforeLength: number;
  /** Length of the adjacent non-collinear segment after the run, if any. */
  readonly afterLength: number;
  readonly reachesEnd: boolean;
}

/**
 * Coalesce a route into maximal straight runs. Consecutive segments sharing an
 * axis and a fixed coordinate merge into one run, so a duplicate or collinear
 * vertex is not a corner; zero-length segments are skipped. Only real
 * direction changes at the run's start and end bound its usable length.
 */
function straightRuns(points: readonly RcPoint[]): readonly StraightRun[] {
  interface OpenRun {
    a: RcPoint;
    b: RcPoint;
    alongRank: boolean;
    fixed: number;
    endIndex: number;
    firstSegment: number;
    lastSegment: number;
  }
  const segmentLengths: number[] = [];
  const open: OpenRun[] = [];
  for (let index: number = 1; index < points.length; index += 1) {
    const a: RcPoint = points[index - 1];
    const b: RcPoint = points[index];
    const dRank: number = b.rank - a.rank;
    const dCross: number = b.cross - a.cross;
    const length: number = Math.hypot(dRank, dCross);
    if (length < 0.001) {
      continue;
    }
    const segment: number = segmentLengths.length;
    segmentLengths.push(length);
    let alongRank: boolean | null = null;
    if (Math.abs(dRank) > 0.5 && Math.abs(dCross) <= 0.5) {
      alongRank = true;
    } else if (Math.abs(dCross) > 0.5 && Math.abs(dRank) <= 0.5) {
      alongRank = false;
    }
    if (alongRank === null) {
      continue;
    }
    const fixed: number = alongRank ? a.cross : a.rank;
    const last: OpenRun | undefined = open[open.length - 1];
    if (
      last !== undefined &&
      last.alongRank === alongRank &&
      Math.abs(last.fixed - fixed) < 0.5
    ) {
      last.b = b;
      last.endIndex = index;
      last.lastSegment = segment;
    } else {
      open.push({
        a,
        b,
        alongRank,
        fixed,
        endIndex: index,
        firstSegment: segment,
        lastSegment: segment,
      });
    }
  }
  const final: RcPoint | undefined = points[points.length - 1];
  return open.map((run: OpenRun): StraightRun => {
    const length: number = run.alongRank
      ? Math.abs(run.b.rank - run.a.rank)
      : Math.abs(run.b.cross - run.a.cross);
    return {
      a: run.a,
      b: run.b,
      alongRank: run.alongRank,
      fixed: run.fixed,
      length,
      positive: run.alongRank
        ? run.b.rank >= run.a.rank
        : run.b.cross >= run.a.cross,
      endIndex: run.endIndex,
      beforeLength: segmentLengths[run.firstSegment - 1] ?? 0,
      afterLength: segmentLengths[run.lastSegment + 1] ?? 0,
      reachesEnd:
        final !== undefined &&
        Math.abs(run.b.rank - final.rank) < 0.001 &&
        Math.abs(run.b.cross - final.cross) < 0.001,
    };
  });
}

/** Whether a rank/cross segment passes through a rect plus clearance. */
function segmentHitsRect(
  segment: RcSegment,
  rect: RcRect,
  clearance: number,
): boolean {
  const minX: number = rect.crossStart - clearance;
  const maxX: number = rect.crossEnd + clearance;
  const minY: number = rect.rankStart - clearance;
  const maxY: number = rect.rankEnd + clearance;
  const ax: number = segment.a.cross;
  const ay: number = segment.a.rank;
  const bx: number = segment.b.cross;
  const by: number = segment.b.rank;
  if (
    Math.max(ax, bx) < minX ||
    Math.min(ax, bx) > maxX ||
    Math.max(ay, by) < minY ||
    Math.min(ay, by) > maxY
  ) {
    return false;
  }
  const steps: number = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
  for (let i: number = 0; i <= steps; i += 1) {
    const t: number = i / steps;
    const x: number = ax + (bx - ax) * t;
    const y: number = ay + (by - ay) * t;
    if (x > minX && x < maxX && y > minY && y < maxY) {
      return true;
    }
  }
  return false;
}

function rectsOverlap(a: RcRect, b: RcRect, clearance: number): boolean {
  return (
    a.crossStart < b.crossEnd + clearance &&
    b.crossStart < a.crossEnd + clearance &&
    a.rankStart < b.rankEnd + clearance &&
    b.rankStart < a.rankEnd + clearance
  );
}

/**
 * Lay out a parsed flowchart. All visual numbers come from `metrics`; the
 * result is deterministic for the same document and metrics.
 */
export function layoutFlowchart(
  document: FlowDocument,
  metrics: FlowMetrics,
): FlowLayout {
  return layoutPass(document, metrics, [], [], 1);
}

/**
 * One bounded placement pass.
 *
 * `gapFloor` carries per-rank-gap label reservations from a previous failed
 * pass, and `laneSpacingFloor` carries per-gap track-lane spacing floors from
 * chips centred on horizontal track lanes. Gap sizes and track positions take
 * their max with them, so track-driven gaps still win.
 * `retryPass` counts passes from 1, so the `retryPass < 8` guard allows at
 * most eight passes in total. A pass with no failures and no spacing growth
 * returns early, and a retry only happens when some floor actually grew.
 */
function layoutPass(
  document: FlowDocument,
  metrics: FlowMetrics,
  gapFloor: readonly number[],
  laneSpacingFloor: readonly (readonly number[])[],
  retryPass: number,
): FlowLayout {
  const direction: FlowDirection = document.direction;
  const horizontal: boolean = direction === "LR" || direction === "RL";
  const mirrorRank: boolean = direction === "BT" || direction === "RL";

  const nodeIndex: Map<string, number> = new Map<string, number>();
  document.nodes.forEach((node: FlowNode, index: number): void => {
    nodeIndex.set(node.id, index);
  });
  const nodeById: Map<string, FlowNode> = new Map<string, FlowNode>(
    document.nodes.map((node: FlowNode): [string, FlowNode] => [node.id, node]),
  );
  const groupById: Map<string, FlowGroup> = new Map<string, FlowGroup>(
    document.groups.map((group: FlowGroup): [string, FlowGroup] => [
      group.id,
      group,
    ]),
  );
  const groupMembers: ReadonlyMap<string, readonly string[]> =
    computeGroupMembers(document.nodes, document.groups);

  const sizes: Map<string, NodeSize> = new Map<string, NodeSize>();
  const nodeLines: Map<string, readonly string[]> = new Map<
    string,
    readonly string[]
  >();
  for (const node of document.nodes) {
    const measured = nodeSize(node, metrics);
    sizes.set(node.id, measured.size);
    nodeLines.set(node.id, measured.lines);
  }

  const membersOf = (endpoint: FlowEndpoint): readonly string[] => {
    if (endpoint.kind === "node") {
      return nodeById.has(endpoint.id) ? [endpoint.id] : [];
    }
    return groupMembers.get(endpoint.id) ?? [];
  };

  // Rank graph: one deduplicated edge per node pair, in source order.
  const pairMap: Map<string, RankEdge> = new Map<string, RankEdge>();
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const fromNodes: readonly string[] = membersOf(edge.from);
    const toNodes: readonly string[] = membersOf(edge.to);
    for (const from of fromNodes) {
      for (const to of toNodes) {
        if (from === to) {
          continue;
        }
        const key: string = edgeKey(from, to);
        if (!pairMap.has(key)) {
          pairMap.set(key, { from, to, edgeIndex });
        }
      }
    }
  }

  const outAdj: Map<string, RankEdge[]> = new Map<string, RankEdge[]>();
  for (const pair of pairMap.values()) {
    const list: RankEdge[] = outAdj.get(pair.from) ?? [];
    list.push(pair);
    outAdj.set(pair.from, list);
  }
  for (const list of outAdj.values()) {
    list.sort(
      (a: RankEdge, b: RankEdge): number =>
        (nodeIndex.get(a.to) ?? 0) - (nodeIndex.get(b.to) ?? 0) ||
        a.edgeIndex - b.edgeIndex,
    );
  }

  // Cycle removal: DFS back edges are excluded from ranking.
  const color: Map<string, number> = new Map<string, number>();
  const backPairs: Set<string> = new Set<string>();
  const visit: (id: string) => void = (id: string): void => {
    color.set(id, 1);
    for (const edge of outAdj.get(id) ?? []) {
      const state: number = color.get(edge.to) ?? 0;
      if (state === 1) {
        backPairs.add(edgeKey(edge.from, edge.to));
      } else if (state === 0) {
        visit(edge.to);
      }
    }
    color.set(id, 2);
  };
  for (const node of document.nodes) {
    if ((color.get(node.id) ?? 0) === 0) {
      visit(node.id);
    }
  }

  const dagOut: Map<string, string[]> = new Map<string, string[]>();
  const dagIn: Map<string, string[]> = new Map<string, string[]>();
  const indegree: Map<string, number> = new Map<string, number>();
  for (const node of document.nodes) {
    indegree.set(node.id, 0);
  }
  for (const pair of pairMap.values()) {
    if (backPairs.has(edgeKey(pair.from, pair.to))) {
      continue;
    }
    const outList: string[] = dagOut.get(pair.from) ?? [];
    if (!outList.includes(pair.to)) {
      outList.push(pair.to);
      dagOut.set(pair.from, outList);
      const inList: string[] = dagIn.get(pair.to) ?? [];
      inList.push(pair.from);
      dagIn.set(pair.to, inList);
      indegree.set(pair.to, (indegree.get(pair.to) ?? 0) + 1);
    }
  }

  const ranks: Map<string, number> = new Map<string, number>();
  for (const node of document.nodes) {
    ranks.set(node.id, 0);
  }
  const queue: string[] = document.nodes
    .filter((node: FlowNode): boolean => (indegree.get(node.id) ?? 0) === 0)
    .map((node: FlowNode): string => node.id);
  const topoOrder: string[] = [];
  while (queue.length > 0) {
    queue.sort(
      (a: string, b: string): number =>
        (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0),
    );
    const current: string = queue.shift() ?? "";
    if (current === "") {
      break;
    }
    topoOrder.push(current);
    for (const next of dagOut.get(current) ?? []) {
      ranks.set(
        next,
        Math.max(ranks.get(next) ?? 0, (ranks.get(current) ?? 0) + 1),
      );
      const remaining: number = (indegree.get(next) ?? 1) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) {
        queue.push(next);
      }
    }
  }
  if (topoOrder.length < document.nodes.length) {
    for (const node of document.nodes) {
      if (topoOrder.includes(node.id)) {
        continue;
      }
      for (const predecessor of dagIn.get(node.id) ?? []) {
        ranks.set(
          node.id,
          Math.max(ranks.get(node.id) ?? 0, (ranks.get(predecessor) ?? 0) + 1),
        );
      }
      topoOrder.push(node.id);
    }
  }

  // Median pull-down: move nodes toward their successors without crossing one.
  for (let i: number = topoOrder.length - 1; i >= 0; i -= 1) {
    const id: string = topoOrder[i];
    const successors: readonly string[] = dagOut.get(id) ?? [];
    if (successors.length < 2) {
      continue;
    }
    const successorRanks: readonly number[] = successors
      .map((successor: string): number => ranks.get(successor) ?? 0)
      .sort((a: number, b: number): number => a - b);
    const minSuccessor: number = successorRanks[0];
    const target: number = Math.min(median(successorRanks), minSuccessor - 1);
    if (target > (ranks.get(id) ?? 0)) {
      ranks.set(id, target);
    }
  }

  // Compress rank numbers to consecutive integers.
  const uniqueRanks: readonly number[] = [...new Set<number>(ranks.values())].sort(
    (a: number, b: number): number => a - b,
  );
  const rankCompression: Map<number, number> = new Map<number, number>();
  uniqueRanks.forEach((rank: number, index: number): void => {
    rankCompression.set(rank, index);
  });
  for (const node of document.nodes) {
    ranks.set(node.id, rankCompression.get(ranks.get(node.id) ?? 0) ?? 0);
  }
  const rankCount: number = uniqueRanks.length;

  const elements: Map<string, LayerElement> = new Map<string, LayerElement>();
  const layers: LayerElement[][] = [];
  for (let rank: number = 0; rank < rankCount; rank += 1) {
    layers.push([]);
  }
  const chains: Chain[] = [];
  const chainDummies: Map<number, readonly string[]> = new Map<
    number,
    readonly string[]
  >();

  for (const node of document.nodes) {
    const size: NodeSize = sizes.get(node.id) ?? {
      width: metrics.minNodeWidth,
      height: metrics.minNodeHeight,
    };
    const rank: number = ranks.get(node.id) ?? 0;
    const element: LayerElement = {
      key: nodeKey(node.id),
      kind: "node",
      nodeId: node.id,
      edgeIndex: -1,
      groupId: node.groupId,
      rank,
      seed: nodeIndex.get(node.id) ?? 0,
      crossSize: horizontal ? size.height : size.width,
      rankSize: horizontal ? size.width : size.height,
      order: 0,
      cross: 0,
    };
    elements.set(element.key, element);
    layers[rank].push(element);
  }

  const rankMinMax = (
    endpoint: FlowEndpoint,
  ): { readonly min: number; readonly max: number } | null => {
    if (endpoint.kind === "node") {
      const rank: number | undefined = ranks.get(endpoint.id);
      return rank === undefined ? null : { min: rank, max: rank };
    }
    const members: readonly string[] = groupMembers.get(endpoint.id) ?? [];
    if (members.length === 0) {
      return null;
    }
    let min: number = Number.POSITIVE_INFINITY;
    let max: number = Number.NEGATIVE_INFINITY;
    for (const member of members) {
      const rank: number = ranks.get(member) ?? 0;
      min = Math.min(min, rank);
      max = Math.max(max, rank);
    }
    return { min, max };
  };

  const anchorForGroup = (groupId: string, toward: number): string | null => {
    const members: readonly string[] = groupMembers.get(groupId) ?? [];
    let best: string | null = null;
    let bestDistance: number = Number.POSITIVE_INFINITY;
    for (const member of members) {
      const distance: number = Math.abs((ranks.get(member) ?? 0) - toward);
      if (distance < bestDistance) {
        best = member;
        bestDistance = distance;
      }
    }
    return best;
  };

  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const fromRange = rankMinMax(edge.from);
    const toRange = rankMinMax(edge.to);
    if (fromRange === null || toRange === null) {
      continue;
    }
    const fromAnchor: string | null =
      edge.from.kind === "node"
        ? edge.from.id
        : anchorForGroup(edge.from.id, toRange.min);
    const toAnchor: string | null =
      edge.to.kind === "node"
        ? edge.to.id
        : anchorForGroup(edge.to.id, fromRange.max);
    if (fromAnchor === null || toAnchor === null) {
      continue;
    }
    const startRank: number = fromRange.max;
    const endRank: number = toRange.min;
    if (endRank - startRank <= 0) {
      continue;
    }
    const dummies: string[] = [];
    for (let rank: number = startRank + 1; rank < endRank; rank += 1) {
      const key: string = dummyKey(edgeIndex, rank);
      const fromSeed: number = nodeIndex.get(fromAnchor) ?? 0;
      const toSeed: number = nodeIndex.get(toAnchor) ?? 0;
      const element: LayerElement = {
        key,
        kind: "dummy",
        nodeId: null,
        edgeIndex,
        groupId: null,
        rank,
        seed: (fromSeed + toSeed) / 2 + dummies.length * 0.01,
        crossSize: metrics.dummyGap,
        rankSize: 1,
        order: 0,
        cross: 0,
      };
      elements.set(key, element);
      layers[rank].push(element);
      dummies.push(key);
    }
    chains.push({
      elementKeys: [nodeKey(fromAnchor), ...dummies, nodeKey(toAnchor)],
    });
    if (dummies.length > 0) {
      chainDummies.set(edgeIndex, dummies);
    }
  }

  // Direction per edge, from rank spans. Rank order alone decides it, so the
  // routing plan can be built before any coordinates exist.
  const directions: Map<number, EdgeDirection> = new Map<
    number,
    EdgeDirection
  >();
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    if (edge.from.kind === edge.to.kind && edge.from.id === edge.to.id) {
      directions.set(edgeIndex, "self");
      continue;
    }
    const fromRange = rankMinMax(edge.from);
    const toRange = rankMinMax(edge.to);
    if (fromRange === null || toRange === null) {
      directions.set(edgeIndex, "forward");
      continue;
    }
    const fromRank: number = (fromRange.min + fromRange.max) / 2;
    const toRank: number = (toRange.min + toRange.max) / 2;
    if (Math.abs(fromRank - toRank) < 0.001) {
      directions.set(edgeIndex, "same");
    } else if (fromRank < toRank) {
      directions.set(edgeIndex, "forward");
    } else {
      directions.set(edgeIndex, "back");
    }
  }

  /*
   * Every horizontal jog an edge makes lives in one rank gap. Counting them
   * per gap sizes each gap so every jog gets its own track: no two edges ever
   * share a collinear horizontal run.
   */
  const jogGaps: Map<number, readonly number[]> = new Map<
    number,
    readonly number[]
  >();
  const trackDemand: number[] = [];
  for (let rank: number = 0; rank < rankCount; rank += 1) {
    trackDemand.push(0);
  }
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const edgeDirection: EdgeDirection = directions.get(edgeIndex) ?? "forward";
    const fromRange = rankMinMax(edge.from);
    const toRange = rankMinMax(edge.to);
    if (fromRange === null || toRange === null) {
      jogGaps.set(edgeIndex, []);
      continue;
    }
    const gaps: number[] = [];
    if (edgeDirection === "forward") {
      for (let rank: number = fromRange.max; rank <= toRange.min - 1; rank += 1) {
        gaps.push(rank);
      }
    } else if (edgeDirection === "back") {
      gaps.push(Math.max(0, fromRange.min - 1));
      gaps.push(Math.min(rankCount - 1, toRange.max));
    } else if (edgeDirection === "same") {
      gaps.push(Math.min(rankCount - 1, fromRange.min + 1));
    }
    jogGaps.set(edgeIndex, gaps);
    for (const gap of gaps) {
      trackDemand[gap] += 1;
    }
  }

  /*
   * A group endpoint track must stay outside the group box. The box extends
   * past its members by exactly the group padding (plus the title band on the
   * label side), so fixed clearances derived from the metrics are enough and
   * do not depend on the boxes themselves.
   */
  const rankStartOverhang: number =
    metrics.groupPadding +
    (horizontal || mirrorRank ? 0 : metrics.groupLabelHeight);
  const rankEndOverhang: number =
    metrics.groupPadding +
    (horizontal || !mirrorRank ? 0 : metrics.groupLabelHeight);
  const gapLead: number[] = [];
  const gapTrail: number[] = [];
  for (let rank: number = 0; rank < rankCount; rank += 1) {
    gapLead.push(0);
    gapTrail.push(0);
  }
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const gaps: readonly number[] = jogGaps.get(edgeIndex) ?? [];
    if (gaps.length === 0) {
      continue;
    }
    const edgeDirection: EdgeDirection = directions.get(edgeIndex) ?? "forward";
    if (edge.from.kind === "group") {
      const gap: number = gaps[0];
      if (edgeDirection === "back") {
        gapTrail[gap] = Math.max(gapTrail[gap], rankStartOverhang + 4);
      } else {
        gapLead[gap] = Math.max(gapLead[gap], rankEndOverhang + 4);
      }
    }
    if (edge.to.kind === "group") {
      const gap: number = gaps[gaps.length - 1];
      if (edgeDirection === "forward") {
        gapTrail[gap] = Math.max(gapTrail[gap], rankStartOverhang + 4);
      } else {
        gapLead[gap] = Math.max(gapLead[gap], rankEndOverhang + 4);
      }
    }
  }

  // Chain links drive median ordering (dummies link their neighbours).
  const links: Map<string, Set<string>> = new Map<string, Set<string>>();
  for (const chain of chains) {
    for (let i: number = 1; i < chain.elementKeys.length; i += 1) {
      const a: string = chain.elementKeys[i - 1];
      const b: string = chain.elementKeys[i];
      const aLinks: Set<string> = links.get(a) ?? new Set<string>();
      aLinks.add(b);
      links.set(a, aLinks);
      const bLinks: Set<string> = links.get(b) ?? new Set<string>();
      bLinks.add(a);
      links.set(b, bLinks);
    }
  }

  const groupIndex: Map<string, number> = new Map<string, number>();
  document.groups.forEach((group: FlowGroup, index: number): void => {
    groupIndex.set(group.id, index);
  });
  const groupSortKey = (element: LayerElement): number =>
    element.groupId === null
      ? Number.MAX_SAFE_INTEGER
      : groupIndex.get(element.groupId) ?? Number.MAX_SAFE_INTEGER;
  for (const layer of layers) {
    layer.sort((a: LayerElement, b: LayerElement): number => {
      const groupDiff: number = groupSortKey(a) - groupSortKey(b);
      return groupDiff !== 0 ? groupDiff : a.seed - b.seed;
    });
    layer.forEach((element: LayerElement, index: number): void => {
      element.order = index;
    });
  }

  const orderSweeps: number = 4;
  for (let pass: number = 0; pass < orderSweeps; pass += 1) {
    const down: boolean = pass % 2 === 0;
    const rankSequence: number[] = [];
    if (down) {
      for (let rank: number = 1; rank < rankCount; rank += 1) {
        rankSequence.push(rank);
      }
    } else {
      for (let rank: number = rankCount - 2; rank >= 0; rank -= 1) {
        rankSequence.push(rank);
      }
    }
    for (const rank of rankSequence) {
      const layer: LayerElement[] = layers[rank];
      const adjacent: LayerElement[] = layers[down ? rank - 1 : rank + 1] ?? [];
      const adjacentOrder: Map<string, number> = new Map<string, number>();
      for (const element of adjacent) {
        adjacentOrder.set(element.key, element.order);
      }
      const medians: Map<string, number> = new Map<string, number>();
      for (const element of layer) {
        const neighbourOrders: number[] = [];
        for (const neighbour of links.get(element.key) ?? new Set<string>()) {
          const order: number | undefined = adjacentOrder.get(neighbour);
          if (order !== undefined) {
            neighbourOrders.push(order);
          }
        }
        medians.set(
          element.key,
          neighbourOrders.length === 0 ? element.order : median(neighbourOrders),
        );
      }
      layer.sort((a: LayerElement, b: LayerElement): number => {
        const diff: number =
          (medians.get(a.key) ?? 0) - (medians.get(b.key) ?? 0);
        return diff !== 0 ? diff : a.order - b.order;
      });
      layer.forEach((element: LayerElement, index: number): void => {
        element.order = index;
      });
    }
  }

  // Group-major clustering: pull each group's members together at the first
  // member's position without disturbing the relative order inside the group.
  for (let rank: number = 0; rank < layers.length; rank += 1) {
    const layer: LayerElement[] = layers[rank];
    const emitted: Set<string> = new Set<string>();
    const clustered: LayerElement[] = [];
    for (const element of layer) {
      if (element.groupId === null) {
        clustered.push(element);
        continue;
      }
      if (emitted.has(element.groupId)) {
        continue;
      }
      emitted.add(element.groupId);
      for (const member of layer) {
        if (member.groupId === element.groupId) {
          clustered.push(member);
        }
      }
    }
    clustered.forEach((element: LayerElement, index: number): void => {
      element.order = index;
    });
    layers[rank] = clustered;
  }

  // Group lanes. Every element belongs to a top-level group lane or to the
  // free lane (ungrouped nodes and edge channels). Groups with disjoint rank
  // ranges share a physical lane, so a group box never overlaps another
  // group's box or encloses a foreign node.
  const FREE_LANE_KEY: string = "\u0000free";
  const laneKey = (lane: string | null): string => lane ?? FREE_LANE_KEY;

  const topGroupOf = (groupId: string | null): string | null => {
    let current: string | null = groupId;
    const seen: Set<string> = new Set<string>();
    while (current !== null && !seen.has(current)) {
      seen.add(current);
      const group: FlowGroup | undefined = groupById.get(current);
      if (group === undefined || group.parentId === null) {
        return current;
      }
      current = group.parentId;
    }
    return current;
  };

  const laneKeyForEdge = (edgeIndex: number): string | null => {
    const edge: FlowEdge | undefined = document.edges[edgeIndex];
    if (edge === undefined) {
      return null;
    }
    if (edge.from.kind === "group") {
      return topGroupOf(edge.from.id);
    }
    const fromNode: FlowNode | undefined = nodeById.get(edge.from.id);
    if (fromNode !== undefined && fromNode.groupId !== null) {
      return topGroupOf(fromNode.groupId);
    }
    if (edge.to.kind === "group") {
      return topGroupOf(edge.to.id);
    }
    const toNode: FlowNode | undefined = nodeById.get(edge.to.id);
    return toNode !== undefined && toNode.groupId !== null
      ? topGroupOf(toNode.groupId)
      : null;
  };

  const elementLane = (element: LayerElement): string | null =>
    element.kind === "node" && element.nodeId !== null
      ? topGroupOf(element.groupId)
      : laneKeyForEdge(element.edgeIndex);

  const laneRanges: Map<string, { min: number; max: number }> = new Map<
    string,
    { min: number; max: number }
  >();
  for (const layer of layers) {
    for (const element of layer) {
      const key: string = laneKey(elementLane(element));
      const range: { min: number; max: number } | undefined = laneRanges.get(key);
      if (range === undefined) {
        laneRanges.set(key, { min: element.rank, max: element.rank });
      } else {
        range.min = Math.min(range.min, element.rank);
        range.max = Math.max(range.max, element.rank);
      }
    }
  }

  interface PhysicalLane {
    readonly members: string[];
    paddedMin: number;
    paddedMax: number;
  }
  const physicalLanes: PhysicalLane[] = [];
  const laneAssignment: Map<string, number> = new Map<string, number>();
  const groupLaneKeys: readonly string[] = [...laneRanges.keys()]
    .filter((key: string): boolean => key !== FREE_LANE_KEY)
    .sort((a: string, b: string): number => {
      const rangeA: { min: number; max: number } | undefined = laneRanges.get(a);
      const rangeB: { min: number; max: number } | undefined = laneRanges.get(b);
      const minDiff: number = (rangeA?.min ?? 0) - (rangeB?.min ?? 0);
      if (minDiff !== 0) {
        return minDiff;
      }
      return (groupIndex.get(a) ?? 0) - (groupIndex.get(b) ?? 0);
    });
  const lanePadTop: number = metrics.groupPadding + metrics.groupLabelHeight;
  const lanePadBottom: number = metrics.groupPadding;
  for (const key of groupLaneKeys) {
    const range: { min: number; max: number } | undefined = laneRanges.get(key);
    if (range === undefined) {
      continue;
    }
    const paddedMin: number = range.min - lanePadTop;
    const paddedMax: number = range.max + lanePadBottom;
    let placed: boolean = false;
    for (let i: number = 0; i < physicalLanes.length; i += 1) {
      const lane: PhysicalLane = physicalLanes[i];
      if (lane.paddedMax < paddedMin || paddedMax < lane.paddedMin) {
        lane.members.push(key);
        lane.paddedMin = Math.min(lane.paddedMin, paddedMin);
        lane.paddedMax = Math.max(lane.paddedMax, paddedMax);
        laneAssignment.set(key, i);
        placed = true;
        break;
      }
    }
    if (!placed) {
      physicalLanes.push({ members: [key], paddedMin, paddedMax });
      laneAssignment.set(key, physicalLanes.length - 1);
    }
  }
  if (laneRanges.has(FREE_LANE_KEY)) {
    physicalLanes.push({
      members: [FREE_LANE_KEY],
      paddedMin: 0,
      paddedMax: Math.max(0, rankCount - 1),
    });
    laneAssignment.set(FREE_LANE_KEY, physicalLanes.length - 1);
  }

  const gapBetween = (a: LayerElement, b: LayerElement): number => {
    let gap: number = metrics.nodeGap;
    if (a.groupId !== null && b.groupId !== null && a.groupId !== b.groupId) {
      gap += metrics.groupGap;
    }
    return gap;
  };

  const laneExtent = (list: readonly LayerElement[]): number => {
    let total: number = 0;
    list.forEach((element: LayerElement, index: number): void => {
      total += element.crossSize;
      if (index > 0) {
        total += gapBetween(list[index - 1], element);
      }
    });
    return total;
  };

  const laneWidths: number[] = physicalLanes.map((): number => 0);
  for (const layer of layers) {
    const byLane: Map<number, LayerElement[]> = new Map<number, LayerElement[]>();
    for (const element of layer) {
      const lane: number = laneAssignment.get(laneKey(elementLane(element))) ?? 0;
      const list: LayerElement[] = byLane.get(lane) ?? [];
      list.push(element);
      byLane.set(lane, list);
    }
    for (const [lane, list] of byLane) {
      laneWidths[lane] = Math.max(laneWidths[lane], laneExtent(list));
    }
  }

  const laneStarts: number[] = [];
  const laneGap: number =
    metrics.groupGap +
    metrics.groupPadding * 2 +
    (horizontal ? metrics.groupLabelHeight : 0);
  let laneCursor: number = 0;
  for (let i: number = 0; i < physicalLanes.length; i += 1) {
    laneStarts.push(laneCursor);
    laneCursor += laneWidths[i];
    if (i < physicalLanes.length - 1) {
      laneCursor += laneGap;
    }
  }
  const maxExtent: number = laneCursor;

  for (const layer of layers) {
    const byLane: Map<number, LayerElement[]> = new Map<number, LayerElement[]>();
    for (const element of layer) {
      const lane: number = laneAssignment.get(laneKey(elementLane(element))) ?? 0;
      const list: LayerElement[] = byLane.get(lane) ?? [];
      list.push(element);
      byLane.set(lane, list);
    }
    for (const [lane, list] of byLane) {
      let cursor: number =
        laneStarts[lane] + (laneWidths[lane] - laneExtent(list)) / 2;
      list.forEach((element: LayerElement, index: number): void => {
        if (index > 0) {
          cursor += gapBetween(list[index - 1], element);
        }
        element.cross = cursor;
        cursor += element.crossSize;
      });
    }
  }

  // Rank-axis coordinates.
  const rankThickness: number[] = layers.map((layer: LayerElement[]): number =>
    layer.reduce(
      (max: number, element: LayerElement): number =>
        Math.max(max, element.rankSize),
      0,
    ),
  );
  /*
   * Each rank gap grows to fit its jog tracks, the inter-lane spacing a chip
   * centred on one of those tracks reserves, and any label floor reserved by
   * a failed placement pass. The label floor is capped at 320
   * (`LABEL_GAP_CAP`); track-driven expansion is a separate lower bound and
   * may exceed it for very dense graphs.
   */
  const trackGap: number = metrics.edgeTrackGap ?? 12;
  /** Centre-to-centre spacing between lane `index` and the lane below it. */
  const laneSpacing = (gap: number, index: number): number =>
    Math.max(trackGap, laneSpacingFloor[gap]?.[index] ?? 0);
  /** Offset of a lane centre below the first lane centre. */
  const laneOffset = (gap: number, index: number): number => {
    let offset: number = 0;
    for (let i: number = 0; i < index; i += 1) {
      offset += laneSpacing(gap, i);
    }
    return offset;
  };
  /*
   * n lanes need n * trackGap plus the two 1.5 * trackGap margins, plus every
   * extra pixel of spacing beyond the baseline between adjacent lanes.
   */
  const trackSpan = (gap: number): number => {
    const count: number = trackDemand[gap] ?? 0;
    let span: number = count * trackGap + trackGap * 2;
    for (let i: number = 0; i < count - 1; i += 1) {
      span += laneSpacing(gap, i) - trackGap;
    }
    return span;
  };
  const gapSizes: number[] = rankThickness.map(
    (_thickness: number, rank: number): number =>
      Math.max(
        metrics.rankGap,
        trackSpan(rank) + (gapLead[rank] ?? 0) + (gapTrail[rank] ?? 0),
        gapFloor[rank] ?? 0,
      ),
  );
  const rankStart: number[] = [];
  let rankCursor: number = 0;
  for (let rank: number = 0; rank < rankCount; rank += 1) {
    rankStart.push(rankCursor);
    rankCursor += rankThickness[rank] + (gapSizes[rank] ?? metrics.rankGap);
  }

  /**
   * Rank range an endpoint occupies: a node's rank, or a group's member
   * ranks. Group tracks use the range, not the box centre, so an edge to a
   * group never jogs inside it.
   */
  const endpointRankSpan = (
    endpoint: FlowEndpoint,
  ): { readonly min: number; readonly max: number } =>
    rankMinMax(endpoint) ?? { min: 0, max: Math.max(0, rankCount - 1) };

  const nodeRects: Map<string, RcRect> = new Map<string, RcRect>();
  for (const node of document.nodes) {
    const element: LayerElement | undefined = elements.get(nodeKey(node.id));
    if (element === undefined) {
      continue;
    }
    const thickness: number = rankThickness[element.rank] ?? element.rankSize;
    const offset: number =
      rankStart[element.rank] + (thickness - element.rankSize) / 2;
    nodeRects.set(node.id, {
      rankStart: offset,
      rankEnd: offset + element.rankSize,
      crossStart: element.cross,
      crossEnd: element.cross + element.crossSize,
    });
  }

  // Group boxes: children first, then parents that contain them.
  const groupBoxes: Map<string, RcRect> = new Map<string, RcRect>();
  const groupsByDepth: readonly FlowGroup[] = [...document.groups].sort(
    (a: FlowGroup, b: FlowGroup): number =>
      groupDepth(b.id, groupById) - groupDepth(a.id, groupById),
  );
  const rankLabelStart: number =
    !horizontal && !mirrorRank ? metrics.groupLabelHeight : 0;
  const rankLabelEnd: number =
    !horizontal && mirrorRank ? metrics.groupLabelHeight : 0;
  const crossLabelStart: number = horizontal ? metrics.groupLabelHeight : 0;
  for (const group of groupsByDepth) {
    const boxes: RcRect[] = [];
    for (const node of document.nodes) {
      const rect: RcRect | undefined =
        node.groupId === group.id ? nodeRects.get(node.id) : undefined;
      if (rect !== undefined) {
        boxes.push(rect);
      }
    }
    for (const other of document.groups) {
      const rect: RcRect | undefined =
        other.parentId === group.id ? groupBoxes.get(other.id) : undefined;
      if (rect !== undefined) {
        boxes.push(rect);
      }
    }
    if (boxes.length === 0) {
      continue;
    }
    groupBoxes.set(group.id, {
      rankStart:
        Math.min(...boxes.map((box: RcRect): number => box.rankStart)) -
        metrics.groupPadding -
        rankLabelStart,
      rankEnd:
        Math.max(...boxes.map((box: RcRect): number => box.rankEnd)) +
        metrics.groupPadding +
        rankLabelEnd,
      crossStart:
        Math.min(...boxes.map((box: RcRect): number => box.crossStart)) -
        metrics.groupPadding -
        crossLabelStart,
      crossEnd:
        Math.max(...boxes.map((box: RcRect): number => box.crossEnd)) +
        metrics.groupPadding,
    });
  }

  const endpointRect = (endpoint: FlowEndpoint): RcRect | null => {
    if (endpoint.kind === "node") {
      return nodeRects.get(endpoint.id) ?? null;
    }
    return groupBoxes.get(endpoint.id) ?? null;
  };

  // Map rank/cross space to x/y, mirroring BT and RL.
  const rankExtent: number = Math.max(
    ...rankStart.map(
      (start: number, rank: number): number => start + rankThickness[rank],
    ),
    ...[...groupBoxes.values()].map((box: RcRect): number => box.rankEnd),
    0,
  );
  const mapRect = (rect: RcRect): FlowBounds => {
    const start: number = mirrorRank ? rankExtent - rect.rankEnd : rect.rankStart;
    const end: number = mirrorRank ? rankExtent - rect.rankStart : rect.rankEnd;
    if (horizontal) {
      return {
        minX: start,
        minY: rect.crossStart,
        maxX: end,
        maxY: rect.crossEnd,
        width: end - start,
        height: rect.crossEnd - rect.crossStart,
      };
    }
    return {
      minX: rect.crossStart,
      minY: start,
      maxX: rect.crossEnd,
      maxY: end,
      width: rect.crossEnd - rect.crossStart,
      height: end - start,
    };
  };
  const mapPoint = (point: RcPoint): FlowPoint => {
    const rank: number = mirrorRank ? rankExtent - point.rank : point.rank;
    return horizontal ? { x: rank, y: point.cross } : { x: point.cross, y: rank };
  };

  // Distributed ports on each node side.
  const portRequests: Map<string, PortRequest[]> = new Map<
    string,
    PortRequest[]
  >();
  const addPortRequest = (nodeId: string, request: PortRequest): void => {
    const key: string = `${nodeId}\u0000${request.side}`;
    const list: PortRequest[] = portRequests.get(key) ?? [];
    list.push(request);
    portRequests.set(key, list);
  };
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const edgeDirection: EdgeDirection = directions.get(edgeIndex) ?? "forward";
    if (edgeDirection === "same") {
      continue;
    }
    const fromRect: RcRect | null = endpointRect(edge.from);
    const toRect: RcRect | null = endpointRect(edge.to);
    if (fromRect === null || toRect === null) {
      continue;
    }
    if (edge.from.kind === "node") {
      addPortRequest(edge.from.id, {
        edgeIndex,
        side: edgeDirection === "back" ? "rankStart" : "rankEnd",
        otherCross: centerOf(toRect).cross,
      });
    }
    if (edge.to.kind === "node") {
      addPortRequest(edge.to.id, {
        edgeIndex,
        side: edgeDirection === "back" ? "rankEnd" : "rankStart",
        otherCross: centerOf(fromRect).cross,
      });
    }
  }

  const portCross: Map<string, number> = new Map<string, number>();
  for (const [key, requests] of portRequests) {
    const nodeId: string = key.split("\u0000")[0];
    const rect: RcRect | undefined = nodeRects.get(nodeId);
    if (rect === undefined) {
      continue;
    }
    requests.sort(
      (a: PortRequest, b: PortRequest): number =>
        a.otherCross - b.otherCross || a.edgeIndex - b.edgeIndex,
    );
    const size: number = rect.crossEnd - rect.crossStart;
    const inset: number = Math.min(metrics.portInset, size / 4);
    const span: number = Math.max(0, size - inset * 2);
    requests.forEach((request: PortRequest, index: number): void => {
      const cross: number =
        span <= 0.001
          ? rect.crossStart + size / 2
          : rect.crossStart +
            inset +
            (span * (index + 1)) / (requests.length + 1);
      portCross.set(portKey(request.edgeIndex, request.side), cross);
    });
  }

  const portAt = (edgeIndex: number, side: string, fallback: number): number =>
    portCross.get(portKey(edgeIndex, side)) ?? fallback;

  /*
   * Distinct attachment points where several edges used to collapse onto one:
   * group boundaries, same-rank node sides, and repeated self loops.
   */
  interface GroupPortRequest {
    readonly edgeIndex: number;
    readonly end: string;
    readonly side: string;
    readonly otherCross: number;
  }
  const groupPortRequests: Map<string, GroupPortRequest[]> = new Map<
    string,
    GroupPortRequest[]
  >();
  const addGroupPort = (groupId: string, request: GroupPortRequest): void => {
    const key: string = `${groupId}\u0000${request.side}`;
    const list: GroupPortRequest[] = groupPortRequests.get(key) ?? [];
    list.push(request);
    groupPortRequests.set(key, list);
  };
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const edgeDirection: EdgeDirection = directions.get(edgeIndex) ?? "forward";
    const fromRect: RcRect | null = endpointRect(edge.from);
    const toRect: RcRect | null = endpointRect(edge.to);
    if (fromRect === null || toRect === null) {
      continue;
    }
    if (edge.from.kind === "group") {
      addGroupPort(edge.from.id, {
        edgeIndex,
        end: "from",
        side: edgeDirection === "back" ? "rankStart" : "rankEnd",
        otherCross: centerOf(toRect).cross,
      });
    }
    if (edge.to.kind === "group") {
      addGroupPort(edge.to.id, {
        edgeIndex,
        end: "to",
        side: edgeDirection === "back" ? "rankEnd" : "rankStart",
        otherCross: centerOf(fromRect).cross,
      });
    }
  }
  const groupPortCross: Map<string, number> = new Map<string, number>();
  for (const [key, requests] of groupPortRequests) {
    const groupId: string = key.split("\u0000")[0];
    const rect: RcRect | undefined = groupBoxes.get(groupId);
    if (rect === undefined) {
      continue;
    }
    requests.sort(
      (a: GroupPortRequest, b: GroupPortRequest): number =>
        a.otherCross - b.otherCross || a.edgeIndex - b.edgeIndex,
    );
    const size: number = rect.crossEnd - rect.crossStart;
    const inset: number = Math.min(metrics.portInset, size / 4);
    const span: number = Math.max(0, size - inset * 2);
    requests.forEach((request: GroupPortRequest, index: number): void => {
      const cross: number =
        span <= 0.001
          ? rect.crossStart + size / 2
          : rect.crossStart + inset + (span * (index + 1)) / (requests.length + 1);
      groupPortCross.set(`${request.edgeIndex}:${request.end}`, cross);
    });
  }

  interface SameRankRequest {
    readonly edgeIndex: number;
    readonly end: string;
    readonly otherRank: number;
  }
  const sameRankRequests: Map<string, SameRankRequest[]> = new Map<
    string,
    SameRankRequest[]
  >();
  const addSameRank = (nodeId: string, request: SameRankRequest): void => {
    const key: string = `${nodeId}\u0000${request.end}`;
    const list: SameRankRequest[] = sameRankRequests.get(key) ?? [];
    list.push(request);
    sameRankRequests.set(key, list);
  };
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    if ((directions.get(edgeIndex) ?? "forward") !== "same") {
      continue;
    }
    const fromRect: RcRect | null = endpointRect(edge.from);
    const toRect: RcRect | null = endpointRect(edge.to);
    if (fromRect === null || toRect === null) {
      continue;
    }
    addSameRank(edge.from.id, {
      edgeIndex,
      end: "from",
      otherRank: centerOf(toRect).rank,
    });
    addSameRank(edge.to.id, {
      edgeIndex,
      end: "to",
      otherRank: centerOf(fromRect).rank,
    });
  }
  const sameRankPort: Map<string, number> = new Map<string, number>();
  for (const [key, requests] of sameRankRequests) {
    const nodeId: string = key.split("\u0000")[0];
    const rect: RcRect | undefined = nodeRects.get(nodeId);
    if (rect === undefined) {
      continue;
    }
    requests.sort(
      (a: SameRankRequest, b: SameRankRequest): number =>
        a.otherRank - b.otherRank || a.edgeIndex - b.edgeIndex,
    );
    const size: number = rect.rankEnd - rect.rankStart;
    const inset: number = Math.min(metrics.portInset, size / 4);
    const span: number = Math.max(0, size - inset * 2);
    requests.forEach((request: SameRankRequest, index: number): void => {
      const rank: number =
        span <= 0.001
          ? rect.rankStart + size / 2
          : rect.rankStart + inset + (span * (index + 1)) / (requests.length + 1);
      sameRankPort.set(`${request.edgeIndex}:${request.end}`, rank);
    });
  }

  const loopReach: Map<number, number> = new Map<number, number>();
  const loopCounts: Map<string, number> = new Map<string, number>();
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    if ((directions.get(edgeIndex) ?? "forward") !== "self") {
      continue;
    }
    const count: number = loopCounts.get(edge.from.id) ?? 0;
    loopCounts.set(edge.from.id, count + 1);
    loopReach.set(edgeIndex, metrics.selfLoopSize * (1 + count * 0.75));
  }

  type ScreenSide = "top" | "bottom" | "left" | "right";

  /*
   * Shape-aware attachment: ports are distributed on the node's bounding box,
   * but the arrow must touch the drawn outline. Diamonds slope inward and
   * cylinders curve, so the boundary point is computed on the rendered screen
   * rect and converted back to rank/cross space.
   */
  const shapeBoundary = (
    screen: FlowBounds,
    shape: FlowShape,
    side: ScreenSide,
    free: number,
  ): FlowPoint => {
    const cx: number = screen.minX + screen.width / 2;
    const cy: number = screen.minY + screen.height / 2;
    const hw: number = Math.max(0.001, screen.width / 2);
    const hh: number = Math.max(0.001, screen.height / 2);
    if (shape === "diamond") {
      if (side === "top" || side === "bottom") {
        const inset: number = hh * Math.min(1, Math.abs(free - cx) / hw);
        return {
          x: free,
          y: side === "top" ? cy - hh + inset : cy + hh - inset,
        };
      }
      const inset: number = hw * Math.min(1, Math.abs(free - cy) / hh);
      return {
        x: side === "left" ? cx - hw + inset : cx + hw - inset,
        y: free,
      };
    }
    if (shape === "circle") {
      const radius: number = Math.min(hw, hh);
      if (side === "top" || side === "bottom") {
        const dx: number = Math.max(-radius, Math.min(radius, free - cx));
        const dy: number = Math.sqrt(Math.max(0, radius * radius - dx * dx));
        return { x: cx + dx, y: side === "top" ? cy - dy : cy + dy };
      }
      const dy: number = Math.max(-radius, Math.min(radius, free - cy));
      const dx: number = Math.sqrt(Math.max(0, radius * radius - dy * dy));
      return { x: side === "left" ? cx - dx : cx + dx, y: cy + dy };
    }
    if (shape === "cylinder") {
      const ry: number = Math.min(metrics.cylinderCapHeight, screen.height / 4);
      if (side === "top" || side === "bottom") {
        const ratio: number = Math.min(1, Math.abs(free - cx) / hw);
        const bulge: number = ry * Math.sqrt(Math.max(0, 1 - ratio * ratio));
        return {
          x: free,
          y: side === "top" ? screen.minY + ry - bulge : screen.maxY - ry + bulge,
        };
      }
      const bodyMin: number = screen.minY + ry;
      const bodyMax: number = screen.maxY - ry;
      return {
        x: side === "left" ? screen.minX : screen.maxX,
        y: Math.min(bodyMax, Math.max(bodyMin, free)),
      };
    }
    if (side === "top") {
      return { x: free, y: screen.minY };
    }
    if (side === "bottom") {
      return { x: free, y: screen.maxY };
    }
    return { x: side === "left" ? screen.minX : screen.maxX, y: free };
  };

  const shapeOf = (endpoint: FlowEndpoint): FlowShape =>
    endpoint.kind === "node"
      ? nodeById.get(endpoint.id)?.shape ?? "rectangle"
      : "rectangle";

  /** Rank coordinate where a rank-side port meets the node outline. */
  const rankAttach = (
    rect: RcRect,
    shape: FlowShape,
    atStart: boolean,
    cross: number,
  ): number => {
    const screen: FlowBounds = mapRect(rect);
    let side: ScreenSide;
    if (horizontal) {
      const left: boolean = atStart ? !mirrorRank : mirrorRank;
      side = left ? "left" : "right";
    } else {
      const top: boolean = atStart ? !mirrorRank : mirrorRank;
      side = top ? "top" : "bottom";
    }
    const point: FlowPoint = shapeBoundary(screen, shape, side, cross);
    if (horizontal) {
      return mirrorRank ? rankExtent - point.x : point.x;
    }
    return mirrorRank ? rankExtent - point.y : point.y;
  };

  /** Cross coordinate where a cross-side port meets the node outline. */
  const crossAttach = (
    rect: RcRect,
    shape: FlowShape,
    atStart: boolean,
    rank: number,
  ): number => {
    const screen: FlowBounds = mapRect(rect);
    const side: ScreenSide = horizontal
      ? atStart
        ? "top"
        : "bottom"
      : atStart
        ? "left"
        : "right";
    const free: number = mirrorRank ? rankExtent - rank : rank;
    const point: FlowPoint = shapeBoundary(screen, shape, side, free);
    return horizontal ? point.y : point.x;
  };

  /** Keep a cross-side port on a cylinder's straight body. */
  const clampCrossSideRank = (
    rect: RcRect,
    shape: FlowShape,
    rank: number,
  ): number => {
    if (shape !== "cylinder" || horizontal) {
      return rank;
    }
    const screen: FlowBounds = mapRect(rect);
    const ry: number = Math.min(metrics.cylinderCapHeight, screen.height / 4);
    const screenRank: number = mirrorRank ? rankExtent - rank : rank;
    const clamped: number = Math.min(
      screen.maxY - ry,
      Math.max(screen.minY + ry, screenRank),
    );
    return mirrorRank ? rankExtent - clamped : clamped;
  };

  /*
   * Back edges each get their own rail slot outside the lanes, so parallel
   * vertical runs never coincide.
   */
  const backRail: Map<number, number> = new Map<number, number>();
  let backSlot: number = 0;
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    if ((directions.get(edgeIndex) ?? "forward") !== "back") {
      continue;
    }
    backRail.set(edgeIndex, maxExtent + trackGap * (backSlot + 1));
    backSlot += 1;
  }

  /*
   * Cross sequence of each edge: source port, dummy channels in order, target
   * port (or the rail in between for a back edge). It lines up one-to-one
   * with the edge's jog gaps.
   */
  const edgeCrossSequence: Map<number, readonly number[]> = new Map<
    number,
    readonly number[]
  >();
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const edgeDirection: EdgeDirection = directions.get(edgeIndex) ?? "forward";
    const fromRect: RcRect | null = endpointRect(edge.from);
    const toRect: RcRect | null = endpointRect(edge.to);
    if (fromRect === null || toRect === null) {
      edgeCrossSequence.set(edgeIndex, []);
      continue;
    }
    const sourceFallback: number = (fromRect.crossStart + fromRect.crossEnd) / 2;
    const targetFallback: number = (toRect.crossStart + toRect.crossEnd) / 2;
    const sourceCross: number =
      edge.from.kind === "node"
        ? portAt(
            edgeIndex,
            edgeDirection === "back" ? "rankStart" : "rankEnd",
            sourceFallback,
          )
        : groupPortCross.get(`${edgeIndex}:from`) ?? sourceFallback;
    const targetCross: number =
      edge.to.kind === "node"
        ? portAt(
            edgeIndex,
            edgeDirection === "back" ? "rankEnd" : "rankStart",
            targetFallback,
          )
        : groupPortCross.get(`${edgeIndex}:to`) ?? targetFallback;

    if (edgeDirection === "forward") {
      const sequence: number[] = [sourceCross];
      for (const key of chainDummies.get(edgeIndex) ?? []) {
        const dummy: LayerElement | undefined = elements.get(key);
        if (dummy !== undefined) {
          sequence.push(dummy.cross + dummy.crossSize / 2);
        }
      }
      sequence.push(targetCross);
      edgeCrossSequence.set(edgeIndex, sequence);
    } else if (edgeDirection === "back") {
      edgeCrossSequence.set(edgeIndex, [
        sourceCross,
        backRail.get(edgeIndex) ?? maxExtent,
        targetCross,
      ]);
    } else if (edgeDirection === "same") {
      const forwardCross: boolean = toRect.crossStart >= fromRect.crossEnd;
      edgeCrossSequence.set(
        edgeIndex,
        forwardCross
          ? [fromRect.crossEnd, toRect.crossStart]
          : [fromRect.crossStart, toRect.crossEnd],
      );
    } else {
      edgeCrossSequence.set(edgeIndex, []);
    }
  }

  interface JogRecord {
    readonly id: string;
    readonly edgeIndex: number;
    readonly gap: number;
    readonly a: number;
    readonly b: number;
  }
  const jogsByGap: Map<number, JogRecord[]> = new Map<number, JogRecord[]>();
  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const gaps: readonly number[] = jogGaps.get(edgeIndex) ?? [];
    const sequence: readonly number[] = edgeCrossSequence.get(edgeIndex) ?? [];
    for (let i: number = 0; i < gaps.length; i += 1) {
      const gap: number = gaps[i];
      const list: JogRecord[] = jogsByGap.get(gap) ?? [];
      list.push({
        id: `${edgeIndex}:${i}`,
        edgeIndex,
        gap,
        a: sequence[i] ?? 0,
        b: sequence[i + 1] ?? 0,
      });
      jogsByGap.set(gap, list);
    }
  }
  /*
   * Track order inside a gap is a precedence problem, not just a sort: when
   * one edge's lower vertical shares an x with another edge's upper vertical,
   * the upper edge's track must stay above the lower edge's track. A
   * topological order satisfies every such pair; a cycle falls back to the
   * geometry order for the remaining edges.
   */
  const trackIndex: Map<string, number> = new Map<string, number>();
  for (const list of jogsByGap.values()) {
    const after: Map<string, Set<string>> = new Map<string, Set<string>>();
    const indegree: Map<string, number> = new Map<string, number>();
    for (const jog of list) {
      indegree.set(jog.id, 0);
    }
    const addPrecedence = (first: string, second: string): void => {
      const set: Set<string> = after.get(first) ?? new Set<string>();
      if (set.has(second)) {
        return;
      }
      set.add(second);
      after.set(first, set);
      indegree.set(second, (indegree.get(second) ?? 0) + 1);
    };
    for (let i: number = 0; i < list.length; i += 1) {
      for (let j: number = i + 1; j < list.length; j += 1) {
        const a: JogRecord = list[i];
        const b: JogRecord = list[j];
        if (Math.abs(a.b - b.a) < 0.5) {
          addPrecedence(b.id, a.id);
        }
        if (Math.abs(b.b - a.a) < 0.5) {
          addPrecedence(a.id, b.id);
        }
      }
    }
    const ordered: JogRecord[] = [];
    const used: Set<string> = new Set<string>();
    while (ordered.length < list.length) {
      const ready: JogRecord[] = list.filter(
        (jog: JogRecord): boolean =>
          !used.has(jog.id) && (indegree.get(jog.id) ?? 0) === 0,
      );
      if (ready.length === 0) {
        for (const jog of list) {
          if (!used.has(jog.id)) {
            ordered.push(jog);
            used.add(jog.id);
          }
        }
        break;
      }
      ready.sort(
        (a: JogRecord, b: JogRecord): number =>
          Math.min(a.a, a.b) - Math.min(b.a, b.b) || a.edgeIndex - b.edgeIndex,
      );
      const pick: JogRecord = ready[0];
      used.add(pick.id);
      ordered.push(pick);
      for (const next of after.get(pick.id) ?? new Set<string>()) {
        indegree.set(next, (indegree.get(next) ?? 1) - 1);
      }
    }
    ordered.forEach((jog: JogRecord, index: number): void => {
      trackIndex.set(jog.id, index);
    });
  }
  const trackRank = (edgeIndex: number, gap: number, jog: number): number => {
    const index: number = trackIndex.get(`${edgeIndex}:${jog}`) ?? 0;
    return (
      (rankStart[gap] ?? 0) +
      (rankThickness[gap] ?? 0) +
      (gapLead[gap] ?? 0) +
      trackGap * 1.5 +
      laneOffset(gap, index)
    );
  };

  // Orthogonal routing in rank/cross space.
  const edgeRoutes: Map<number, EdgeRoute> = new Map<number, EdgeRoute>();
  const labelBoxes: Map<number, LabelBox> = new Map<number, LabelBox>();
  const pendingLabels: PendingLabel[] = [];
  const edgeSegments: Map<number, readonly RcSegment[]> = new Map<
    number,
    readonly RcSegment[]
  >();

  for (
    let edgeIndex: number = 0;
    edgeIndex < document.edges.length;
    edgeIndex += 1
  ) {
    const edge: FlowEdge = document.edges[edgeIndex];
    const edgeDirection: EdgeDirection = directions.get(edgeIndex) ?? "forward";
    const fromRect: RcRect | null = endpointRect(edge.from);
    const toRect: RcRect | null = endpointRect(edge.to);
    if (fromRect === null || toRect === null) {
      edgeRoutes.set(edgeIndex, { direction: edgeDirection, points: [] });
      continue;
    }

    const sequence: readonly number[] = edgeCrossSequence.get(edgeIndex) ?? [];
    const points: RcPoint[] = [];
    if (edgeDirection === "self") {
      const crossCenter: number = (fromRect.crossStart + fromRect.crossEnd) / 2;
      const p0: number =
        edge.from.kind === "group"
          ? groupPortCross.get(`${edgeIndex}:from`) ?? crossCenter
          : portAt(edgeIndex, "rankEnd", crossCenter);
      const p1: number =
        edge.to.kind === "group"
          ? groupPortCross.get(`${edgeIndex}:to`) ?? crossCenter
          : portAt(edgeIndex, "rankStart", crossCenter);
      const reach: number = loopReach.get(edgeIndex) ?? metrics.selfLoopSize;
      points.push({
        rank: rankAttach(fromRect, shapeOf(edge.from), false, p0),
        cross: p0,
      });
      points.push({ rank: fromRect.rankEnd + reach / 2, cross: p0 });
      points.push({
        rank: fromRect.rankEnd + reach / 2,
        cross: fromRect.crossEnd + reach,
      });
      points.push({
        rank: fromRect.rankStart - reach / 2,
        cross: fromRect.crossEnd + reach,
      });
      points.push({ rank: fromRect.rankStart - reach / 2, cross: p1 });
      points.push({
        rank: rankAttach(fromRect, shapeOf(edge.from), true, p1),
        cross: p1,
      });
    } else if (edgeDirection === "same") {
      const forwardCross: boolean = toRect.crossStart >= fromRect.crossEnd;
      const fromShape: FlowShape = shapeOf(edge.from);
      const toShape: FlowShape = shapeOf(edge.to);
      const fromRank: number = clampCrossSideRank(
        fromRect,
        fromShape,
        sameRankPort.get(`${edgeIndex}:from`) ??
          (fromRect.rankStart + fromRect.rankEnd) / 2,
      );
      const toRank: number = clampCrossSideRank(
        toRect,
        toShape,
        sameRankPort.get(`${edgeIndex}:to`) ??
          (toRect.rankStart + toRect.rankEnd) / 2,
      );
      const fromCross: number = crossAttach(
        fromRect,
        fromShape,
        !forwardCross,
        fromRank,
      );
      const toCross: number = crossAttach(
        toRect,
        toShape,
        forwardCross,
        toRank,
      );
      const gap: number =
        jogGaps.get(edgeIndex)?.[0] ??
        Math.min(rankCount - 1, endpointRankSpan(edge.from).max + 1);
      const track: number = trackRank(edgeIndex, gap, 0);
      points.push({ rank: fromRank, cross: fromCross });
      points.push({ rank: track, cross: fromCross });
      points.push({ rank: track, cross: toCross });
      points.push({ rank: toRank, cross: toCross });
    } else {
      const forward: boolean = edgeDirection === "forward";
      const fromShape: FlowShape = shapeOf(edge.from);
      const toShape: FlowShape = shapeOf(edge.to);
      const sourceCross: number =
        sequence[0] ?? (fromRect.crossStart + fromRect.crossEnd) / 2;
      const targetCross: number =
        sequence[sequence.length - 1] ??
        (toRect.crossStart + toRect.crossEnd) / 2;

      if (!forward) {
        const sourceRank: number = rankAttach(
          fromRect,
          fromShape,
          true,
          sourceCross,
        );
        const targetRank: number = rankAttach(
          toRect,
          toShape,
          false,
          targetCross,
        );
        const rail: number = sequence[1] ?? maxExtent + trackGap;
        const sourceGap: number = Math.max(
          0,
          endpointRankSpan(edge.from).min - 1,
        );
        const targetGap: number = Math.min(
          rankCount - 1,
          endpointRankSpan(edge.to).max,
        );
        const sourceTrack: number = trackRank(edgeIndex, sourceGap, 0);
        const targetTrack: number = trackRank(edgeIndex, targetGap, 1);
        points.push({ rank: sourceRank, cross: sourceCross });
        points.push({ rank: sourceTrack, cross: sourceCross });
        points.push({ rank: sourceTrack, cross: rail });
        points.push({ rank: targetTrack, cross: rail });
        points.push({ rank: targetTrack, cross: targetCross });
        points.push({ rank: targetRank, cross: targetCross });
      } else {
        const sourceRank: number = rankAttach(
          fromRect,
          fromShape,
          false,
          sourceCross,
        );
        const targetRank: number = rankAttach(
          toRect,
          toShape,
          true,
          targetCross,
        );
        const dummies: readonly string[] = chainDummies.get(edgeIndex) ?? [];
        let cursorCross: number = sourceCross;
        points.push({ rank: sourceRank, cross: cursorCross });
        for (let k: number = 0; k < dummies.length; k += 1) {
          const dummy: LayerElement | undefined = elements.get(dummies[k]);
          if (dummy === undefined) {
            continue;
          }
          const dummyCross: number = sequence[k + 1] ?? dummy.cross + dummy.crossSize / 2;
          const dummyRank: number =
            rankStart[dummy.rank] +
            (rankThickness[dummy.rank] - dummy.rankSize) / 2 +
            dummy.rankSize / 2;
          const track: number = trackRank(edgeIndex, dummy.rank - 1, k);
          points.push({ rank: track, cross: cursorCross });
          points.push({ rank: track, cross: dummyCross });
          points.push({ rank: dummyRank, cross: dummyCross });
          cursorCross = dummyCross;
        }
        const targetRankIndex: number = Math.max(
          0,
          endpointRankSpan(edge.to).min - 1,
        );
        const endTrack: number = trackRank(
          edgeIndex,
          targetRankIndex,
          dummies.length,
        );
        points.push({ rank: endTrack, cross: cursorCross });
        points.push({ rank: endTrack, cross: targetCross });
        points.push({ rank: targetRank, cross: targetCross });
      }
    }

    edgeRoutes.set(edgeIndex, { direction: edgeDirection, points });

    edgeSegments.set(edgeIndex, segmentsOf(points));

    if (edge.label === null) {
      continue;
    }
    const labelMaxWidth: number = Math.max(
      1,
      metrics.maxEdgeLabelWidth - metrics.edgeLabelPaddingX * 2,
    );
    const labelLines: readonly string[] = wrapLines(
      edge.lines.length > 0 ? edge.lines : [edge.label],
      {
        maxWidth: labelMaxWidth,
        fontSize: metrics.edgeLabelFontSize,
        charWidth: metrics.edgeLabelCharWidth,
      },
    );
    const labelBlock = measureBlock(
      labelLines,
      metrics.edgeLabelFontSize,
      metrics.edgeLabelLineHeight,
      metrics.edgeLabelCharWidth,
    );
    pendingLabels.push({
      edgeIndex,
      text: edge.label,
      lines: labelLines,
      width: labelBlock.width + metrics.edgeLabelPaddingX * 2,
      height: labelBlock.height + metrics.edgeLabelPaddingY * 2,
      points,
      arrow: edge.arrow,
    });
  }

  /*
   * Label placement is global and anchored: every chip is centered on a
   * straight orthogonal run of its own edge, so the line enters and exits
   * under the chip along that run. Candidates come from each segment's usable
   * run (corner trims plus the target arrowhead zone), are scored against the
   * collision contract, and are ordered by the preference tuple. A label is
   * never dropped: with no clean candidate the least-bad adjacent one is
   * kept, counted as a failure, and its rank gap gets a larger floor for the
   * next bounded pass.
   */
  interface GapDemand {
    readonly gap: number;
    readonly size: number;
  }

  interface LaneSpacingDemand {
    readonly gap: number;
    readonly index: number;
    readonly size: number;
  }

  interface LabelPlacementResult {
    readonly failures: number;
    readonly demands: readonly GapDemand[];
    readonly laneDemands: readonly LaneSpacingDemand[];
  }

  interface CandidateScore {
    readonly score: number;
    readonly hard: boolean;
  }

  interface LabelCandidate {
    readonly rect: RcRect;
    readonly screenHorizontal: boolean;
    readonly usableLength: number;
    readonly midpointDistance: number;
    readonly segmentIndex: number;
    readonly positionIndex: number;
    readonly anchorRank: number;
    readonly spanLo: number;
    readonly spanHi: number;
    readonly alongRank: boolean;
    readonly anchor: RcSegment;
  }

  const placeLabels = (): LabelPlacementResult => {
    /*
     * The title is always painted at the final screen top-left, so clearance
     * is checked against its visible text box after mapping, not against the
     * rank-start band (which is the bottom for BT and the left for LR).
     */
    const titleBoxes: readonly FlowBounds[] = [...groupBoxes.values()].map(
      (box: RcRect): FlowBounds => {
        const final: FlowBounds = mapRect(box);
        // The whole reserved band, a superset of the visible title text: the
        // title always paints at the final top-left for every direction.
        return {
          minX: final.minX,
          minY: final.minY,
          maxX: final.maxX,
          maxY: final.minY + metrics.groupLabelHeight,
          width: final.width,
          height: metrics.groupLabelHeight,
        };
      },
    );
    const arrowRects: RcRect[] = [];
    for (const route of edgeRoutes.values()) {
      const last: RcPoint | undefined = route.points[route.points.length - 1];
      if (last === undefined) {
        continue;
      }
      arrowRects.push({
        rankStart: last.rank - metrics.arrowLength,
        rankEnd: last.rank + metrics.arrowLength,
        crossStart: last.cross - metrics.arrowWidth,
        crossEnd: last.cross + metrics.arrowWidth,
      });
    }

    const placed: RcRect[] = [];
    const sorted: readonly PendingLabel[] = [...pendingLabels].sort(
      (a: PendingLabel, b: PendingLabel): number =>
        b.width * b.height - a.width * a.height || a.edgeIndex - b.edgeIndex,
    );
    const gapDemands: number[] = rankThickness.map((): number => 0);
    /*
     * Rank-axis half extent of the chip placed on each track lane, per gap.
     * Adjacent lanes reserve room for both chips plus clearance.
     */
    const laneHalves: number[][] = rankThickness.map((): number[] => []);
    const hopRadius: number = metrics.edgeHopRadius ?? 6;
    let failures: number = 0;

    /**
     * The rank gap a chip occupies: the gap with the largest overlap with
     * the chip's rank extent, or -1 when its extent stays on rank bands. A
     * stub anchor at a node boundary still reserves space in the gap its chip
     * spills into, while a same-rank or self-loop chip that touches no gap
     * leaves every gap alone.
     */
    const gapOfRank = (rank: number, half: number): number => {
      let best: number = -1;
      let bestOverlap: number = 0;
      for (let gap: number = 0; gap < rankCount; gap += 1) {
        const start: number = (rankStart[gap] ?? 0) + (rankThickness[gap] ?? 0);
        const end: number = start + (gapSizes[gap] ?? metrics.rankGap);
        const overlap: number =
          Math.min(end, rank + half) - Math.max(start, rank - half);
        if (overlap > bestOverlap + 0.001) {
          bestOverlap = overlap;
          best = gap;
        }
      }
      return best;
    };

    /**
     * Whether `other` crosses the anchor segment perpendicularly inside the
     * chip's along span, widened by the hop radius so a bridge arc under the
     * chip counts too.
     */
    const crossesAnchor = (
      anchor: RcSegment,
      other: RcSegment,
      spanLo: number,
      spanHi: number,
    ): boolean => {
      const anchorRankAxis: boolean =
        Math.abs(anchor.a.rank - anchor.b.rank) >=
        Math.abs(anchor.a.cross - anchor.b.cross);
      const otherRankAxis: boolean =
        Math.abs(other.a.rank - other.b.rank) >=
        Math.abs(other.a.cross - other.b.cross);
      if (anchorRankAxis === otherRankAxis) {
        return false;
      }
      const rankAxis: RcSegment = anchorRankAxis ? anchor : other;
      const crossAxis: RcSegment = anchorRankAxis ? other : anchor;
      const rank: number = crossAxis.a.rank;
      const cross: number = rankAxis.a.cross;
      if (
        rank < Math.min(rankAxis.a.rank, rankAxis.b.rank) - 0.001 ||
        rank > Math.max(rankAxis.a.rank, rankAxis.b.rank) + 0.001
      ) {
        return false;
      }
      if (
        cross < Math.min(crossAxis.a.cross, crossAxis.b.cross) - 0.001 ||
        cross > Math.max(crossAxis.a.cross, crossAxis.b.cross) + 0.001
      ) {
        return false;
      }
      const along: number = anchorRankAxis ? rank : cross;
      return along >= spanLo - hopRadius && along <= spanHi + hopRadius;
    };

    /*
     * The preference tuple: screen-horizontal before screen-vertical, longer
     * usable run, anchor nearer the segment midpoint, segment index in travel
     * order, position order, then rect coordinates as the final
     * deterministic tie-break.
     */
    const compareCandidates = (a: LabelCandidate, b: LabelCandidate): number =>
      (a.screenHorizontal === b.screenHorizontal
        ? 0
        : a.screenHorizontal
          ? -1
          : 1) ||
      b.usableLength - a.usableLength ||
      a.midpointDistance - b.midpointDistance ||
      a.segmentIndex - b.segmentIndex ||
      a.positionIndex - b.positionIndex ||
      a.rect.rankStart - b.rect.rankStart ||
      a.rect.crossStart - b.rect.crossStart ||
      a.rect.rankEnd - b.rect.rankEnd ||
      a.rect.crossEnd - b.rect.crossEnd;

    /**
     * The collision contract; the owning edge is the anchor, not an obstacle.
     * `hard` marks a collision with a node, chip, title, or arrowhead, as
     * opposed to the soft other-edge segment and crossing penalties.
     */
    const scoreCandidate = (
      candidate: LabelCandidate,
      pending: PendingLabel,
    ): CandidateScore => {
      const rect: RcRect = candidate.rect;
      let score: number = 0;
      let hard: boolean = false;
      for (const node of nodeRects.values()) {
        if (rectsOverlap(rect, node, 2)) {
          score += 1000;
          hard = true;
        }
      }
      const mapped: FlowBounds = mapRect(rect);
      for (const title of titleBoxes) {
        if (
          mapped.minX < title.maxX + 2 &&
          title.minX < mapped.maxX + 2 &&
          mapped.minY < title.maxY + 2 &&
          title.minY < mapped.maxY + 2
        ) {
          score += 100;
          hard = true;
        }
      }
      for (const label of placed) {
        if (rectsOverlap(rect, label, 2)) {
          score += 500;
          hard = true;
        }
      }
      for (const arrow of arrowRects) {
        if (rectsOverlap(rect, arrow, 0)) {
          score += 50;
          hard = true;
        }
      }
      for (const [index, segments] of edgeSegments) {
        if (index === pending.edgeIndex) {
          continue;
        }
        let hit: boolean = false;
        let crossed: boolean = false;
        for (const segment of segments) {
          if (!hit && segmentHitsRect(segment, rect, 2)) {
            hit = true;
          }
          if (
            !crossed &&
            crossesAnchor(
              candidate.anchor,
              segment,
              candidate.spanLo,
              candidate.spanHi,
            )
          ) {
            crossed = true;
          }
          if (hit && crossed) {
            break;
          }
        }
        if (hit) {
          score += 10;
        }
        if (crossed) {
          score += 20;
        }
      }
      return { score, hard };
    };

    /**
     * Centered candidates for one chip. Fitting segments come first; when
     * none fits, every real segment still offers its midpoint as a least-bad
     * anchor, and a single-point route anchors on the point itself.
     */
    const candidatesFor = (
      pending: PendingLabel,
      rankHalf: number,
      crossHalf: number,
    ): LabelCandidate[] => {
      const collect = (fitsOnly: boolean): LabelCandidate[] => {
        const candidates: LabelCandidate[] = [];
        for (const run of straightRuns(pending.points)) {
          const alongRank: boolean = run.alongRank;
          const length: number = run.length;
          const positive: boolean = run.positive;
          /*
           * Corner trims apply only at real direction changes: the adjacent
           * non-collinear segment length caps the half-length, so interior
           * collinear or duplicate vertices do not shorten the run.
           */
          const startTrim: number = Math.min(
            metrics.edgeCornerRadius,
            length / 2,
            run.beforeLength / 2,
          );
          const endTrim: number = Math.min(
            metrics.edgeCornerRadius,
            length / 2,
            run.afterLength / 2,
          );
          const rawStart: number = alongRank
            ? Math.min(run.a.rank, run.b.rank)
            : Math.min(run.a.cross, run.b.cross);
          const rawEnd: number = alongRank
            ? Math.max(run.a.rank, run.b.rank)
            : Math.max(run.a.cross, run.b.cross);
          let lo: number = rawStart + (positive ? startTrim : endTrim);
          let hi: number = rawEnd - (positive ? endTrim : startTrim);
          if (run.reachesEnd && pending.arrow) {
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
          const alongHalf: number = alongRank ? rankHalf : crossHalf;
          const span: number = alongHalf * 2;
          const fits: boolean = hi - lo >= span;
          if (fitsOnly && !fits) {
            continue;
          }
          const fixed: number = run.fixed;
          const midpoint: number = (lo + hi) / 2;
          const positions: readonly number[] = fits
            ? LABEL_FRACTIONS.map(
                (fraction: number): number =>
                  lo + alongHalf + (hi - lo - span) * fraction,
              )
            : [midpoint];
          positions.forEach((position: number, positionIndex: number): void => {
            /*
             * The chip is centered on the run: the line passes under the
             * opaque chip, entering and exiting along the straight span.
             */
            const rect: RcRect = alongRank
              ? {
                  rankStart: position - rankHalf,
                  rankEnd: position + rankHalf,
                  crossStart: fixed - crossHalf,
                  crossEnd: fixed + crossHalf,
                }
              : {
                  crossStart: position - crossHalf,
                  crossEnd: position + crossHalf,
                  rankStart: fixed - rankHalf,
                  rankEnd: fixed + rankHalf,
                };
            candidates.push({
              rect,
              screenHorizontal:
                (alongRank && horizontal) || (!alongRank && !horizontal),
              usableLength: hi - lo,
              midpointDistance: Math.abs(position - midpoint),
              segmentIndex: run.endIndex,
              positionIndex,
              anchorRank: alongRank ? position : fixed,
              spanLo: position - alongHalf,
              spanHi: position + alongHalf,
              alongRank,
              anchor: { a: run.a, b: run.b },
            });
          });
        }
        return candidates;
      };
      const fitting: LabelCandidate[] = collect(true);
      if (fitting.length > 0) {
        return fitting;
      }
      const fallback: LabelCandidate[] = collect(false);
      if (fallback.length > 0) {
        return fallback;
      }
      const point: RcPoint | undefined =
        pending.points[pending.points.length - 1];
      if (point === undefined) {
        return [];
      }
      const rect: RcRect = {
        rankStart: point.rank - rankHalf,
        rankEnd: point.rank + rankHalf,
        crossStart: point.cross - crossHalf,
        crossEnd: point.cross + crossHalf,
      };
      return [
        {
          rect,
          screenHorizontal: !horizontal,
          usableLength: 0,
          midpointDistance: 0,
          segmentIndex: 0,
          positionIndex: 0,
          anchorRank: point.rank,
          spanLo: point.cross - crossHalf,
          spanHi: point.cross + crossHalf,
          alongRank: false,
          anchor: { a: point, b: point },
        },
      ];
    };

    /**
     * The track lane a candidate's screen-horizontal run sits on, if any:
     * match the run's fixed rank coordinate against the edge's own jog tracks.
     * Self loops and horizontal runs that are not jog tracks match none.
     */
    const trackLaneOf = (
      edgeIndex: number,
      candidate: LabelCandidate,
    ): { readonly gap: number; readonly index: number } | null => {
      if (horizontal || candidate.alongRank) {
        return null;
      }
      const gaps: readonly number[] = jogGaps.get(edgeIndex) ?? [];
      for (let jog: number = 0; jog < gaps.length; jog += 1) {
        const gap: number = gaps[jog];
        if (Math.abs(trackRank(edgeIndex, gap, jog) - candidate.anchorRank) < 0.5) {
          return { gap, index: trackIndex.get(`${edgeIndex}:${jog}`) ?? 0 };
        }
      }
      return null;
    };

    for (const pending of sorted) {
      /*
       * Chip extents in rank/cross space: the text width always stays on the
       * final screen x axis, so LR/RL put it on the rank axis and TB/TD/BT on
       * the cross axis. No width/height swap.
       */
      const crossHalf: number = horizontal
        ? pending.height / 2
        : pending.width / 2;
      const rankHalf: number = horizontal
        ? pending.width / 2
        : pending.height / 2;
      const candidates: LabelCandidate[] = candidatesFor(
        pending,
        rankHalf,
        crossHalf,
      ).sort(compareCandidates);

      let best: LabelCandidate | null = null;
      let bestScore: number = Number.POSITIVE_INFINITY;
      let bestHard: boolean = false;
      for (const candidate of candidates) {
        const scored: CandidateScore = scoreCandidate(candidate, pending);
        if (scored.score < bestScore) {
          bestScore = scored.score;
          best = candidate;
          bestHard = scored.hard;
        }
        if (scored.score === 0) {
          best = candidate;
          bestScore = 0;
          bestHard = false;
          break;
        }
      }

      /*
       * A chip centred on a screen-horizontal track lane reserves the lane
       * spacing to its neighbours: the lower line moves, never the chip.
       */
      const lane: { readonly gap: number; readonly index: number } | null =
        best === null ? null : trackLaneOf(pending.edgeIndex, best);
      if (lane !== null) {
        const halves: number[] = laneHalves[lane.gap] ?? [];
        halves[lane.index] = Math.max(halves[lane.index] ?? 0, rankHalf);
        laneHalves[lane.gap] = halves;
      }

      /*
       * A label is never dropped. The origin rect is only for a route that
       * does not exist; a real route always yields an adjacent fallback.
       */
      const rect: RcRect =
        best?.rect ?? {
          rankStart: 0,
          rankEnd: rankHalf * 2,
          crossStart: 0,
          crossEnd: crossHalf * 2,
        };
      if (bestScore > 0) {
        failures += 1;
        if (best !== null) {
          const gap: number = gapOfRank(best.anchorRank, rankHalf);
          if (gap >= 0) {
            const current: number = gapSizes[gap] ?? metrics.rankGap;
            const base: number = rankHalf * 2 + LABEL_CLEARANCE * 2;
            /*
             * A chip centred on a track lane already separates that lane
             * through its spacing floor; growing the rank gap by another 48
             * would move every node for a collision the lane spacing owns.
             * Hard collisions (nodes, chips, titles, arrowheads) still grow it.
             */
            if (lane !== null && !bestHard) {
              if (base > current) {
                gapDemands[gap] = Math.max(gapDemands[gap] ?? 0, base);
              }
            } else {
              const demand: number =
                base > current ? base : Math.min(LABEL_GAP_CAP, current + 48);
              gapDemands[gap] = Math.max(gapDemands[gap] ?? 0, demand);
            }
          }
        }
      }
      placed.push(rect);
      labelBoxes.set(pending.edgeIndex, {
        text: pending.text,
        lines: pending.lines,
        rect,
      });
    }

    const demands: GapDemand[] = [];
    gapDemands.forEach((size: number, gap: number): void => {
      if (size > 0) {
        demands.push({ gap, size });
      }
    });

    /*
     * Inter-lane spacing demands: every placed chip on a track lane needs its
     * rank half extent plus clearance from each neighbouring lane's chip (or
     * just the baseline gap when the neighbour is unlabelled).
     */
    const laneDemands: LaneSpacingDemand[] = [];
    const laneDemandIndex: Map<string, number> = new Map<string, number>();
    for (let gap: number = 0; gap < laneHalves.length; gap += 1) {
      const halves: number[] = laneHalves[gap] ?? [];
      const count: number = trackDemand[gap] ?? 0;
      for (let index: number = 0; index < halves.length; index += 1) {
        const half: number = halves[index] ?? 0;
        if (half <= 0) {
          continue;
        }
        for (const other of [index - 1, index + 1]) {
          if (other < 0 || other >= count) {
            continue;
          }
          const otherHalf: number = halves[other] ?? 0;
          const required: number = Math.max(
            trackGap,
            half + otherHalf + LABEL_CLEARANCE,
          );
          const low: number = Math.min(index, other);
          if (required <= (laneSpacingFloor[gap]?.[low] ?? 0) + 0.001) {
            continue;
          }
          const key: string = `${gap}:${low}`;
          const existing: number = laneDemandIndex.get(key) ?? -1;
          if (existing >= 0) {
            const prior: LaneSpacingDemand = laneDemands[existing];
            laneDemands[existing] = {
              gap,
              index: low,
              size: Math.max(prior.size, required),
            };
          } else {
            laneDemandIndex.set(key, laneDemands.length);
            laneDemands.push({ gap, index: low, size: required });
          }
        }
      }
    }
    return { failures, demands, laneDemands };
  };

  const labelResult: LabelPlacementResult = placeLabels();
  if (retryPass < 8) {
    const nextFloor: number[] = [...gapFloor];
    let grew: boolean = false;
    for (const demand of labelResult.demands) {
      const capped: number = Math.min(LABEL_GAP_CAP, demand.size);
      if (capped > (nextFloor[demand.gap] ?? 0)) {
        nextFloor[demand.gap] = capped;
        grew = true;
      }
    }
    const nextSpacing: number[][] = laneSpacingFloor.map(
      (list: readonly number[]): number[] => [...list],
    );
    let spacingGrew: boolean = false;
    for (const demand of labelResult.laneDemands) {
      const list: number[] = nextSpacing[demand.gap] ?? [];
      if (demand.size > (list[demand.index] ?? 0) + 0.001) {
        list[demand.index] = demand.size;
        nextSpacing[demand.gap] = list;
        spacingGrew = true;
      }
    }
    if (grew || spacingGrew) {
      return layoutPass(
        document,
        metrics,
        nextFloor,
        nextSpacing,
        retryPass + 1,
      );
    }
  }

  const mappedNodes: Map<string, FlowBounds> = new Map<string, FlowBounds>();
  for (const [id, rect] of nodeRects) {
    mappedNodes.set(id, mapRect(rect));
  }
  const mappedGroups: Map<string, FlowBounds> = new Map<string, FlowBounds>();
  for (const [id, rect] of groupBoxes) {
    mappedGroups.set(id, mapRect(rect));
  }
  const mappedEdgePoints: Map<number, readonly FlowPoint[]> = new Map<
    number,
    readonly FlowPoint[]
  >();
  for (const [edgeIndex, route] of edgeRoutes) {
    mappedEdgePoints.set(edgeIndex, route.points.map(mapPoint));
  }
  const mappedLabels: Map<number, FlowPositionedLabel> = new Map<
    number,
    FlowPositionedLabel
  >();
  for (const [edgeIndex, label] of labelBoxes) {
    const rect: FlowBounds = mapRect(label.rect);
    mappedLabels.set(edgeIndex, {
      text: label.text,
      lines: label.lines,
      x: rect.minX,
      y: rect.minY,
      width: rect.width,
      height: rect.height,
    });
  }

  // Normalize into a positive canvas with the outer margin.
  const allBounds: FlowBounds[] = Array.from<FlowBounds>(mappedNodes.values());
  for (const groupBounds of mappedGroups.values()) {
    allBounds.push(groupBounds);
  }
  for (const label of mappedLabels.values()) {
    allBounds.push({
      minX: label.x,
      minY: label.y,
      maxX: label.x + label.width,
      maxY: label.y + label.height,
      width: label.width,
      height: label.height,
    });
  }
  for (const points of mappedEdgePoints.values()) {
    for (const point of points) {
      allBounds.push({
        minX: point.x,
        minY: point.y,
        maxX: point.x,
        maxY: point.y,
        width: 0,
        height: 0,
      });
    }
  }
  const content: FlowBounds = toBounds(allBounds);
  const dx: number = metrics.margin - content.minX;
  const dy: number = metrics.margin - content.minY;
  const shiftedPoints: Map<number, readonly FlowPoint[]> = new Map<
    number,
    readonly FlowPoint[]
  >();
  for (const [edgeIndex, points] of mappedEdgePoints) {
    shiftedPoints.set(
      edgeIndex,
      points.map(
        (point: FlowPoint): FlowPoint => ({ x: point.x + dx, y: point.y + dy }),
      ),
    );
  }
  const shiftedLabels: Map<number, FlowPositionedLabel> = new Map<
    number,
    FlowPositionedLabel
  >();
  for (const [edgeIndex, label] of mappedLabels) {
    shiftedLabels.set(edgeIndex, {
      ...label,
      x: label.x + dx,
      y: label.y + dy,
    });
  }

  /*
   * Crossing bridges. A horizontal line hops over a vertical one (in the
   * rendered orientation) so a perpendicular crossing never reads as a merge;
   * when the horizontal line cannot fit a bridge, the vertical line hosts it.
   * Two crossings close together merge into one arc only while it stays within
   * twice the hop radius. Arcs on one line never overlap.
   */
  const hopRadius: number = metrics.edgeHopRadius ?? 6;
  const maxHopRadius: number = hopRadius * 2;
  const simplifiedEdgePoints: Map<number, readonly FlowPoint[]> = new Map<
    number,
    readonly FlowPoint[]
  >();
  for (const [edgeIndex, points] of shiftedPoints) {
    simplifiedEdgePoints.set(edgeIndex, simplifyPoints(points));
  }

  interface AxisSegment {
    readonly edgeIndex: number;
    readonly segment: number;
    readonly axis: "horizontal" | "vertical";
    readonly fixed: number;
    readonly min: number;
    readonly max: number;
    /** True when the segment travels toward the larger coordinate. */
    readonly positive: boolean;
    /** Corner trim at each end, so hop margins use the rendered straight run. */
    readonly startTrim: number;
    readonly endTrim: number;
  }
  const horizontalSegments: AxisSegment[] = [];
  const verticalSegments: AxisSegment[] = [];
  for (const [edgeIndex, points] of simplifiedEdgePoints) {
    for (let i: number = 1; i < points.length; i += 1) {
      const a: FlowPoint = points[i - 1];
      const b: FlowPoint = points[i];
      const startTrim: number =
        i > 1
          ? Math.min(
              metrics.edgeCornerRadius,
              Math.hypot(a.x - points[i - 2].x, a.y - points[i - 2].y) / 2,
              Math.hypot(b.x - a.x, b.y - a.y) / 2,
            )
          : 0;
      const endTrim: number =
        i < points.length - 1
          ? Math.min(
              metrics.edgeCornerRadius,
              Math.hypot(b.x - a.x, b.y - a.y) / 2,
              Math.hypot(points[i + 1].x - b.x, points[i + 1].y - b.y) / 2,
            )
          : 0;
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) >= 0.5) {
        horizontalSegments.push({
          edgeIndex,
          segment: i,
          axis: "horizontal",
          fixed: a.y,
          min: Math.min(a.x, b.x),
          max: Math.max(a.x, b.x),
          positive: b.x >= a.x,
          startTrim,
          endTrim,
        });
      } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) >= 0.5) {
        verticalSegments.push({
          edgeIndex,
          segment: i,
          axis: "vertical",
          fixed: a.x,
          min: Math.min(a.y, b.y),
          max: Math.max(a.y, b.y),
          positive: b.y >= a.y,
          startTrim,
          endTrim,
        });
      }
    }
  }

  interface HopCrossing {
    readonly x: number;
    readonly y: number;
    readonly hEdge: number;
    readonly vEdge: number;
    readonly hSegment: number;
    readonly vSegment: number;
    readonly hMargin: number;
    readonly vMargin: number;
    readonly hLimitMin: number;
    readonly hLimitMax: number;
    readonly vLimitMin: number;
    readonly vLimitMax: number;
  }
  const hopCrossings: HopCrossing[] = [];
  for (const h of horizontalSegments) {
    for (const v of verticalSegments) {
      if (h.edgeIndex === v.edgeIndex) {
        continue;
      }
      const x: number = v.fixed;
      const y: number = h.fixed;
      if (
        x <= h.min + 0.5 ||
        x >= h.max - 0.5 ||
        y <= v.min + 0.5 ||
        y >= v.max - 0.5
      ) {
        continue;
      }
      const hLimitMin: number =
        h.min + (h.positive ? h.startTrim : h.endTrim);
      const hLimitMax: number =
        h.max - (h.positive ? h.endTrim : h.startTrim);
      const vLimitMin: number =
        v.min + (v.positive ? v.startTrim : v.endTrim);
      const vLimitMax: number =
        v.max - (v.positive ? v.endTrim : v.startTrim);
      const hMargin: number = Math.min(x - hLimitMin, hLimitMax - x);
      const vMargin: number = Math.min(y - vLimitMin, vLimitMax - y);
      hopCrossings.push({
        x,
        y,
        hEdge: h.edgeIndex,
        vEdge: v.edgeIndex,
        hSegment: h.segment,
        vSegment: v.segment,
        hMargin,
        vMargin,
        hLimitMin,
        hLimitMax,
        vLimitMin,
        vLimitMax,
      });
    }
  }

  interface MutableHop {
    readonly edgeIndex: number;
    readonly segment: number;
    readonly axis: "horizontal" | "vertical";
    readonly fixed: number;
    readonly limitMin: number;
    readonly limitMax: number;
    center: number;
    radius: number;
    first: number;
    last: number;
  }
  const hopsBySegment: Map<string, MutableHop[]> = new Map<
    string,
    MutableHop[]
  >();

  /*
   * Place one crossing on a line: extend the previous arc while it stays within
   * the radius cap and the rendered run, otherwise start a new non-overlapping
   * arc. Returns false when neither is possible, so the caller can try the
   * other line.
   */
  const addHopAt = (crossing: HopCrossing, horizontal: boolean): boolean => {
    const edgeIndex: number = horizontal ? crossing.hEdge : crossing.vEdge;
    const segment: number = horizontal ? crossing.hSegment : crossing.vSegment;
    const position: number = horizontal ? crossing.x : crossing.y;
    const fixed: number = horizontal ? crossing.y : crossing.x;
    const limitMin: number = horizontal
      ? crossing.hLimitMin
      : crossing.vLimitMin;
    const limitMax: number = horizontal
      ? crossing.hLimitMax
      : crossing.vLimitMax;
    const key: string = `${edgeIndex}:${segment}:${horizontal ? "h" : "v"}`;
    const list: MutableHop[] = hopsBySegment.get(key) ?? [];
    const previous: MutableHop | undefined = list[list.length - 1];

    if (previous !== undefined && position - previous.last < hopRadius * 2 + 2) {
      const first: number = Math.min(previous.first, position);
      const last: number = Math.max(previous.last, position);
      const center: number = (first + last) / 2;
      const radius: number = Math.max(hopRadius, (last - first) / 2 + hopRadius);
      if (
        radius > maxHopRadius ||
        center - radius < limitMin ||
        center + radius > limitMax
      ) {
        return false;
      }
      previous.center = center;
      previous.radius = radius;
      previous.first = first;
      previous.last = last;
      return true;
    }

    /*
     * Adaptive radius: a crossing on a short straight run still gets a real
     * bridge, down to 2.5, instead of no hop at all.
     */
    const available: number = Math.min(position - limitMin, limitMax - position);
    const radius: number = Math.min(hopRadius, available - 0.4);
    if (radius < 2.5) {
      return false;
    }
    if (
      previous !== undefined &&
      position - radius <= previous.center + previous.radius + 1
    ) {
      return false;
    }
    list.push({
      edgeIndex,
      segment,
      axis: horizontal ? "horizontal" : "vertical",
      fixed,
      limitMin,
      limitMax,
      center: position,
      radius,
      first: position,
      last: position,
    });
    hopsBySegment.set(key, list);
    return true;
  };

  const horizontalOrder: readonly HopCrossing[] = [...hopCrossings].sort(
    (a: HopCrossing, b: HopCrossing): number =>
      a.hEdge - b.hEdge || a.hSegment - b.hSegment || a.x - b.x,
  );
  const pending: HopCrossing[] = [];
  for (const crossing of horizontalOrder) {
    if (!addHopAt(crossing, true)) {
      pending.push(crossing);
    }
  }
  const verticalOrder: readonly HopCrossing[] = [...pending].sort(
    (a: HopCrossing, b: HopCrossing): number =>
      a.vEdge - b.vEdge || a.vSegment - b.vSegment || a.y - b.y,
  );
  for (const crossing of verticalOrder) {
    addHopAt(crossing, false);
  }

  const hopsByEdge: Map<number, FlowHop[]> = new Map<number, FlowHop[]>();
  for (const list of hopsBySegment.values()) {
    for (const hop of list) {
      const edgeHops: FlowHop[] = hopsByEdge.get(hop.edgeIndex) ?? [];
      edgeHops.push({
        x: hop.axis === "horizontal" ? hop.center : hop.fixed,
        y: hop.axis === "horizontal" ? hop.fixed : hop.center,
        radius: hop.radius,
        axis: hop.axis,
        segment: hop.segment,
      });
      hopsByEdge.set(hop.edgeIndex, edgeHops);
    }
  }
  for (const list of hopsByEdge.values()) {
    list.sort(
      (a: FlowHop, b: FlowHop): number =>
        a.segment - b.segment ||
        (a.axis === "horizontal" ? a.x - b.x : a.y - b.y),
    );
  }

  const layoutNodes: readonly FlowPositionedNode[] = document.nodes.map(
    (node: FlowNode): FlowPositionedNode => {
      const bounds: FlowBounds = mappedNodes.get(node.id) ?? {
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
        width: 0,
        height: 0,
      };
      const element: LayerElement | undefined = elements.get(nodeKey(node.id));
      return {
        id: node.id,
        shape: node.shape,
        groupId: node.groupId,
        lines: nodeLines.get(node.id) ?? node.lines,
        x: bounds.minX + dx,
        y: bounds.minY + dy,
        width: bounds.width,
        height: bounds.height,
        rank: element?.rank ?? 0,
        order: element?.order ?? 0,
      };
    },
  );

  const layoutGroups: readonly FlowPositionedGroup[] = document.groups
    .map((group: FlowGroup): FlowPositionedGroup | null => {
      const bounds: FlowBounds | undefined = mappedGroups.get(group.id);
      if (bounds === undefined) {
        return null;
      }
      return {
        id: group.id,
        label: group.label,
        lines: group.lines,
        depth: groupDepth(group.id, groupById),
        x: bounds.minX + dx,
        y: bounds.minY + dy,
        width: bounds.width,
        height: bounds.height,
      };
    })
    .filter(
      (group: FlowPositionedGroup | null): group is FlowPositionedGroup =>
        group !== null,
    );

  const layoutEdges: readonly FlowPositionedEdge[] = document.edges.map(
    (edge: FlowEdge, edgeIndex: number): FlowPositionedEdge => {
      const route: EdgeRoute | undefined = edgeRoutes.get(edgeIndex);
      const points: readonly FlowPoint[] = shiftedPoints.get(edgeIndex) ?? [];
      const edgeDirection: EdgeDirection =
        route?.direction ?? directions.get(edgeIndex) ?? "forward";
      const hops: readonly FlowHop[] = hopsByEdge.get(edgeIndex) ?? [];
      return {
        id: edge.id,
        from: edge.from,
        to: edge.to,
        line: edge.line,
        arrow: edge.arrow,
        back: edgeDirection === "back",
        selfLoop: edgeDirection === "self",
        points,
        path: roundedPathWithHops(
          simplifiedEdgePoints.get(edgeIndex) ?? [],
          metrics.edgeCornerRadius,
          hops,
        ),
        hops,
        label: shiftedLabels.get(edgeIndex) ?? null,
      };
    },
  );

  const finalBounds: FlowBounds = {
    minX: content.minX + dx,
    minY: content.minY + dy,
    maxX: content.maxX + dx,
    maxY: content.maxY + dy,
    width: content.width,
    height: content.height,
  };

  return {
    direction,
    width: finalBounds.width + metrics.margin * 2,
    height: finalBounds.height + metrics.margin * 2,
    bounds: finalBounds,
    nodes: layoutNodes,
    edges: layoutEdges,
    groups: layoutGroups,
  };
}
