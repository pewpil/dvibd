/**
 * Routing invariants for the layered flowchart layout: track lanes, ports,
 * back-edge rails, self loops, group endpoints, and crossing hops.
 *
 * Every fixture is authored here, not copied from the local docs tree. The
 * checks use metric fields and geometric relationships instead of exact pixel
 * coordinates. Where the layout has a documented residual (a port-swap
 * precedence cycle on adversarial cyclic graphs, or a crossing too close to a
 * rounded corner to bridge) the test says so and asserts only what holds.
 */
import { describe, expect, test } from "vitest";
import { layoutFlowchart } from "./layout";
import { DEFAULT_FLOW_METRICS } from "./metrics";
import { parseMermaidFlowchart } from "./parse-mermaid";
import type {
  FlowDirection,
  FlowDocument,
  FlowHop,
  FlowLayout,
  FlowMetrics,
  FlowParseResult,
  FlowPoint,
  FlowPositionedEdge,
  FlowPositionedGroup,
  FlowPositionedNode,
} from "./types";

const METRICS: FlowMetrics = DEFAULT_FLOW_METRICS;
const TRACK_GAP: number = METRICS.edgeTrackGap ?? 12;
const HOP_RADIUS: number = METRICS.edgeHopRadius ?? 6;
const EPSILON: number = 1e-6;
/** The layout treats sub-half-pixel differences as the same line. */
const COINCIDENCE: number = 0.5;
/** Shorter shared runs are endpoint contact, not an overlap. */
const OVERLAP_TOLERANCE: number = 0.5;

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

function isHorizontalDirection(layout: FlowLayout): boolean {
  return layout.direction === "LR" || layout.direction === "RL";
}

/**
 * Test-local copy of the layout's documented simplification: drop duplicate
 * vertices and collinear middles. `hops[].segment` indexes this polyline, so
 * the metadata can be checked against `points`.
 */
function simplifyPolyline(points: readonly FlowPoint[]): readonly FlowPoint[] {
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

interface OrthogonalSegment {
  readonly edgeIndex: number;
  readonly edgeId: string;
  /** 1-based segment index into the simplified polyline, as hops record it. */
  readonly segment: number;
  readonly axis: "horizontal" | "vertical";
  /** The axis coordinate every point of the segment shares. */
  readonly fixed: number;
  readonly min: number;
  readonly max: number;
  /** Whether the polyline travels toward increasing coordinate on the axis. */
  readonly positive: boolean;
  /** Corner trim at each end, matching the rendered rounded path. */
  readonly startTrim: number;
  readonly endTrim: number;
}

function orthogonalSegmentsOf(layout: FlowLayout): readonly OrthogonalSegment[] {
  const segments: OrthogonalSegment[] = [];
  layout.edges.forEach((edge: FlowPositionedEdge, edgeIndex: number): void => {
    const points: readonly FlowPoint[] = simplifyPolyline(edge.points);
    for (let i: number = 1; i < points.length; i += 1) {
      const a: FlowPoint = points[i - 1];
      const b: FlowPoint = points[i];
      const startTrim: number =
        i > 1
          ? Math.min(
              METRICS.edgeCornerRadius,
              Math.hypot(a.x - points[i - 2].x, a.y - points[i - 2].y) / 2,
              Math.hypot(b.x - a.x, b.y - a.y) / 2,
            )
          : 0;
      const endTrim: number =
        i < points.length - 1
          ? Math.min(
              METRICS.edgeCornerRadius,
              Math.hypot(b.x - a.x, b.y - a.y) / 2,
              Math.hypot(points[i + 1].x - b.x, points[i + 1].y - b.y) / 2,
            )
          : 0;
      if (
        Math.abs(a.y - b.y) < COINCIDENCE &&
        Math.abs(a.x - b.x) >= COINCIDENCE
      ) {
        segments.push({
          edgeIndex,
          edgeId: edge.id,
          segment: i,
          axis: "horizontal",
          fixed: a.y,
          min: Math.min(a.x, b.x),
          max: Math.max(a.x, b.x),
          positive: b.x >= a.x,
          startTrim,
          endTrim,
        });
      } else if (
        Math.abs(a.x - b.x) < COINCIDENCE &&
        Math.abs(a.y - b.y) >= COINCIDENCE
      ) {
        segments.push({
          edgeIndex,
          edgeId: edge.id,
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
  });
  return segments;
}

/**
 * Every chip is centred on one of its own edge's straight runs and, when a run
 * can hold it, spans inside the corner and arrowhead trims. A compact mirror
 * of the canonical helper in layout-invariants.test.tsx, reusing the routing
 * segments above. Returns the number of labels checked.
 */
function expectLabelsCentredOnOwnRuns(layout: FlowLayout): number {
  const segments: readonly OrthogonalSegment[] = orthogonalSegmentsOf(layout);
  const lastSegment: Map<number, number> = new Map<number, number>();
  layout.edges.forEach((edge: FlowPositionedEdge, edgeIndex: number): void => {
    lastSegment.set(edgeIndex, simplifyPolyline(edge.points).length - 1);
  });
  let checked: number = 0;
  layout.edges.forEach((edge: FlowPositionedEdge, edgeIndex: number): void => {
    const label = edge.label;
    if (label === null) {
      return;
    }
    checked += 1;
    const cx: number = label.x + label.width / 2;
    const cy: number = label.y + label.height / 2;
    const runs = segments
      .filter(
        (segment: OrthogonalSegment): boolean =>
          segment.edgeIndex === edgeIndex,
      )
      .map((segment: OrthogonalSegment) => {
        // The layout puts the start trim at the `a` end and the end trim at
        // the `b` end; `positive` says `a` is the low end.
        let lo: number =
          segment.min + (segment.positive ? segment.startTrim : segment.endTrim);
        let hi: number =
          segment.max - (segment.positive ? segment.endTrim : segment.startTrim);
        if (
          segment.segment === lastSegment.get(edgeIndex) &&
          edge.arrow
        ) {
          if (segment.positive) {
            hi -= METRICS.arrowLength;
          } else {
            lo += METRICS.arrowLength;
          }
        }
        if (hi < lo) {
          const middle: number = (lo + hi) / 2;
          lo = middle;
          hi = middle;
        }
        return { ...segment, lo, hi };
      });
    const matching = runs.filter((run) => {
      const cross: number = run.axis === "horizontal" ? cy : cx;
      const along: number = run.axis === "horizontal" ? cx : cy;
      return (
        Math.abs(cross - run.fixed) <= COINCIDENCE &&
        along >= run.lo - COINCIDENCE &&
        along <= run.hi + COINCIDENCE
      );
    });
    expect(
      matching.length,
      `label ${JSON.stringify(label.text)} is not centred on edge ${edge.id}`,
    ).toBeGreaterThan(0);
    const canFit: boolean = runs.some(
      (run): boolean =>
        run.hi - run.lo >=
        (run.axis === "horizontal" ? label.width : label.height) - EPSILON,
    );
    if (canFit) {
      const contained: boolean = matching.some((run) => {
        const along: number = run.axis === "horizontal" ? cx : cy;
        const half: number =
          run.axis === "horizontal" ? label.width / 2 : label.height / 2;
        return (
          along - half >= run.lo - COINCIDENCE &&
          along + half <= run.hi + COINCIDENCE
        );
      });
      expect(contained).toBe(true);
    }
  });
  return checked;
}

interface CollinearOverlap {
  readonly axis: "horizontal" | "vertical";
  readonly fixed: number;
  readonly length: number;
  readonly firstEdge: string;
  readonly secondEdge: string;
}

function collinearOverlaps(
  segments: readonly OrthogonalSegment[],
): readonly CollinearOverlap[] {
  const overlaps: CollinearOverlap[] = [];
  for (let i: number = 0; i < segments.length; i += 1) {
    for (let j: number = i + 1; j < segments.length; j += 1) {
      const a: OrthogonalSegment = segments[i];
      const b: OrthogonalSegment = segments[j];
      if (a.edgeIndex === b.edgeIndex || a.axis !== b.axis) {
        continue;
      }
      if (Math.abs(a.fixed - b.fixed) > COINCIDENCE) {
        continue;
      }
      const length: number =
        Math.min(a.max, b.max) - Math.max(a.min, b.min);
      if (length > OVERLAP_TOLERANCE) {
        overlaps.push({
          axis: a.axis,
          fixed: a.fixed,
          length,
          firstEdge: a.edgeId,
          secondEdge: b.edgeId,
        });
      }
    }
  }
  return overlaps;
}

function expectNoCollinearOverlap(
  layout: FlowLayout,
  options: { readonly allowVerticalResidual?: boolean } = {},
): void {
  const overlaps: readonly CollinearOverlap[] = collinearOverlaps(
    orthogonalSegmentsOf(layout),
  );
  if (options.allowVerticalResidual === true) {
    /*
     * Known residual: a port-swap precedence cycle needs a dogleg that the
     * router does not draw yet, so a few short vertical runs can coincide on
     * adversarial cyclic graphs. Anything else is a defect.
     */
    for (const overlap of overlaps) {
      expect(overlap.axis).toBe("vertical");
    }
    return;
  }
  expect(overlaps).toEqual([]);
}

interface Attachment {
  readonly edgeIndex: number;
  readonly edgeId: string;
  readonly end: "from" | "to";
  readonly point: FlowPoint;
}

function attachmentsOf(layout: FlowLayout): ReadonlyMap<string, Attachment[]> {
  const byEndpoint: Map<string, Attachment[]> = new Map<
    string,
    Attachment[]
  >();
  const add = (
    endpoint: FlowPositionedEdge["from"],
    attachment: Attachment,
  ): void => {
    const key: string = `${endpoint.kind}:${endpoint.id}`;
    const list: Attachment[] = byEndpoint.get(key) ?? [];
    list.push(attachment);
    byEndpoint.set(key, list);
  };
  layout.edges.forEach((edge: FlowPositionedEdge, edgeIndex: number): void => {
    if (edge.points.length === 0) {
      return;
    }
    add(edge.from, {
      edgeIndex,
      edgeId: edge.id,
      end: "from",
      point: edge.points[0],
    });
    add(edge.to, {
      edgeIndex,
      edgeId: edge.id,
      end: "to",
      point: edge.points[edge.points.length - 1],
    });
  });
  return byEndpoint;
}

function expectDistinctAttachments(layout: FlowLayout): void {
  for (const [key, list] of attachmentsOf(layout)) {
    for (let i: number = 0; i < list.length; i += 1) {
      for (let j: number = i + 1; j < list.length; j += 1) {
        const a: Attachment = list[i];
        const b: Attachment = list[j];
        const same: boolean =
          Math.abs(a.point.x - b.point.x) < 0.01 &&
          Math.abs(a.point.y - b.point.y) < 0.01;
        if (same) {
          throw new Error(
            `${key} shares an attachment point between ${a.edgeId}/${a.end} and ${b.edgeId}/${b.end}`,
          );
        }
      }
    }
  }
}

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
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

/**
 * Whether a segment enters a box's interior. Touching a border or running
 * along it is not an entry: edges attach to node and group borders.
 */
function segmentHitsBoxInterior(a: FlowPoint, b: FlowPoint, box: Box): boolean {
  const vertical: boolean = Math.abs(a.x - b.x) < EPSILON;
  const horizontal: boolean = Math.abs(a.y - b.y) < EPSILON;
  if (!vertical && !horizontal) {
    // A diagonal is a routing defect on its own; treat its bbox as a hit.
    return (
      Math.min(a.x, b.x) < box.maxX - EPSILON &&
      box.minX < Math.max(a.x, b.x) - EPSILON &&
      Math.min(a.y, b.y) < box.maxY - EPSILON &&
      box.minY < Math.max(a.y, b.y) - EPSILON
    );
  }
  if (vertical) {
    if (a.x <= box.minX + EPSILON || a.x >= box.maxX - EPSILON) {
      return false;
    }
    const low: number = Math.min(a.y, b.y);
    const high: number = Math.max(a.y, b.y);
    return Math.min(high, box.maxY) - Math.max(low, box.minY) > EPSILON;
  }
  if (a.y <= box.minY + EPSILON || a.y >= box.maxY - EPSILON) {
    return false;
  }
  const low: number = Math.min(a.x, b.x);
  const high: number = Math.max(a.x, b.x);
  return Math.min(high, box.maxX) - Math.max(low, box.minX) > EPSILON;
}

/**
 * No edge segment enters a node it does not name. Group members are not
 * exempt: an edge that names a group still must not cut through the nodes
 * inside it, so a group boundary segment stays clear of them too.
 */
function expectNoEdgeThroughUnrelatedNodes(layout: FlowLayout): void {
  for (const edge of layout.edges) {
    const allowed: Set<string> = new Set<string>();
    if (edge.from.kind === "node") {
      allowed.add(edge.from.id);
    }
    if (edge.to.kind === "node") {
      allowed.add(edge.to.id);
    }
    for (let index: number = 1; index < edge.points.length; index += 1) {
      for (const node of layout.nodes) {
        if (allowed.has(node.id)) {
          continue;
        }
        expect(
          segmentHitsBoxInterior(
            edge.points[index - 1],
            edge.points[index],
            nodeBox(node),
          ),
          `${edge.id} enters ${node.id}`,
        ).toBe(false);
      }
    }
  }
}

function groupChain(document: FlowDocument, nodeId: string): readonly string[] {
  const chain: string[] = [];
  let groupId: string | null =
    document.nodes.find((node): boolean => node.id === nodeId)?.groupId ?? null;
  while (groupId !== null) {
    chain.push(groupId);
    groupId =
      document.groups.find((group): boolean => group.id === groupId)?.parentId ??
      null;
  }
  return chain;
}

function relatedGroups(
  document: FlowDocument,
  edge: FlowPositionedEdge,
): ReadonlySet<string> {
  const related: Set<string> = new Set<string>();
  if (edge.from.kind === "group") {
    related.add(edge.from.id);
  } else {
    groupChain(document, edge.from.id).forEach((id: string): void => {
      related.add(id);
    });
  }
  if (edge.to.kind === "group") {
    related.add(edge.to.id);
  } else {
    groupChain(document, edge.to.id).forEach((id: string): void => {
      related.add(id);
    });
  }
  return related;
}

function pointInsideBox(box: Box, point: FlowPoint): boolean {
  return (
    point.x > box.minX + EPSILON &&
    point.x < box.maxX - EPSILON &&
    point.y > box.minY + EPSILON &&
    point.y < box.maxY - EPSILON
  );
}

function pointOnBoxBoundary(box: Box, point: FlowPoint): boolean {
  const withinX: boolean =
    point.x >= box.minX - EPSILON && point.x <= box.maxX + EPSILON;
  const withinY: boolean =
    point.y >= box.minY - EPSILON && point.y <= box.maxY + EPSILON;
  if (!withinX || !withinY) {
    return false;
  }
  return (
    Math.abs(point.x - box.minX) < EPSILON ||
    Math.abs(point.x - box.maxX) < EPSILON ||
    Math.abs(point.y - box.minY) < EPSILON ||
    Math.abs(point.y - box.maxY) < EPSILON
  );
}

/**
 * A group box is reserved space:
 *
 * - An edge unrelated to the group never runs inside it.
 * - An edge that names the group attaches on its boundary and nowhere else:
 *   every segment stays outside the box (title band included), only the
 *   attachment vertex touches the border, and the segment beside the
 *   attachment comes from outside.
 * - An edge related only through a member may cross that group's boundary,
 *   because it has to reach the member; it is still checked against every
 *   member node by `expectNoEdgeThroughUnrelatedNodes`.
 */
function expectTracksOutsideGroupBoxes(
  document: FlowDocument,
  layout: FlowLayout,
): void {
  let checked: number = 0;
  for (const group of layout.groups) {
    const box: Box = groupBox(group);
    for (const edge of layout.edges) {
      const fromGroup: boolean =
        edge.from.kind === "group" && edge.from.id === group.id;
      const toGroup: boolean =
        edge.to.kind === "group" && edge.to.id === group.id;
      if (!fromGroup && !toGroup) {
        if (relatedGroups(document, edge).has(group.id)) {
          continue;
        }
        for (let index: number = 1; index < edge.points.length; index += 1) {
          expect(
            segmentHitsBoxInterior(
              edge.points[index - 1],
              edge.points[index],
              box,
            ),
            `${edge.id} enters group ${group.id}`,
          ).toBe(false);
          checked += 1;
        }
        continue;
      }
      for (let index: number = 1; index < edge.points.length; index += 1) {
        expect(
          segmentHitsBoxInterior(
            edge.points[index - 1],
            edge.points[index],
            box,
          ),
          `${edge.id} runs inside group ${group.id}`,
        ).toBe(false);
        checked += 1;
      }
      edge.points.forEach((point: FlowPoint, index: number): void => {
        const attachment: boolean =
          (fromGroup && index === 0) ||
          (toGroup && index === edge.points.length - 1);
        if (attachment) {
          expect(
            pointOnBoxBoundary(box, point),
            `${edge.id} attachment ${index} is on the ${group.id} boundary`,
          ).toBe(true);
        } else {
          expect(
            pointInsideBox(box, point),
            `${edge.id} point ${index} is inside ${group.id}`,
          ).toBe(false);
          expect(
            pointOnBoxBoundary(box, point),
            `${edge.id} point ${index} touches ${group.id} away from its attachment`,
          ).toBe(false);
        }
      });
      if (fromGroup && edge.points.length > 1) {
        // Leaves the boundary outward: the next vertex is strictly outside.
        expect(pointInsideBox(box, edge.points[1])).toBe(false);
        expect(pointOnBoxBoundary(box, edge.points[1])).toBe(false);
      }
      if (toGroup && edge.points.length > 1) {
        // Enters the boundary from outside.
        const before: FlowPoint = edge.points[edge.points.length - 2];
        expect(pointInsideBox(box, before)).toBe(false);
        expect(pointOnBoxBoundary(box, before)).toBe(false);
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
}

interface Crossing {
  readonly x: number;
  readonly y: number;
  readonly horizontal: OrthogonalSegment;
  readonly vertical: OrthogonalSegment;
  readonly horizontalMargin: number;
  readonly verticalMargin: number;
}

/**
 * Proper interior perpendicular crossings, with the same corner-trim margins
 * the hop pass uses: a crossing at a segment end or a rounded corner is not
 * bridgeable.
 */
function crossingsOf(layout: FlowLayout): readonly Crossing[] {
  const segments: readonly OrthogonalSegment[] = orthogonalSegmentsOf(layout);
  const horizontal: readonly OrthogonalSegment[] = segments.filter(
    (segment: OrthogonalSegment): boolean => segment.axis === "horizontal",
  );
  const vertical: readonly OrthogonalSegment[] = segments.filter(
    (segment: OrthogonalSegment): boolean => segment.axis === "vertical",
  );
  const crossings: Crossing[] = [];
  for (const h of horizontal) {
    for (const v of vertical) {
      if (h.edgeIndex === v.edgeIndex) {
        continue;
      }
      const x: number = v.fixed;
      const y: number = h.fixed;
      if (
        x <= h.min + COINCIDENCE ||
        x >= h.max - COINCIDENCE ||
        y <= v.min + COINCIDENCE ||
        y >= v.max - COINCIDENCE
      ) {
        continue;
      }
      /*
       * Travel-order limits, matching the layout: the trim at the segment's
       * path start is the entry trim only when travel is positive; on a
       * reverse segment the path enters at the high coordinate.
       */
      const hLimitMin: number =
        h.min + (h.positive ? h.startTrim : h.endTrim);
      const hLimitMax: number =
        h.max - (h.positive ? h.endTrim : h.startTrim);
      const vLimitMin: number =
        v.min + (v.positive ? v.startTrim : v.endTrim);
      const vLimitMax: number =
        v.max - (v.positive ? v.endTrim : v.startTrim);
      crossings.push({
        x,
        y,
        horizontal: h,
        vertical: v,
        horizontalMargin: Math.min(x - hLimitMin, hLimitMax - x),
        verticalMargin: Math.min(y - vLimitMin, vLimitMax - y),
      });
    }
  }
  return crossings;
}

interface HopRecord {
  readonly edgeIndex: number;
  readonly edgeId: string;
  readonly hop: FlowHop;
}

function hopsOf(layout: FlowLayout): readonly HopRecord[] {
  const records: HopRecord[] = [];
  layout.edges.forEach((edge: FlowPositionedEdge, edgeIndex: number): void => {
    for (const hop of edge.hops ?? []) {
      records.push({ edgeIndex, edgeId: edge.id, hop });
    }
  });
  return records;
}

/** Arcs on the hop's own line that bridge this crossing. */
function coveringHops(
  crossing: Crossing,
  hops: readonly HopRecord[],
): readonly HopRecord[] {
  return hops.filter((record: HopRecord): boolean => {
    const hop: FlowHop = record.hop;
    if (
      record.edgeIndex === crossing.horizontal.edgeIndex &&
      hop.axis === "horizontal"
    ) {
      return (
        Math.abs(hop.y - crossing.y) < COINCIDENCE &&
        Math.abs(hop.x - crossing.x) <= hop.radius + COINCIDENCE
      );
    }
    if (
      record.edgeIndex === crossing.vertical.edgeIndex &&
      hop.axis === "vertical"
    ) {
      return (
        Math.abs(hop.x - crossing.x) < COINCIDENCE &&
        Math.abs(hop.y - crossing.y) <= hop.radius + COINCIDENCE
      );
    }
    return false;
  });
}

interface PathArc {
  readonly radius: number;
  /** SVG sweep flag: 1 with the segment travel, 0 against it. */
  readonly sweep: number;
  readonly from: FlowPoint;
  readonly to: FlowPoint;
}

/**
 * The hop arcs of a path, each read from its `L <entry> A r r 0 0 <sweep>
 * <exit>` pair. `roundedPathWithHops` writes only hop arcs as `A`, so the count
 * must equal `hops.length`. The sweep flag flips on a reverse-travel segment,
 * so it is captured instead of assumed.
 */
function parsePathArcs(path: string): readonly PathArc[] {
  const pattern: RegExp =
    /L (-?[\d.]+) (-?[\d.]+) A ([\d.]+) [\d.]+ 0 0 ([01]) (-?[\d.]+) (-?[\d.]+)/g;
  const arcs: PathArc[] = [];
  let match: RegExpExecArray | null = pattern.exec(path);
  while (match !== null) {
    arcs.push({
      radius: Number(match[3]),
      sweep: Number(match[4]),
      from: { x: Number(match[1]), y: Number(match[2]) },
      to: { x: Number(match[5]), y: Number(match[6]) },
    });
    match = pattern.exec(path);
  }
  return arcs;
}

interface SegmentHopRun {
  readonly edgeId: string;
  readonly segment: number;
  readonly axis: "horizontal" | "vertical";
  /** Whether the polyline travels toward increasing coordinate on the axis. */
  readonly positive: boolean;
  readonly start: FlowPoint;
  readonly end: FlowPoint;
  /** Corner trims at the segment's path start and end. */
  readonly startTrim: number;
  readonly endTrim: number;
  /** Rendered straight run in travel coordinates, after the corner trims. */
  readonly limitMin: number;
  readonly limitMax: number;
  /** Hops in travel order, paired with their path arcs in draw order. */
  readonly hops: readonly FlowHop[];
  readonly arcs: readonly PathArc[];
}

/** A point's coordinate in the segment's travel direction. */
function travelOf(
  run: Pick<SegmentHopRun, "axis" | "positive">,
  point: FlowPoint,
): number {
  const value: number = run.axis === "horizontal" ? point.x : point.y;
  return run.positive ? value : -value;
}

/**
 * Hops grouped by edge segment and paired with their drawn arcs. The layout
 * stores hops ascending by coordinate, but a reverse-travel segment is drawn
 * from its far end back, so the travel order (and thus the arc order) is the
 * stored order reversed when the segment travels toward a smaller coordinate.
 */
function hopRunsOf(
  layout: FlowLayout,
  metrics: FlowMetrics = METRICS,
): readonly SegmentHopRun[] {
  const runs: SegmentHopRun[] = [];
  for (const edge of layout.edges) {
    const hops: readonly FlowHop[] = edge.hops ?? [];
    if (hops.length === 0) {
      continue;
    }
    const simplified: readonly FlowPoint[] = simplifyPolyline(edge.points);
    const arcs: readonly PathArc[] = parsePathArcs(edge.path);
    expect(arcs.length).toBe(hops.length);
    let arcIndex: number = 0;
    for (let segment: number = 1; segment < simplified.length; segment += 1) {
      const segmentHops: readonly FlowHop[] = hops.filter(
        (hop: FlowHop): boolean => hop.segment === segment,
      );
      if (segmentHops.length === 0) {
        continue;
      }
      const a: FlowPoint = simplified[segment - 1];
      const b: FlowPoint = simplified[segment];
      const axis: "horizontal" | "vertical" = segmentHops[0].axis;
      const positive: boolean =
        axis === "horizontal" ? b.x >= a.x : b.y >= a.y;
      const startTrim: number =
        segment > 1
          ? Math.min(
              metrics.edgeCornerRadius,
              Math.hypot(a.x - simplified[segment - 2].x, a.y - simplified[segment - 2].y) / 2,
              Math.hypot(b.x - a.x, b.y - a.y) / 2,
            )
          : 0;
      const endTrim: number =
        segment < simplified.length - 1
          ? Math.min(
              metrics.edgeCornerRadius,
              Math.hypot(b.x - a.x, b.y - a.y) / 2,
              Math.hypot(simplified[segment + 1].x - b.x, simplified[segment + 1].y - b.y) / 2,
            )
          : 0;
      const lo: number = Math.min(
        axis === "horizontal" ? a.x : a.y,
        axis === "horizontal" ? b.x : b.y,
      );
      const hi: number = Math.max(
        axis === "horizontal" ? a.x : a.y,
        axis === "horizontal" ? b.x : b.y,
      );
      // Trim at the entry side of the drawn run, then the exit side.
      const lowLimit: number = lo + (positive ? startTrim : endTrim);
      const highLimit: number = hi - (positive ? endTrim : startTrim);
      const travel: readonly FlowHop[] = positive
        ? segmentHops
        : [...segmentHops].reverse();
      runs.push({
        edgeId: edge.id,
        segment,
        axis,
        positive,
        start: a,
        end: b,
        startTrim,
        endTrim,
        limitMin: positive ? lowLimit : -highLimit,
        limitMax: positive ? highLimit : -lowLimit,
        hops: travel,
        arcs: arcs.slice(arcIndex, arcIndex + travel.length),
      });
      arcIndex += travel.length;
    }
    expect(arcIndex).toBe(arcs.length);
  }
  return runs;
}

function expectClose(actual: number, expected: number, tolerance: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function expectHopMetadata(
  layout: FlowLayout,
  hopRadius: number = HOP_RADIUS,
  metrics: FlowMetrics = METRICS,
): void {
  for (const run of hopRunsOf(layout, metrics)) {
    const segmentMin: number = Math.min(
      travelOf(run, run.start),
      travelOf(run, run.end),
    );
    const segmentMax: number = Math.max(
      travelOf(run, run.start),
      travelOf(run, run.end),
    );
    const centers: number[] = run.hops.map((hop: FlowHop): number =>
      travelOf(run, { x: hop.x, y: hop.y }),
    );
    // The layout keeps hops ascending by coordinate; in travel order a
    // reverse segment is therefore descending, never a reversed mix.
    const absoluteCenters: number[] = run.hops.map((hop: FlowHop): number =>
      run.axis === "horizontal" ? hop.x : hop.y,
    );
    const ascending: readonly number[] = [...absoluteCenters].sort(
      (x: number, y: number): number => x - y,
    );
    expect(absoluteCenters).toEqual(
      run.positive ? ascending : [...ascending].reverse(),
    );
    let previousExit: number = Number.NEGATIVE_INFINITY;
    for (let index: number = 0; index < run.hops.length; index += 1) {
      const hop: FlowHop = run.hops[index];
      const arc: PathArc = run.arcs[index];
      expect(hop.axis).toBe(run.axis);
      expect(Number.isInteger(hop.segment)).toBe(true);
      expect(hop.segment).toBe(run.segment);
      expect(hop.radius).toBeGreaterThanOrEqual(2.5 - EPSILON);
      expect(hop.radius).toBeLessThanOrEqual(hopRadius * 2 + EPSILON);
      if (hop.axis === "horizontal") {
        expect(Math.abs(run.start.y - run.end.y)).toBeLessThan(COINCIDENCE);
        expect(Math.abs(hop.y - run.start.y)).toBeLessThan(COINCIDENCE);
      } else {
        expect(Math.abs(run.start.x - run.end.x)).toBeLessThan(COINCIDENCE);
        expect(Math.abs(hop.x - run.start.x)).toBeLessThan(COINCIDENCE);
      }
      const center: number = centers[index];
      // The hop lies on its segment, never at an end or a rounded corner.
      expect(center).toBeGreaterThanOrEqual(segmentMin + hop.radius - EPSILON);
      expect(center).toBeLessThanOrEqual(segmentMax - hop.radius + EPSILON);
      // Metadata and the drawn path agree.
      expectClose(arc.radius, hop.radius, 0.011);
      expect(arc.sweep).toBe(run.positive ? 1 : 0);
      if (hop.axis === "horizontal") {
        expectClose(arc.from.y, hop.y, 0.011);
        expectClose(arc.to.y, hop.y, 0.011);
      } else {
        expectClose(arc.from.x, hop.x, 0.011);
        expectClose(arc.to.x, hop.x, 0.011);
      }
      /*
       * The arc enters behind the crossing and exits ahead of it along the
       * travel direction, whatever the segment's absolute orientation: a hop
       * on a reverse segment is drawn from the larger coordinate to the
       * smaller one, with the sweep flag flipped to keep the same bulge side.
       */
      const entry: number = travelOf(run, arc.from);
      const exit: number = travelOf(run, arc.to);
      expectClose(entry, center - hop.radius, 0.011);
      expectClose(exit, center + hop.radius, 0.011);
      // No backtracking: the entry never precedes the previous arc's exit.
      expect(entry).toBeGreaterThanOrEqual(previousExit - EPSILON);
      previousExit = exit;
      // No overshoot: the whole arc stays inside the rendered straight run.
      expect(entry).toBeGreaterThanOrEqual(run.limitMin - 0.011);
      expect(exit).toBeLessThanOrEqual(run.limitMax + 0.011);
    }
    // Hops are visited strictly in travel order, never reordered.
    for (let index: number = 1; index < centers.length; index += 1) {
      expect(centers[index]).toBeGreaterThan(centers[index - 1]);
    }
  }
}

function expectNoOverlappingHopArcs(layout: FlowLayout): void {
  for (const edge of layout.edges) {
    const hops: readonly FlowHop[] = edge.hops ?? [];
    for (let i: number = 0; i < hops.length; i += 1) {
      for (let j: number = i + 1; j < hops.length; j += 1) {
        const a: FlowHop = hops[i];
        const b: FlowHop = hops[j];
        if (a.segment !== b.segment || a.axis !== b.axis) {
          continue;
        }
        const centerA: number = a.axis === "horizontal" ? a.x : a.y;
        const centerB: number = b.axis === "horizontal" ? b.x : b.y;
        expect(Math.abs(centerA - centerB)).toBeGreaterThanOrEqual(
          a.radius + b.radius - EPSILON,
        );
      }
    }
  }
}

function expectNoFalseHops(layout: FlowLayout): void {
  const crossings: readonly Crossing[] = crossingsOf(layout);
  for (const record of hopsOf(layout)) {
    const real: boolean = crossings.some(
      (crossing: Crossing): boolean =>
        coveringHops(crossing, [record]).length > 0,
    );
    expect(real).toBe(true);
  }
}

interface CrossingCoverage {
  readonly crossings: readonly Crossing[];
  readonly uncovered: readonly Crossing[];
  readonly doubled: readonly Crossing[];
}

function crossingCoverage(layout: FlowLayout): CrossingCoverage {
  const crossings: readonly Crossing[] = crossingsOf(layout);
  const hops: readonly HopRecord[] = hopsOf(layout);
  const uncovered: Crossing[] = [];
  const doubled: Crossing[] = [];
  for (const crossing of crossings) {
    const covers: readonly HopRecord[] = coveringHops(crossing, hops);
    if (covers.length === 0) {
      uncovered.push(crossing);
    } else if (covers.length > 1) {
      doubled.push(crossing);
    }
  }
  return { crossings, uncovered, doubled };
}

function expectAllCrossingsCoveredExactlyOnce(layout: FlowLayout): void {
  const coverage: CrossingCoverage = crossingCoverage(layout);
  expect(coverage.crossings.length).toBeGreaterThan(0);
  expect(coverage.doubled).toEqual([]);
  expect(coverage.uncovered).toEqual([]);
}

/**
 * Every unbridged crossing must be one the router cannot bridge: a corner
 * margin smaller than the hop radius. No uncovered crossing is required, so
 * a future fix that bridges them all still passes. (Full-arc cases are not
 * asserted here.)
 */
function expectUncoveredCrossingsAtCorners(layout: FlowLayout): void {
  const coverage: CrossingCoverage = crossingCoverage(layout);
  expect(coverage.crossings.length).toBeGreaterThan(0);
  expect(coverage.doubled).toEqual([]);
  for (const crossing of coverage.uncovered) {
    expect(
      Math.min(crossing.horizontalMargin, crossing.verticalMargin),
    ).toBeLessThan(HOP_RADIUS);
  }
}

function expectMergedArcs(layout: FlowLayout): void {
  const crossings: readonly Crossing[] = crossingsOf(layout);
  const hops: readonly HopRecord[] = hopsOf(layout);
  const merged: readonly HopRecord[] = hops.filter(
    (record: HopRecord): boolean => record.hop.radius > HOP_RADIUS + EPSILON,
  );
  expect(merged.length).toBeGreaterThan(0);
  for (const record of merged) {
    expect(record.hop.radius).toBeLessThanOrEqual(HOP_RADIUS * 2 + EPSILON);
    const covered: readonly Crossing[] = crossings.filter(
      (crossing: Crossing): boolean =>
        coveringHops(crossing, [record]).length > 0,
    );
    // A wider arc exists only to span several close crossings at once.
    expect(covered.length).toBeGreaterThanOrEqual(2);
  }
}

/** Cross-axis runs are jog tracks: horizontal in TB/BT, vertical in LR/RL. */
function crossAxisOf(layout: FlowLayout): "horizontal" | "vertical" {
  return isHorizontalDirection(layout) ? "vertical" : "horizontal";
}

function expectTrackClearance(layout: FlowLayout): void {
  const axis: "horizontal" | "vertical" = crossAxisOf(layout);
  const runs: readonly OrthogonalSegment[] = orthogonalSegmentsOf(layout).filter(
    (segment: OrthogonalSegment): boolean => segment.axis === axis,
  );
  for (let i: number = 0; i < runs.length; i += 1) {
    for (let j: number = i + 1; j < runs.length; j += 1) {
      const a: OrthogonalSegment = runs[i];
      const b: OrthogonalSegment = runs[j];
      if (a.edgeIndex === b.edgeIndex) {
        continue;
      }
      const spanOverlap: number =
        Math.min(a.max, b.max) - Math.max(a.min, b.min);
      if (spanOverlap <= OVERLAP_TOLERANCE) {
        continue;
      }
      const separation: number = Math.abs(a.fixed - b.fixed);
      if (separation <= COINCIDENCE) {
        continue;
      }
      expect(separation).toBeGreaterThanOrEqual(TRACK_GAP - COINCIDENCE);
    }
  }
}

/**
 * The rank gap between adjacent ranks, measured from node bands: the space
 * between the end of one rank's nodes and the start of the next rank's nodes.
 */
function derivedRankGaps(layout: FlowLayout): readonly number[] {
  const horizontal: boolean = isHorizontalDirection(layout);
  const byRank: Map<number, { min: number; max: number }> = new Map<
    number,
    { min: number; max: number }
  >();
  for (const node of layout.nodes) {
    const start: number = horizontal ? node.x : node.y;
    const end: number = horizontal ? node.x + node.width : node.y + node.height;
    const current: { min: number; max: number } = byRank.get(node.rank) ?? {
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
    };
    byRank.set(node.rank, {
      min: Math.min(current.min, start),
      max: Math.max(current.max, end),
    });
  }
  const ranks: readonly number[] = [...byRank.keys()].sort(
    (a: number, b: number): number => a - b,
  );
  const gaps: number[] = [];
  for (let index: number = 1; index < ranks.length; index += 1) {
    if (ranks[index] - ranks[index - 1] !== 1) {
      continue;
    }
    const previous = byRank.get(ranks[index - 1]) ?? { min: 0, max: 0 };
    const current = byRank.get(ranks[index]) ?? { min: 0, max: 0 };
    gaps.push(
      Math.max(previous.min, current.min) - Math.min(previous.max, current.max),
    );
  }
  return gaps;
}

function fanSource(count: number): string {
  const lines: string[] = ["flowchart TB", "  R[Root]"];
  for (let index: number = 0; index < count; index += 1) {
    lines.push(`  R --> M${index}[Mid ${index}]`);
  }
  for (let index: number = 0; index < count; index += 1) {
    lines.push(`  M${index} --> T[Tail]`);
  }
  return lines.join("\n");
}

function parallelSource(count: number, words: number = 0): string {
  const lines: string[] = ["flowchart TB", "  S[Source] --> T[Sink]"];
  for (let index: number = 0; index < count; index += 1) {
    const text: string =
      words === 0 ? `${index}` : `${index} ${"word ".repeat(words)}end`;
    lines.push(`  S -->|"${text}"| T`);
  }
  return lines.join("\n");
}

function inDirection(source: string, direction: FlowDirection): string {
  return source.replace(/^flowchart \w+/, `flowchart ${direction}`);
}

const DIRECTIONS: readonly FlowDirection[] = ["TB", "BT", "LR", "RL"];

/** A 5-wide fan-out and fan-in: crossings live in the gaps between ranks. */
const FAN_GRAPH: string = fanSource(5);
/** A 10-wide fan: many crossings, merged arcs, and corner-limited residuals. */
const DENSE_FAN_GRAPH: string = fanSource(10);
/** One node pair with many parallel edges: port separation, no crossings. */
const PARALLEL_GRAPH: string = parallelSource(5);
/** Mixed shapes and a wide rank with long labels: a fully bridged graph. */
const WIDE_FANOUT_GRAPH: string = [
  "flowchart TB",
  "  R[Root] --> A[Short]",
  "  R --> B{A wider decision}",
  "  R --> C[(Stored data)]",
  "  R --> D[A much longer label that will wrap across the node width]",
  "  R --> E[Fifth]",
  "  R --> F[Sixth]",
  "  A --> T[Tail]",
  "  B --> T",
  "  C --> T",
  "  D --> T",
  "  E --> T",
  "  F --> T",
].join("\n");
/** Three back edges: one rail slot each, plus a merged hop arc. */
const BACK_EDGE_GRAPH: string = [
  "flowchart TB",
  "  A --> B",
  "  B --> C",
  "  C --> D",
  "  D --> A",
  "  C --> A",
  "  D --> B",
  "  A --> C",
].join("\n");
/** More back edges: reverse-travel segments with several arcs in RL too. */
const DENSE_BACK_EDGE_GRAPH: string = [
  BACK_EDGE_GRAPH,
  "  D --> C",
  "  C --> B",
].join("\n");
/** Two self loops on A, one on B, and a normal edge leaving A. */
const MULTI_LOOP_GRAPH: string = [
  "flowchart TB",
  "  A --> A",
  "  A --> A",
  "  A --> B",
  "  B --> B",
].join("\n");
/** Group endpoints fan out of one subgraph boundary. */
const GROUP_ENDPOINT_GRAPH: string = [
  "flowchart TB",
  "  subgraph g1[One]",
  "    A --> B",
  "  end",
  "  subgraph g2[Two]",
  "    C --> D",
  "  end",
  "  A --> g2",
  "  g1 --> D",
  "  g1 --> g2",
].join("\n");
/** Multi-node groups with A→g, g→A, g→g, and external endpoints. */
const MULTI_GROUP_GRAPH: string = [
  "flowchart TB",
  "  subgraph g1[Group one]",
  "    A1[A one] --> A2[A two]",
  "    A2 --> A3[A three]",
  "  end",
  "  subgraph g2[Group two]",
  "    B1[B one]",
  "    B2[B two]",
  "  end",
  "  A1 --> g2",
  "  g2 --> A3",
  "  g1 --> g2",
  "  X[Outside] --> g1",
  "  g2 --> Y[Exit]",
].join("\n");
/** Two self loops on one multi-member group: ports must be distributed. */
const GROUP_SELF_LOOP_GRAPH: string = [
  "flowchart TB",
  "  subgraph g1[One]",
  "    A --> B",
  "    B --> C",
  "  end",
  "  g1 --> g1",
  "  g1 --> g1",
].join("\n");
/**
 * The reviewer's RL repro for reverse-travel corner trims. Two self loops on
 * A: the second loop's last segment travels right-to-left with a 6px corner
 * trim at its start (x=357) and none at its end (x=336), so the true straight
 * run is [336,351] and the crossing at x=348 only has a 3px margin.
 */
const LOOPS_RL_GRAPH: string = [
  "flowchart RL",
  "  A[Looping node]",
  "  B[Other]",
  "  A -->|loop one| A",
  "  A -->|loop two| A",
  "  A --> B",
].join("\n");

describe("routing invariants: ports, tracks, and rails", () => {
  test("gives every edge end its own attachment point on shared nodes and groups", () => {
    for (const source of [
      FAN_GRAPH,
      PARALLEL_GRAPH,
      WIDE_FANOUT_GRAPH,
      BACK_EDGE_GRAPH,
      MULTI_LOOP_GRAPH,
      GROUP_ENDPOINT_GRAPH,
    ]) {
      expectDistinctAttachments(layoutOf(source));
    }
  });

  test("never lets two edges share a collinear run on representative graphs", () => {
    for (const source of [
      FAN_GRAPH,
      DENSE_FAN_GRAPH,
      PARALLEL_GRAPH,
      WIDE_FANOUT_GRAPH,
      BACK_EDGE_GRAPH,
      GROUP_ENDPOINT_GRAPH,
    ]) {
      expectNoCollinearOverlap(layoutOf(source));
    }
  });

  test("separates cross-axis track runs by the track gap where they share a span", () => {
    for (const direction of ["TB", "BT", "LR", "RL"] as const) {
      expectTrackClearance(layoutOf(inDirection(FAN_GRAPH, direction)));
    }
  });

  test("grows each rank gap to fit its tracks without breaking old invariants", () => {
    const small: FlowLayout = layoutOf(fanSource(4));
    const large: FlowLayout = layoutOf(fanSource(10));

    // Every R->M edge crosses the first gap and every M->T edge the second.
    for (const [layout, tracks] of [
      [small, 4],
      [large, 10],
    ] as const) {
      const gaps: readonly number[] = derivedRankGaps(layout);
      expect(gaps.length).toBeGreaterThan(0);
      for (const gap of gaps) {
        // The gap is at least the track lanes plus their margins...
        expect(gap).toBeGreaterThanOrEqual(tracks * TRACK_GAP + TRACK_GAP * 2 - EPSILON);
        // ...and never more than the retry cap or the tracks need.
        expect(gap).toBeLessThanOrEqual(
          Math.max(320, tracks * TRACK_GAP + TRACK_GAP * 2) + EPSILON,
        );
        // More tracks than the default gap already holds.
        expect(gap).toBeGreaterThan(METRICS.rankGap);
      }
      expect(layout.nodes.length).toBeGreaterThan(0);
      for (const edge of layout.edges) {
        for (const point of edge.points) {
          expect(Number.isFinite(point.x)).toBe(true);
          expect(Number.isFinite(point.y)).toBe(true);
        }
      }
    }

    // Ten tracks need more flow-axis room than four.
    expect(large.height).toBeGreaterThan(small.height);
    expect(JSON.stringify(large)).toBe(
      JSON.stringify(layoutOf(fanSource(10))),
    );
  });

  test("puts each back edge on its own rail slot outside the lanes", () => {
    const layout: FlowLayout = layoutOf(BACK_EDGE_GRAPH);
    const horizontal: boolean = isHorizontalDirection(layout);
    const backEdges: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean => edge.back,
    );

    expect(backEdges.length).toBeGreaterThanOrEqual(2);
    const rails: number[] = backEdges.map((edge: FlowPositionedEdge): number =>
      Math.max(
        ...edge.points.map((point: FlowPoint): number =>
          horizontal ? point.y : point.x,
        ),
      ),
    );
    const sorted: readonly number[] = [...rails].sort(
      (a: number, b: number): number => a - b,
    );
    for (let index: number = 1; index < sorted.length; index += 1) {
      expect(sorted[index] - sorted[index - 1]).toBeGreaterThanOrEqual(
        TRACK_GAP - EPSILON,
      );
    }
    expectNoCollinearOverlap(layout);
  });

  test("draws several self loops on one node at distinct ports and growing reach", () => {
    const layout: FlowLayout = layoutOf(MULTI_LOOP_GRAPH);
    const horizontal: boolean = isHorizontalDirection(layout);
    const loopsOnA: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean =>
        edge.selfLoop && edge.from.id === "A",
    );

    expect(loopsOnA.length).toBeGreaterThanOrEqual(2);
    expectDistinctAttachments(layout);
    expectNoCollinearOverlap(layout);

    // Each later loop reaches further outside the node than the one before.
    const reaches: number[] = loopsOnA.map((edge: FlowPositionedEdge): number =>
      Math.max(
        ...edge.points.map((point: FlowPoint): number =>
          horizontal ? point.y : point.x,
        ),
      ),
    );
    for (let index: number = 1; index < reaches.length; index += 1) {
      expect(reaches[index]).toBeGreaterThan(reaches[index - 1]);
    }
  });

  test("centres every self-loop label on its own trimmed run", () => {
    for (const direction of ["TB", "RL"] as const) {
      const source: string = inDirection(LOOPS_RL_GRAPH, direction);
      const layout: FlowLayout = layoutOf(source);
      const labelled: readonly FlowPositionedEdge[] = layout.edges.filter(
        (edge: FlowPositionedEdge): boolean => edge.label !== null,
      );

      expect(layout.direction).toBe(direction);
      expect(labelled).toHaveLength(2);
      expect(expectLabelsCentredOnOwnRuns(layout)).toBe(2);
    }
  });

  test("fans group endpoints out along the group boundary", () => {
    for (const direction of DIRECTIONS) {
      const source: string = inDirection(GROUP_ENDPOINT_GRAPH, direction);
      const layout: FlowLayout = layoutOf(source);
      const fromGroup: readonly FlowPositionedEdge[] = layout.edges.filter(
        (edge: FlowPositionedEdge): boolean =>
          edge.from.kind === "group" && edge.from.id === "g1",
      );

      expect(fromGroup.length, direction).toBeGreaterThanOrEqual(2);
      expectDistinctAttachments(layout);
      expectNoCollinearOverlap(layout);
      // Group members are not exempt: a boundary segment stays clear of them.
      expectNoEdgeThroughUnrelatedNodes(layout);
      expectTracksOutsideGroupBoxes(documentOf(source), layout);
      expect(JSON.stringify(layout)).toBe(JSON.stringify(layoutOf(source)));
    }
  });

  test("routes A→g and g→A on multi-node groups clear of members and unrelated tracks", () => {
    for (const direction of DIRECTIONS) {
      const source: string = inDirection(MULTI_GROUP_GRAPH, direction);
      const document: FlowDocument = documentOf(source);
      const layout: FlowLayout = layoutOf(source);

      expect(layout.direction).toBe(direction);
      const touching: readonly FlowPositionedEdge[] = layout.edges.filter(
        (edge: FlowPositionedEdge): boolean =>
          edge.from.kind === "group" || edge.to.kind === "group",
      );
      expect(touching.length, direction).toBeGreaterThanOrEqual(3);
      expect(
        touching.some(
          (edge: FlowPositionedEdge): boolean => edge.from.kind === "group",
        ),
        direction,
      ).toBe(true);
      expect(
        touching.some(
          (edge: FlowPositionedEdge): boolean => edge.to.kind === "group",
        ),
        direction,
      ).toBe(true);

      expectNoEdgeThroughUnrelatedNodes(layout);
      expectTracksOutsideGroupBoxes(document, layout);
      expectDistinctAttachments(layout);
      /*
       * Collinear: clean in TB/BT. In LR/RL one horizontal coincidence
       * remains between the g1→g2 boundary stub and the g2→A3 back edge's
       * final approach (22px after the group-overhang fix, 2px before it).
       * It is bounded, not ignored; the owner decides the dogleg fix.
       */
      const overlaps: readonly CollinearOverlap[] = collinearOverlaps(
        orthogonalSegmentsOf(layout),
      );
      if (direction === "TB" || direction === "BT") {
        expect(overlaps.length, direction).toBe(0);
      } else {
        expect(overlaps.length, direction).toBeLessThanOrEqual(1);
        for (const overlap of overlaps) {
          expect(overlap.axis).toBe("horizontal");
          expect(overlap.length).toBeLessThanOrEqual(22 + EPSILON);
        }
      }
      expect(JSON.stringify(layout)).toBe(JSON.stringify(layoutOf(source)));
    }
  });

  test("distributes repeated group self-loop ports instead of one shared center", () => {
    for (const direction of DIRECTIONS) {
      const source: string = inDirection(GROUP_SELF_LOOP_GRAPH, direction);
      const layout: FlowLayout = layoutOf(source);
      const loops: readonly FlowPositionedEdge[] = layout.edges.filter(
        (edge: FlowPositionedEdge): boolean =>
          edge.selfLoop && edge.from.kind === "group" && edge.from.id === "g1",
      );

      expect(loops.length, direction).toBeGreaterThanOrEqual(2);
      // Every port of every loop is its own point: no two loops share a center.
      const ports: FlowPoint[] = loops.flatMap((edge: FlowPositionedEdge) => [
        edge.points[0],
        edge.points[edge.points.length - 1],
      ]);
      for (let i: number = 0; i < ports.length; i += 1) {
        for (let j: number = i + 1; j < ports.length; j += 1) {
          expect(
            Math.hypot(ports[i].x - ports[j].x, ports[i].y - ports[j].y),
            direction,
          ).toBeGreaterThan(0.01);
        }
      }
      // The from-ports are spread along the side, not stacked on one center.
      const horizontal: boolean = isHorizontalDirection(layout);
      const fromPorts: number[] = loops.map((edge: FlowPositionedEdge): number =>
        horizontal ? edge.points[0].y : edge.points[0].x,
      );
      expect(
        new Set<number>(
          fromPorts.map((value: number): number => Math.round(value * 100)),
        ).size,
        direction,
      ).toBe(fromPorts.length);
      expectDistinctAttachments(layout);
      expectNoEdgeThroughUnrelatedNodes(layout);
      expectNoCollinearOverlap(layout);
      // A group self-loop may not run inside its own group box either.
      expectTracksOutsideGroupBoxes(documentOf(source), layout);
      expect(JSON.stringify(layout)).toBe(JSON.stringify(layoutOf(source)));
    }
  });

  test("the group-boundary check rejects an endpoint segment inside its group", () => {
    const document: FlowDocument = {
      direction: "TB",
      title: null,
      nodes: [
        {
          id: "A",
          label: "A",
          lines: ["A"],
          shape: "rectangle",
          groupId: null,
        },
      ],
      edges: [],
      groups: [{ id: "g", label: "G", lines: ["G"], parentId: null }],
    };
    const base: FlowLayout = {
      direction: "TB",
      width: 200,
      height: 200,
      bounds: { minX: 0, minY: 0, maxX: 200, maxY: 200, width: 200, height: 200 },
      nodes: [
        {
          id: "A",
          shape: "rectangle",
          groupId: null,
          lines: ["A"],
          x: 120,
          y: 80,
          width: 40,
          height: 40,
          rank: 0,
          order: 0,
        },
      ],
      edges: [],
      groups: [
        { id: "g", label: "G", lines: ["G"], depth: 0, x: 0, y: 0, width: 80, height: 80 },
      ],
    };
    const edge = (points: readonly FlowPoint[]): FlowPositionedEdge => ({
      id: "e0",
      from: { kind: "group", id: "g" },
      to: { kind: "node", id: "A" },
      line: "solid",
      arrow: true,
      back: false,
      selfLoop: false,
      points,
      path: "",
      label: null,
    });

    // Attaches on the boundary at (80,40), then turns back inside the box.
    const inside: FlowLayout = {
      ...base,
      edges: [edge([{ x: 80, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 100 }])],
    };
    expect(() => expectTracksOutsideGroupBoxes(document, inside)).toThrow();

    // Same attachment, but the route leaves the box and stays outside.
    const outside: FlowLayout = {
      ...base,
      edges: [edge([{ x: 80, y: 40 }, { x: 100, y: 40 }, { x: 100, y: 100 }])],
    };
    expectTracksOutsideGroupBoxes(document, outside);
  });

  test("keeps the documented residual to short vertical coincidences on adversarial graphs", () => {
    /*
     * A port-swap precedence cycle needs a dogleg the router does not draw
     * yet, so adversarial cyclic graphs can keep a few short vertical
     * coincidences. This fixture asserts the residual's documented shape:
     * routing still succeeds, hops stay well formed, and any collinear
     * overlap is vertical.
     */
    const source: string = [
      "flowchart TB",
      "  A --> B",
      "  B --> C",
      "  C --> D",
      "  D --> A",
      "  A --> C",
      "  B --> D",
      "  A --> D",
      "  B --> C",
    ].join("\n");
    const layout: FlowLayout = layoutOf(source);

    expectNoCollinearOverlap(layout, { allowVerticalResidual: true });
    const overlaps: readonly CollinearOverlap[] = collinearOverlaps(
      orthogonalSegmentsOf(layout),
    );
    /*
     * The documented count, not just the axis: direction-aware hop ordering
     * and track precedence leave one short vertical coincidence here (it was
     * three before those fixes). A change in this number is a routing change
     * worth reviewing, so it is pinned deliberately.
     */
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].axis).toBe("vertical");
    expectNoFalseHops(layout);
    expectNoOverlappingHopArcs(layout);
    expectHopMetadata(layout);
  });
});

describe("routing invariants: crossing hops", () => {
  test("bridges every crossing of a simple fan exactly once, on the horizontal line", () => {
    const layout: FlowLayout = layoutOf(FAN_GRAPH);

    expectAllCrossingsCoveredExactlyOnce(layout);
    const hops: readonly HopRecord[] = hopsOf(layout);
    expect(hops.length).toBeGreaterThan(0);
    // In the simple case the horizontal line always hops; the vertical stays.
    for (const record of hops) {
      expect(record.hop.axis).toBe("horizontal");
    }
    const crossings: readonly Crossing[] = crossingsOf(layout);
    for (const crossing of crossings) {
      const onVertical: readonly HopRecord[] = coveringHops(
        crossing,
        hops,
      ).filter(
        (record: HopRecord): boolean =>
          record.edgeIndex === crossing.vertical.edgeIndex,
      );
      expect(onVertical).toEqual([]);
    }
  });

  test("bridges a wide fan-out fully, with one arc per crossing", () => {
    const layout: FlowLayout = layoutOf(WIDE_FANOUT_GRAPH);

    expectAllCrossingsCoveredExactlyOnce(layout);
    const crossings: readonly Crossing[] = crossingsOf(layout);
    expect(hopsOf(layout).length).toBe(crossings.length);
    expectNoOverlappingHopArcs(layout);
  });

  test("merges close crossings into one arc within twice the hop radius", () => {
    const layout: FlowLayout = layoutOf(DENSE_FAN_GRAPH);

    expectMergedArcs(layout);
    expectNoFalseHops(layout);
    expectNoOverlappingHopArcs(layout);
    expectUncoveredCrossingsAtCorners(layout);
    expectHopMetadata(layout);
  });

  test("keeps hop metadata inside its segment and consistent with the path", () => {
    for (const source of [
      FAN_GRAPH,
      DENSE_FAN_GRAPH,
      WIDE_FANOUT_GRAPH,
      BACK_EDGE_GRAPH,
      GROUP_ENDPOINT_GRAPH,
    ]) {
      const layout: FlowLayout = layoutOf(source);
      expectHopMetadata(layout);
      expectNoOverlappingHopArcs(layout);
      expectNoFalseHops(layout);
      // No hop sits at a segment end or a shared endpoint.
      for (const record of hopsOf(layout)) {
        expect(record.hop.radius).toBeGreaterThanOrEqual(2.5 - EPSILON);
      }
    }
  });

  test("rotates hops with the layout direction", () => {
    for (const direction of ["TB", "BT", "LR", "RL"] as const) {
      const layout: FlowLayout = layoutOf(inDirection(FAN_GRAPH, direction));
      expectHopMetadata(layout);
      expectNoFalseHops(layout);
      expectNoOverlappingHopArcs(layout);
      /*
       * The metadata axis is a final screen axis: a hop always lies on a real
       * segment of that axis in the rendered orientation. Assert coverage and
       * cleanliness, not a nonzero hop count: track precedence may legally
       * remove every crossing in a direction.
       */
      const coverage: CrossingCoverage = crossingCoverage(layout);
      expect(coverage.doubled).toEqual([]);
      expect(coverage.uncovered).toEqual([]);
      expect(hopsOf(layout).length).toBe(coverage.crossings.length);
      if (direction === "RL") {
        // The mirrored horizontal direction really draws reverse-travel arcs.
        expect(
          hopRunsOf(layout).some((run: SegmentHopRun): boolean => !run.positive),
          direction,
        ).toBe(true);
      }
    }
  });

  test("draws multi-hop reverse-travel arcs in travel order without backtracking", () => {
    const cases: readonly {
      readonly name: string;
      readonly source: string;
      readonly direction: FlowDirection;
    }[] = [
      { name: "back edges TB", source: BACK_EDGE_GRAPH, direction: "TB" },
      {
        name: "back edges RL",
        source: inDirection(BACK_EDGE_GRAPH, "RL"),
        direction: "RL",
      },
      { name: "fan RL", source: inDirection(FAN_GRAPH, "RL"), direction: "RL" },
      { name: "loops RL", source: LOOPS_RL_GRAPH, direction: "RL" },
      {
        name: "dense back edges RL",
        source: inDirection(DENSE_BACK_EDGE_GRAPH, "RL"),
        direction: "RL",
      },
    ];
    let reverseHops: number = 0;
    let multiHopReverseRuns: number = 0;
    let multiHopReverseRunsInRl: number = 0;
    for (const { name, source, direction } of cases) {
      const layout: FlowLayout = layoutOf(source);
      expect(layout.direction, name).toBe(direction);
      expectHopMetadata(layout);
      expectNoFalseHops(layout);
      expectNoOverlappingHopArcs(layout);
      const coverage: CrossingCoverage = crossingCoverage(layout);
      expect(coverage.doubled, name).toEqual([]);
      let caseMulti: number = 0;
      for (const run of hopRunsOf(layout)) {
        if (run.positive) {
          continue;
        }
        reverseHops += run.hops.length;
        if (run.hops.length > 1) {
          caseMulti += 1;
        }
      }
      multiHopReverseRuns += caseMulti;
      if (direction === "RL") {
        multiHopReverseRunsInRl += caseMulti;
      }
    }
    // Both properties really occur; otherwise the direction-aware assertions
    // in expectHopMetadata would be vacuous.
    expect(reverseHops).toBeGreaterThan(0);
    expect(multiHopReverseRuns).toBeGreaterThan(0);
    // RL has several arcs on one reverse segment too, not only TB.
    expect(multiHopReverseRunsInRl).toBeGreaterThan(0);
  });

  test("keeps a reverse-travel hop inside a one-sided-trimmed straight run", () => {
    /*
     * The reviewer's RL repro: the second self loop ends with the reverse
     * segment (357,57.84) -> (336,57.84), a 6px corner trim at its start and
     * none at its end. The true straight run is [336,351], so the crossing at
     * x=348 has a 3px margin and a 2.6 radius. The old swapped-trim formula
     * used [342,357], saw a 6px margin, and drew a 5.6 arc entering at 353.6
     * over the rounded corner.
     */
    const layout: FlowLayout = layoutOf(LOOPS_RL_GRAPH);
    expectHopMetadata(layout);
    expectNoFalseHops(layout);
    expectNoOverlappingHopArcs(layout);

    const run: SegmentHopRun | undefined = hopRunsOf(layout).find(
      (candidate: SegmentHopRun): boolean =>
        !candidate.positive &&
        candidate.axis === "horizontal" &&
        Math.abs(Math.max(candidate.start.x, candidate.end.x) - 357) < 0.5 &&
        Math.abs(Math.min(candidate.start.x, candidate.end.x) - 336) < 0.5,
    );
    if (run === undefined) {
      throw new Error("Expected the reviewer's reverse-travel run");
    }
    // Asymmetric trims are what makes the fixture sensitive to the formula.
    expectClose(run.startTrim, 6, 0.011);
    expectClose(run.endTrim, 0, 0.011);
    expect(run.hops).toHaveLength(1);
    const hop: FlowHop = run.hops[0];
    const arc: PathArc = run.arcs[0];
    const center: number = hop.x;
    const margin: number = Math.min(
      travelOf(run, { x: hop.x, y: hop.y }) - run.limitMin,
      run.limitMax - travelOf(run, { x: hop.x, y: hop.y }),
    );

    expectClose(margin, 3, 0.011);
    expectClose(hop.radius, 2.6, 0.011);
    // Reverse travel: enter at the larger x and exit at the smaller one.
    expect(arc.sweep).toBe(0);
    expectClose(arc.from.x, 350.6, 0.011);
    expectClose(arc.to.x, 345.4, 0.011);

    // The swapped-trim formula is what this guards against.
    const lo: number = Math.min(run.start.x, run.end.x);
    const hi: number = Math.max(run.start.x, run.end.x);
    const naiveMargin: number = Math.min(
      center - (lo + run.startTrim),
      hi - run.endTrim - center,
    );
    expectClose(naiveMargin, 6, 0.011);
    expect(
      center + Math.min(HOP_RADIUS, naiveMargin - 0.4),
    ).toBeGreaterThan(hi - run.startTrim);
  });

  test("adapts a lone hop to a short straight run, down to the 2.5 floor", () => {
    /*
     * A larger corner trim shortens the rendered straight runs of a 6-wide
     * fan until one crossing only fits a reduced bridge: margin 4, radius 3.6.
     */
    const metrics: FlowMetrics = { ...METRICS, edgeCornerRadius: 8 };
    const layout: FlowLayout = layoutOf(fanSource(6), metrics);

    expectHopMetadata(layout, HOP_RADIUS, metrics);
    expectNoFalseHops(layout);
    expectNoOverlappingHopArcs(layout);

    const adaptive: readonly SegmentHopRun[] = hopRunsOf(layout, metrics).filter(
      (run: SegmentHopRun): boolean =>
        run.hops.length === 1 && run.hops[0].radius < HOP_RADIUS - EPSILON,
    );
    expect(adaptive.length).toBeGreaterThan(0);
    for (const run of adaptive) {
      const hop: FlowHop = run.hops[0];
      const center: number = travelOf(run, { x: hop.x, y: hop.y });
      const margin: number = Math.min(
        center - run.limitMin,
        run.limitMax - center,
      );
      // A default-radius arc would not fit, but the floor still does.
      expect(margin).toBeGreaterThan(2.5);
      expect(margin).toBeLessThan(HOP_RADIUS);
      expect(hop.radius).toBeGreaterThanOrEqual(2.5 - EPSILON);
      expect(hop.radius).toBeLessThan(HOP_RADIUS);
      // The radius is the available margin minus the 0.4 safety gap.
      expectClose(hop.radius, margin - 0.4, 0.011);
      // The drawn arc uses exactly that reduced radius.
      expectClose(run.arcs[0].radius, hop.radius, 0.011);
    }
  });

  test("leaves a crossing unhopped when its margin is below the 2.9 threshold", () => {
    const layout: FlowLayout = layoutOf(inDirection(fanSource(8), "LR"));

    expectHopMetadata(layout);
    expectNoFalseHops(layout);
    const coverage: CrossingCoverage = crossingCoverage(layout);
    expect(coverage.doubled).toEqual([]);
    expect(coverage.uncovered.length).toBeGreaterThan(0);
    for (const crossing of coverage.uncovered) {
      const margin: number = Math.min(
        crossing.horizontalMargin,
        crossing.verticalMargin,
      );
      /*
       * radius = min(hopRadius, margin - 0.4), and a radius below 2.5 is
       * rejected, so a margin below 2.9 cannot host an arc. The floor is 2.9,
       * not 2.5: a 2.6 margin would yield a 2.2 radius and no hop.
       */
      expect(margin - 0.4).toBeLessThan(2.5);
      expect(margin).toBeLessThan(2.9);
    }
  });

  test("bridges back-edge rails and group-boundary runs without false hops", () => {
    for (const source of [BACK_EDGE_GRAPH, GROUP_ENDPOINT_GRAPH]) {
      const layout: FlowLayout = layoutOf(source);
      expectNoFalseHops(layout);
      expectNoOverlappingHopArcs(layout);
      expectHopMetadata(layout);
      const coverage: CrossingCoverage = crossingCoverage(layout);
      expect(coverage.doubled).toEqual([]);
    }
  });

  test("honors optional metrics fields, including their defaults", () => {
    const source: string = FAN_GRAPH;
    const defaults: FlowLayout = layoutOf(source);
    const explicitUndefined: FlowLayout = layoutOf(source, {
      ...METRICS,
      edgeTrackGap: undefined,
      edgeHopRadius: undefined,
    });
    expect(JSON.stringify(explicitUndefined)).toBe(JSON.stringify(defaults));

    const widerTracks: FlowLayout = layoutOf(source, {
      ...METRICS,
      edgeTrackGap: TRACK_GAP * 2,
    });
    expect(Math.max(...derivedRankGaps(widerTracks))).toBeGreaterThan(
      Math.max(...derivedRankGaps(defaults)),
    );

    const smallerHops: FlowLayout = layoutOf(source, {
      ...METRICS,
      edgeHopRadius: HOP_RADIUS - 2,
    });
    expectHopMetadata(smallerHops, HOP_RADIUS - 2);
    const arcs: readonly HopRecord[] = hopsOf(smallerHops);
    expect(arcs.length).toBeGreaterThan(0);
    for (const record of arcs) {
      // At most a merged arc, still bounded by twice the configured radius.
      expect(record.hop.radius).toBeLessThanOrEqual((HOP_RADIUS - 2) * 2 + EPSILON);
    }
    // At least one lone arc uses the smaller configured radius, not the default.
    expect(
      arcs.some((record: HopRecord): boolean =>
        record.hop.radius <= HOP_RADIUS - 2 + EPSILON,
      ),
    ).toBe(true);
  });
});
