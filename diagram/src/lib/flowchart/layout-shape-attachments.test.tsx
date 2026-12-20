/**
 * Shape-aware endpoint attachment regressions.
 *
 * Edge ports are distributed on a node's bounding box, but the arrow must
 * touch the drawn outline: a diamond slopes inward and a cylinder curves, so
 * an off-center port projected onto the bounding box leaves a visible gap.
 * The layout projects each port onto the rendered outline instead (a
 * rectangle keeps the bounding-box point).
 *
 * Every fixture is synthetic and authored here. The expected outline point is
 * derived from the node's final box and the port coordinate, never from exact
 * pixel constants, so the checks hold in every direction and under metric
 * tuning.
 */
import { describe, expect, test } from "vitest";
import { layoutFlowchart } from "./layout";
import { DEFAULT_FLOW_METRICS } from "./metrics";
import { parseMermaidFlowchart } from "./parse-mermaid";
import type {
  FlowDirection,
  FlowDocument,
  FlowEndpoint,
  FlowLayout,
  FlowMetrics,
  FlowParseResult,
  FlowPoint,
  FlowPositionedEdge,
  FlowPositionedNode,
  FlowShape,
} from "./types";

const METRICS: FlowMetrics = DEFAULT_FLOW_METRICS;
/**
 * Endpoints are exact outline points; half a pixel absorbs the `toFixed(2)`
 * rounding the rendered path applies.
 */
const OUTLINE_TOLERANCE: number = 0.5;
/** A port this far off a side's center must leave the bounding box. */
const OFF_CENTER: number = 5;

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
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

function boxOf(rect: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}): Box {
  return {
    minX: rect.x,
    minY: rect.y,
    maxX: rect.x + rect.width,
    maxY: rect.y + rect.height,
  };
}

function isHorizontal(layout: FlowLayout): boolean {
  return layout.direction === "LR" || layout.direction === "RL";
}

function isMirrored(layout: FlowLayout): boolean {
  return layout.direction === "BT" || layout.direction === "RL";
}

/** Exact distance from a point to a segment. */
function segmentDistance(point: FlowPoint, a: FlowPoint, b: FlowPoint): number {
  const dx: number = b.x - a.x;
  const dy: number = b.y - a.y;
  const lengthSquared: number = dx * dx + dy * dy;
  const t: number =
    lengthSquared < 1e-12
      ? 0
      : Math.min(
          1,
          Math.max(
            0,
            ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared,
          ),
        );
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

function boxCorners(box: Box): readonly FlowPoint[] {
  return [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
}

function polygonDistance(
  point: FlowPoint,
  corners: readonly FlowPoint[],
): number {
  let best: number = Number.POSITIVE_INFINITY;
  for (let index: number = 0; index < corners.length; index += 1) {
    best = Math.min(
      best,
      segmentDistance(
        point,
        corners[index],
        corners[(index + 1) % corners.length],
      ),
    );
  }
  return best;
}

/** Distance to the drawn diamond: the four sloped polygon edges. */
function diamondDistance(point: FlowPoint, box: Box): number {
  const cx: number = (box.minX + box.maxX) / 2;
  const cy: number = (box.minY + box.maxY) / 2;
  return polygonDistance(point, [
    { x: cx, y: box.minY },
    { x: box.maxX, y: cy },
    { x: cx, y: box.maxY },
    { x: box.minX, y: cy },
  ]);
}

/** Distance to a half-ellipse arc, parameterized exactly like the renderer. */
function ellipseArcDistance(
  point: FlowPoint,
  centerX: number,
  centerY: number,
  rx: number,
  ry: number,
  upper: boolean,
): number {
  const at = (angle: number): FlowPoint => ({
    x: centerX + rx * Math.cos(angle),
    y: centerY + (upper ? -1 : 1) * ry * Math.sin(angle),
  });
  const squared = (angle: number): number => {
    const p: FlowPoint = at(angle);
    return (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
  };
  // Coarse scan, then a ternary refine inside the best bracket.
  const steps: number = 256;
  let bestAngle: number = 0;
  let best: number = Number.POSITIVE_INFINITY;
  for (let index: number = 0; index <= steps; index += 1) {
    const angle: number = (Math.PI * index) / steps;
    const candidate: number = squared(angle);
    if (candidate < best) {
      best = candidate;
      bestAngle = angle;
    }
  }
  let lo: number = Math.max(0, bestAngle - Math.PI / steps);
  let hi: number = Math.min(Math.PI, bestAngle + Math.PI / steps);
  for (let index: number = 0; index < 80; index += 1) {
    const first: number = lo + (hi - lo) / 3;
    const second: number = hi - (hi - lo) / 3;
    if (squared(first) < squared(second)) {
      hi = second;
    } else {
      lo = first;
    }
  }
  return Math.sqrt(squared((lo + hi) / 2));
}

function cylinderRy(node: FlowPositionedNode, metrics: FlowMetrics): number {
  return Math.min(metrics.cylinderCapHeight, node.height / 4);
}

/** Distance to the drawn cylinder: cap arcs at top/bottom, straight sides. */
function cylinderDistance(
  point: FlowPoint,
  node: FlowPositionedNode,
  metrics: FlowMetrics,
): number {
  const box: Box = boxOf(node);
  const cx: number = (box.minX + box.maxX) / 2;
  const rx: number = (box.maxX - box.minX) / 2;
  const ry: number = cylinderRy(node, metrics);
  const top: number = box.minY + ry;
  const bottom: number = box.maxY - ry;
  return Math.min(
    ellipseArcDistance(point, cx, top, rx, ry, true),
    ellipseArcDistance(point, cx, bottom, rx, ry, false),
    segmentDistance(
      point,
      { x: box.minX, y: top },
      { x: box.minX, y: bottom },
    ),
    segmentDistance(
      point,
      { x: box.maxX, y: top },
      { x: box.maxX, y: bottom },
    ),
  );
}

function outlineDistance(
  shape: FlowShape,
  point: FlowPoint,
  box: Box,
  metrics: FlowMetrics,
  cylinder: FlowPositionedNode | null,
): number {
  if (shape === "diamond") {
    return diamondDistance(point, box);
  }
  if (shape === "cylinder" && cylinder !== null) {
    return cylinderDistance(point, cylinder, metrics);
  }
  return polygonDistance(point, boxCorners(box));
}

interface Owner {
  readonly kind: "node" | "group";
  readonly id: string;
  readonly shape: FlowShape;
  readonly box: Box;
  readonly cylinder: FlowPositionedNode | null;
}

interface Attachment {
  readonly edge: FlowPositionedEdge;
  readonly edgeIndex: number;
  readonly end: "from" | "to";
  readonly point: FlowPoint;
  readonly owner: Owner;
}

/**
 * First and last route points, owned by the node or group they attach to.
 * `points` run from source to target, so the first belongs to `from` and the
 * last to `to`; the last is the arrow tip when the edge has an arrowhead.
 */
function attachmentsOf(layout: FlowLayout): readonly Attachment[] {
  const nodes: Map<string, FlowPositionedNode> = new Map<
    string,
    FlowPositionedNode
  >(layout.nodes.map((node: FlowPositionedNode): [string, FlowPositionedNode] => [node.id, node]));
  const groups: Map<string, Box> = new Map<string, Box>(
    layout.groups.map((group): [string, Box] => [group.id, boxOf(group)]),
  );
  const ownerOf = (endpoint: FlowEndpoint): Owner | null => {
    if (endpoint.kind === "node") {
      const node: FlowPositionedNode | undefined = nodes.get(endpoint.id);
      if (node === undefined) {
        return null;
      }
      return {
        kind: "node",
        id: node.id,
        shape: node.shape,
        box: boxOf(node),
        cylinder: node.shape === "cylinder" ? node : null,
      };
    }
    const box: Box | undefined = groups.get(endpoint.id);
    if (box === undefined) {
      return null;
    }
    return {
      kind: "group",
      id: endpoint.id,
      shape: "rectangle",
      box,
      cylinder: null,
    };
  };
  const attachments: Attachment[] = [];
  layout.edges.forEach((edge: FlowPositionedEdge, edgeIndex: number): void => {
    if (edge.points.length === 0) {
      return;
    }
    const fromOwner: Owner | null = ownerOf(edge.from);
    if (fromOwner !== null) {
      attachments.push({
        edge,
        edgeIndex,
        end: "from",
        point: edge.points[0],
        owner: fromOwner,
      });
    }
    const toOwner: Owner | null = ownerOf(edge.to);
    if (toOwner !== null) {
      attachments.push({
        edge,
        edgeIndex,
        end: "to",
        point: edge.points[edge.points.length - 1],
        owner: toOwner,
      });
    }
  });
  return attachments;
}

function attachmentName(attachment: Attachment): string {
  return `${attachment.edge.id}/${attachment.end} on ${attachment.owner.kind}:${attachment.owner.id} (${attachment.owner.shape})`;
}

/** Every attachment sits on the outline of the node or group it belongs to. */
function expectAttachmentsOnOutlines(layout: FlowLayout): void {
  for (const attachment of attachmentsOf(layout)) {
    const distance: number = outlineDistance(
      attachment.owner.shape,
      attachment.point,
      attachment.owner.box,
      METRICS,
      attachment.owner.cylinder,
    );
    expect(distance, attachmentName(attachment)).toBeLessThanOrEqual(
      OUTLINE_TOLERANCE,
    );
  }
}

/** No attachment lands strictly inside a node other than its own. */
function expectAttachmentsOwnedByEndpoint(layout: FlowLayout): void {
  for (const attachment of attachmentsOf(layout)) {
    for (const node of layout.nodes) {
      if (attachment.owner.kind === "node" && node.id === attachment.owner.id) {
        continue;
      }
      const inside: boolean =
        attachment.point.x > node.x + OUTLINE_TOLERANCE &&
        attachment.point.x < node.x + node.width - OUTLINE_TOLERANCE &&
        attachment.point.y > node.y + OUTLINE_TOLERANCE &&
        attachment.point.y < node.y + node.height - OUTLINE_TOLERANCE;
      expect(inside, `${attachmentName(attachment)} inside ${node.id}`).toBe(
        false,
      );
    }
  }
}

interface RankSpan {
  readonly min: number;
  readonly max: number;
}

/** Members of a group, including nested groups, as the layout sees them. */
function groupMembersOf(
  document: FlowDocument,
  groupId: string,
): readonly string[] {
  const members: string[] = [];
  const visit = (id: string): void => {
    for (const node of document.nodes) {
      if (node.groupId === id) {
        members.push(node.id);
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

function rankSpanOf(
  document: FlowDocument,
  layout: FlowLayout,
  endpoint: FlowEndpoint,
): RankSpan | null {
  if (endpoint.kind === "node") {
    const node: FlowPositionedNode | undefined = layout.nodes.find(
      (candidate: FlowPositionedNode): boolean => candidate.id === endpoint.id,
    );
    return node === undefined ? null : { min: node.rank, max: node.rank };
  }
  const ranks: number[] = groupMembersOf(document, endpoint.id)
    .map((id: string): number | undefined =>
      layout.nodes.find((candidate: FlowPositionedNode): boolean => candidate.id === id)
        ?.rank,
    )
    .filter((rank: number | undefined): rank is number => rank !== undefined)
    .sort((a: number, b: number): number => a - b);
  if (ranks.length === 0) {
    return null;
  }
  return { min: ranks[0], max: ranks[ranks.length - 1] };
}

function rankCenterOf(
  document: FlowDocument,
  layout: FlowLayout,
  endpoint: FlowEndpoint,
): number | null {
  const span: RankSpan | null = rankSpanOf(document, layout, endpoint);
  return span === null ? null : (span.min + span.max) / 2;
}

/** Same rank means the layout routes the edge sideways (the "same" branch). */
function isSameRankEdge(
  document: FlowDocument,
  layout: FlowLayout,
  edge: FlowPositionedEdge,
): boolean {
  if (edge.selfLoop) {
    return false;
  }
  const from: number | null = rankCenterOf(document, layout, edge.from);
  const to: number | null = rankCenterOf(document, layout, edge.to);
  return from !== null && to !== null && Math.abs(from - to) < 1e-6;
}

interface CrossSpan {
  readonly start: number;
  readonly end: number;
}

function crossSpanOf(
  document: FlowDocument,
  layout: FlowLayout,
  endpoint: FlowEndpoint,
): CrossSpan | null {
  const horizontal: boolean = isHorizontal(layout);
  if (endpoint.kind === "node") {
    const node: FlowPositionedNode | undefined = layout.nodes.find(
      (candidate: FlowPositionedNode): boolean => candidate.id === endpoint.id,
    );
    if (node === undefined) {
      return null;
    }
    const box: Box = boxOf(node);
    return horizontal
      ? { start: box.minY, end: box.maxY }
      : { start: box.minX, end: box.maxX };
  }
  const group = layout.groups.find((candidate): boolean => candidate.id === endpoint.id);
  if (group === undefined) {
    return null;
  }
  const box: Box = boxOf(group);
  return horizontal
    ? { start: box.minY, end: box.maxY }
    : { start: box.minX, end: box.maxX };
}

/** Whether the target lies below/right of the source in cross order. */
function forwardCrossOf(
  document: FlowDocument,
  layout: FlowLayout,
  edge: FlowPositionedEdge,
): boolean {
  const from: CrossSpan | null = crossSpanOf(document, layout, edge.from);
  const to: CrossSpan | null = crossSpanOf(document, layout, edge.to);
  if (from === null || to === null) {
    return true;
  }
  return to.start >= from.end;
}

type AttachSide = "rank" | "cross";

/**
 * Mirrors the layout: same-rank edges attach on the cross sides, everything
 * else (forward, back, self loop) on the rank sides.
 */
function attachSideOf(
  document: FlowDocument,
  layout: FlowLayout,
  edge: FlowPositionedEdge,
): AttachSide {
  return isSameRankEdge(document, layout, edge) ? "cross" : "rank";
}

/** Mirrors the layout's `atStart` choice for each edge direction. */
function atStartOf(
  document: FlowDocument,
  layout: FlowLayout,
  edge: FlowPositionedEdge,
  end: "from" | "to",
): boolean {
  if (edge.selfLoop) {
    return end === "to";
  }
  if (edge.back) {
    return end === "from";
  }
  if (isSameRankEdge(document, layout, edge)) {
    const forwardCross: boolean = forwardCrossOf(document, layout, edge);
    return end === "from" ? !forwardCross : forwardCross;
  }
  return end === "from" ? false : true;
}

type ScreenSide = "top" | "bottom" | "left" | "right";

/** The rendered box side an attachment lands on, after rotation/mirroring. */
function screenSideOf(
  document: FlowDocument,
  layout: FlowLayout,
  attachment: Attachment,
): ScreenSide {
  const side: AttachSide = attachSideOf(document, layout, attachment.edge);
  const atStart: boolean = atStartOf(
    document,
    layout,
    attachment.edge,
    attachment.end,
  );
  if (side === "rank") {
    if (isHorizontal(layout)) {
      const left: boolean = atStart ? !isMirrored(layout) : isMirrored(layout);
      return left ? "left" : "right";
    }
    const top: boolean = atStart ? !isMirrored(layout) : isMirrored(layout);
    return top ? "top" : "bottom";
  }
  if (isHorizontal(layout)) {
    return atStart ? "top" : "bottom";
  }
  return atStart ? "left" : "right";
}

/**
 * Diamond attachments lie on the sloped polygon edges, and an off-center port
 * leaves the bounding box: the old detached point sat exactly on the box side.
 */
function expectDiamondAttachments(
  document: FlowDocument,
  layout: FlowLayout,
): void {
  let widestSlope: number = 0;
  for (const attachment of attachmentsOf(layout)) {
    if (attachment.owner.shape !== "diamond") {
      continue;
    }
    const box: Box = attachment.owner.box;
    const cx: number = (box.minX + box.maxX) / 2;
    const cy: number = (box.minY + box.maxY) / 2;
    const hw: number = (box.maxX - box.minX) / 2;
    const hh: number = (box.maxY - box.minY) / 2;
    const side: ScreenSide = screenSideOf(document, layout, attachment);
    let inset: number;
    let expected: number;
    if (side === "top" || side === "bottom") {
      inset = Math.abs(
        attachment.point.y - (side === "top" ? box.minY : box.maxY),
      );
      expected = hh * Math.min(1, Math.abs(attachment.point.x - cx) / hw);
    } else {
      inset = Math.abs(
        attachment.point.x - (side === "left" ? box.minX : box.maxX),
      );
      expected = hw * Math.min(1, Math.abs(attachment.point.y - cy) / hh);
    }
    expect(
      Math.abs(inset - expected),
      attachmentName(attachment),
    ).toBeLessThanOrEqual(OUTLINE_TOLERANCE);
    if (expected > OFF_CENTER) {
      // The old detached point sat exactly on the bounding-box side.
      expect(
        inset,
        attachmentName(attachment),
      ).toBeGreaterThan(OFF_CENTER - OUTLINE_TOLERANCE);
    }
    widestSlope = Math.max(widestSlope, expected);
  }
  // The fixture really exercises the slope: the old bounding-box point would
  // have failed the comparison above by this much.
  expect(widestSlope).toBeGreaterThan(OFF_CENTER);
}

/**
 * Cylinder attachments lie on the cap arcs (top/bottom) or on the straight
 * body between the caps (left/right). Returns how many body ports were
 * clamped against a cap.
 */
function cylinderAttachmentStats(
  document: FlowDocument,
  layout: FlowLayout,
  metrics: FlowMetrics,
): { readonly widestCurve: number; readonly clamped: number } {
  let widestCurve: number = 0;
  let clamped: number = 0;
  for (const attachment of attachmentsOf(layout)) {
    if (attachment.owner.shape !== "cylinder" || attachment.owner.cylinder === null) {
      continue;
    }
    const node: FlowPositionedNode = attachment.owner.cylinder;
    const box: Box = attachment.owner.box;
    const cx: number = (box.minX + box.maxX) / 2;
    const hw: number = (box.maxX - box.minX) / 2;
    const ry: number = cylinderRy(node, metrics);
    const side: ScreenSide = screenSideOf(document, layout, attachment);
    if (side === "top" || side === "bottom") {
      const ratio: number = Math.min(1, Math.abs(attachment.point.x - cx) / hw);
      const expected: number =
        ry - ry * Math.sqrt(Math.max(0, 1 - ratio * ratio));
      const inset: number = Math.abs(
        attachment.point.y - (side === "top" ? box.minY : box.maxY),
      );
      expect(
        Math.abs(inset - expected),
        attachmentName(attachment),
      ).toBeLessThanOrEqual(OUTLINE_TOLERANCE);
      widestCurve = Math.max(widestCurve, expected);
    } else {
      const edgeX: number = side === "left" ? box.minX : box.maxX;
      expect(
        Math.abs(attachment.point.x - edgeX),
        attachmentName(attachment),
      ).toBeLessThanOrEqual(0.01);
      expect(
        attachment.point.y,
        attachmentName(attachment),
      ).toBeGreaterThanOrEqual(box.minY + ry - OUTLINE_TOLERANCE);
      expect(
        attachment.point.y,
        attachmentName(attachment),
      ).toBeLessThanOrEqual(box.maxY - ry + OUTLINE_TOLERANCE);
      if (
        Math.abs(attachment.point.y - (box.minY + ry)) <= OUTLINE_TOLERANCE ||
        Math.abs(attachment.point.y - (box.maxY - ry)) <= OUTLINE_TOLERANCE
      ) {
        clamped += 1;
      }
    }
  }
  return { widestCurve, clamped };
}

/** Rectangle attachments keep the plain bounding-box side point. */
function expectRectangleAttachments(
  document: FlowDocument,
  layout: FlowLayout,
): void {
  let checked: number = 0;
  for (const attachment of attachmentsOf(layout)) {
    if (attachment.owner.shape !== "rectangle") {
      continue;
    }
    const box: Box = attachment.owner.box;
    const side: ScreenSide = screenSideOf(document, layout, attachment);
    const point: FlowPoint = attachment.point;
    if (side === "top" || side === "bottom") {
      expect(
        Math.abs(point.y - (side === "top" ? box.minY : box.maxY)),
        attachmentName(attachment),
      ).toBeLessThanOrEqual(OUTLINE_TOLERANCE);
      expect(point.x).toBeGreaterThanOrEqual(box.minX - OUTLINE_TOLERANCE);
      expect(point.x).toBeLessThanOrEqual(box.maxX + OUTLINE_TOLERANCE);
    } else {
      expect(
        Math.abs(point.x - (side === "left" ? box.minX : box.maxX)),
        attachmentName(attachment),
      ).toBeLessThanOrEqual(OUTLINE_TOLERANCE);
      expect(point.y).toBeGreaterThanOrEqual(box.minY - OUTLINE_TOLERANCE);
      expect(point.y).toBeLessThanOrEqual(box.maxY + OUTLINE_TOLERANCE);
    }
    checked += 1;
  }
  expect(checked).toBeGreaterThan(0);
}

interface PathEndpoints {
  readonly start: FlowPoint;
  readonly end: FlowPoint;
}

/** First `M` and last `L` of a rounded path: its drawn endpoints. */
function pathEndpoints(path: string): PathEndpoints {
  const startMatch: RegExpMatchArray | null =
    /^M (-?[\d.]+) (-?[\d.]+)/.exec(path);
  if (startMatch === null) {
    throw new Error(`Expected a path starting with M: ${path}`);
  }
  const lineMatches: readonly RegExpMatchArray[] = [
    ...path.matchAll(/L (-?[\d.]+) (-?[\d.]+)/g),
  ];
  const endMatch: RegExpMatchArray | undefined =
    lineMatches[lineMatches.length - 1];
  return {
    start: { x: Number(startMatch[1]), y: Number(startMatch[2]) },
    end:
      endMatch === undefined
        ? { x: Number(startMatch[1]), y: Number(startMatch[2]) }
        : { x: Number(endMatch[1]), y: Number(endMatch[2]) },
  };
}

/* ------------------------------------------------------------------------ */
/* Fixtures                                                                  */
/* ------------------------------------------------------------------------ */

const DIRECTIONS: readonly FlowDirection[] = ["TB", "TD", "BT", "LR", "RL"];

function inDirection(source: string, direction: FlowDirection): string {
  return source.replace(/^flowchart \w+/, `flowchart ${direction}`);
}

/** One diamond carrying four forward, two back, and one self-loop edge. */
const DIAMOND_FAN_GRAPH: string = [
  "flowchart TB",
  "  D{Decide}",
  "  D --> A[Alpha]",
  "  D --> B[Beta]",
  "  D --> C[Gamma]",
  "  D --> E[Delta]",
  "  A --> D",
  "  B --> D",
  "  D --> D",
].join("\n");

/** One cylinder carrying two incoming, two outgoing, one back, one self loop. */
const CYLINDER_FAN_GRAPH: string = [
  "flowchart TB",
  "  R[Root] --> C[(Store)]",
  "  S[Source] --> C",
  "  C --> A[Alpha]",
  "  C --> B[Beta]",
  "  A --> C",
  "  B --> C",
  "  C --> R",
  "  C --> C",
].join("\n");

/** The same port mix on a rectangle, which must keep the bounding-box point. */
const RECTANGLE_FAN_GRAPH: string = [
  "flowchart TB",
  "  R[Root]",
  "  R --> A[Alpha]",
  "  R --> B[Beta]",
  "  R --> C[Gamma]",
  "  A --> R",
  "  B --> R",
  "  R --> R",
].join("\n");

/**
 * A node that is the only member of a group, with several edges to that
 * group: the group's rank center equals the node's rank, so the layout routes
 * these edges sideways through the node's cross sides (the "same" branch).
 */
function sameRankGraph(
  id: string,
  declaration: string,
  edgeCount: number,
): string {
  const lines: string[] = [
    "flowchart TB",
    "  subgraph g[Group]",
    `    ${declaration}`,
    "  end",
  ];
  for (let index: number = 0; index < edgeCount; index += 1) {
    lines.push(`  ${id} --> g`);
  }
  return lines.join("\n");
}

const DIAMOND_SAME_RANK_GRAPH: string = sameRankGraph("D", "D{Decide}", 3);
const CYLINDER_SAME_RANK_GRAPH: string = sameRankGraph("C", "C[(Store)]", 5);
/**
 * Zero port inset spreads the sideways ports over the whole rank span, so the
 * outermost ones fall inside a cap and must be clamped onto the body.
 */
const SAME_RANK_METRICS: FlowMetrics = { ...METRICS, portInset: 0 };

function fanGraph(count: number): string {
  const lines: string[] = ["flowchart TB", "  R[Root]"];
  for (let index: number = 0; index < count; index += 1) {
    lines.push(`  R --> M${index}[Mid ${index}]`);
  }
  for (let index: number = 0; index < count; index += 1) {
    lines.push(`  M${index} --> T[Tail]`);
  }
  return lines.join("\n");
}

const FAN_GRAPH: string = fanGraph(5);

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

const MULTI_LOOP_GRAPH: string = [
  "flowchart TB",
  "  A --> A",
  "  A --> A",
  "  A --> B",
  "  B --> B",
].join("\n");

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

function denseGraphSource(): string {
  const layerSizes: readonly number[] = [4, 5, 5, 4];
  const lines: string[] = ["flowchart TB"];
  const layers: string[][] = [];
  let count: number = 0;
  for (const size of layerSizes) {
    const ids: string[] = [];
    for (let index: number = 0; index < size; index += 1) {
      const id: string = `N${count}`;
      const shape: string =
        count % 7 === 0
          ? `{Decision ${count}}`
          : count % 5 === 0
            ? `[(Store ${count})]`
            : `[Node ${count}]`;
      lines.push(`  ${id}${shape}`);
      ids.push(id);
      count += 1;
    }
    layers.push(ids);
  }
  for (let layer: number = 0; layer < layers.length - 1; layer += 1) {
    const current: readonly string[] = layers[layer];
    const next: readonly string[] = layers[layer + 1];
    for (let index: number = 0; index < current.length; index += 1) {
      lines.push(`  ${current[index]} --> ${next[index % next.length]}`);
      if ((index + layer) % 2 === 0) {
        lines.push(`  ${current[index]} --> ${next[(index + 2) % next.length]}`);
      }
    }
  }
  lines.push(`  ${layers[layers.length - 1][0]} -.-> ${layers[0][1]}`);
  return lines.join("\n");
}

interface NamedGraph {
  readonly name: string;
  readonly source: string;
}

const REPRESENTATIVE_GRAPHS: readonly NamedGraph[] = [
  { name: "fan-out and fan-in", source: FAN_GRAPH },
  { name: "group endpoints", source: GROUP_ENDPOINT_GRAPH },
  { name: "back edges", source: BACK_EDGE_GRAPH },
  { name: "multiple self loops", source: MULTI_LOOP_GRAPH },
  { name: "wide mixed shapes", source: WIDE_FANOUT_GRAPH },
  { name: "dense multi-rank", source: denseGraphSource() },
  { name: "diamond fan", source: DIAMOND_FAN_GRAPH },
  { name: "cylinder fan", source: CYLINDER_FAN_GRAPH },
  { name: "diamond same-rank", source: DIAMOND_SAME_RANK_GRAPH },
];

/* ------------------------------------------------------------------------ */
/* Tests                                                                     */
/* ------------------------------------------------------------------------ */

describe("shape attachments: diamond", () => {
  test("projects every diamond port onto the sloped outline", () => {
    const document: FlowDocument = documentOf(DIAMOND_FAN_GRAPH);
    const layout: FlowLayout = layoutFlowchart(document, METRICS);

    expectDiamondAttachments(document, layout);
    expectAttachmentsOnOutlines(layout);
    expectAttachmentsOwnedByEndpoint(layout);

    // The fan really uses both rank sides and every edge kind.
    const diamondEdges: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean =>
        edge.from.id === "D" || edge.to.id === "D",
    );
    expect(
      diamondEdges.some((edge: FlowPositionedEdge): boolean => edge.back),
    ).toBe(true);
    expect(
      diamondEdges.some((edge: FlowPositionedEdge): boolean => edge.selfLoop),
    ).toBe(true);
  });

  test("keeps same-rank diamond ports on the sloped cross sides", () => {
    const document: FlowDocument = documentOf(DIAMOND_SAME_RANK_GRAPH);
    const layout: FlowLayout = layoutFlowchart(document, METRICS);
    const sameRank: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean =>
        isSameRankEdge(document, layout, edge),
    );

    expect(sameRank).toHaveLength(3);
    expectDiamondAttachments(document, layout);
    expectAttachmentsOnOutlines(layout);
  });

  test("rotates and mirrors same-rank shape ports in every direction", () => {
    for (const direction of DIRECTIONS) {
      const diamondSource: string = inDirection(
        DIAMOND_SAME_RANK_GRAPH,
        direction,
      );
      const diamondDocument: FlowDocument = documentOf(diamondSource);
      const diamondLayout: FlowLayout = layoutFlowchart(
        diamondDocument,
        METRICS,
      );
      expectDiamondAttachments(diamondDocument, diamondLayout);
      expectAttachmentsOnOutlines(diamondLayout);

      const cylinderSource: string = inDirection(
        CYLINDER_SAME_RANK_GRAPH,
        direction,
      );
      const cylinderDocument: FlowDocument = documentOf(cylinderSource);
      const cylinderLayout: FlowLayout = layoutFlowchart(
        cylinderDocument,
        SAME_RANK_METRICS,
      );
      const stats: { widestCurve: number; clamped: number } =
        cylinderAttachmentStats(
          cylinderDocument,
          cylinderLayout,
          SAME_RANK_METRICS,
        );
      // Same-rank attaches on the cross sides: left/right (the straight body)
      // for a vertical flow, top/bottom (the cap arcs) for a horizontal one.
      if (direction === "LR" || direction === "RL") {
        expect(stats.widestCurve, direction).toBeGreaterThan(1);
      } else {
        expect(stats.widestCurve, direction).toBe(0);
      }
      expectAttachmentsOnOutlines(cylinderLayout);
    }
  });
});

describe("shape attachments: cylinder", () => {
  test("projects every cylinder port onto the cap arcs or straight body", () => {
    const document: FlowDocument = documentOf(CYLINDER_FAN_GRAPH);
    const layout: FlowLayout = layoutFlowchart(document, METRICS);
    const stats: { widestCurve: number; clamped: number } =
      cylinderAttachmentStats(document, layout, METRICS);

    // An off-center top/bottom port leaves the bounding box by this much.
    expect(stats.widestCurve).toBeGreaterThan(1);
    expectAttachmentsOnOutlines(layout);
    expectAttachmentsOwnedByEndpoint(layout);

    const cylinderEdges: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean =>
        edge.from.id === "C" || edge.to.id === "C",
    );
    expect(
      cylinderEdges.some((edge: FlowPositionedEdge): boolean => edge.back),
    ).toBe(true);
    expect(
      cylinderEdges.some((edge: FlowPositionedEdge): boolean => edge.selfLoop),
    ).toBe(true);
  });

  test("clamps same-rank cylinder ports onto the straight body", () => {
    const document: FlowDocument = documentOf(CYLINDER_SAME_RANK_GRAPH);
    const layout: FlowLayout = layoutFlowchart(document, SAME_RANK_METRICS);
    const sameRank: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean =>
        isSameRankEdge(document, layout, edge),
    );
    const stats: { widestCurve: number; clamped: number } =
      cylinderAttachmentStats(document, layout, SAME_RANK_METRICS);

    expect(sameRank).toHaveLength(5);
    // The outermost ports start inside a cap and are clamped to its rim.
    expect(stats.clamped).toBeGreaterThan(0);
    expectAttachmentsOnOutlines(layout);
  });
});

describe("shape attachments: rectangle and directions", () => {
  test("keeps rectangle ports on the bounding-box side", () => {
    const document: FlowDocument = documentOf(RECTANGLE_FAN_GRAPH);
    const layout: FlowLayout = layoutFlowchart(document, METRICS);

    expectRectangleAttachments(document, layout);
    expectAttachmentsOnOutlines(layout);
  });

  test("holds diamond and cylinder attachments in every direction", () => {
    for (const direction of DIRECTIONS) {
      const diamondSource: string = inDirection(DIAMOND_FAN_GRAPH, direction);
      const diamondDocument: FlowDocument = documentOf(diamondSource);
      const diamondLayout: FlowLayout = layoutFlowchart(
        diamondDocument,
        METRICS,
      );
      expectDiamondAttachments(diamondDocument, diamondLayout);
      expectAttachmentsOnOutlines(diamondLayout);

      const cylinderSource: string = inDirection(CYLINDER_FAN_GRAPH, direction);
      const cylinderDocument: FlowDocument = documentOf(cylinderSource);
      const cylinderLayout: FlowLayout = layoutFlowchart(
        cylinderDocument,
        METRICS,
      );
      const stats: { widestCurve: number; clamped: number } =
        cylinderAttachmentStats(cylinderDocument, cylinderLayout, METRICS);
      // The cap arcs are the top/bottom sides, so only a vertical flow puts
      // rank-side ports on them; LR/RL ports land on the straight body.
      if (direction === "TB" || direction === "TD" || direction === "BT") {
        expect(stats.widestCurve).toBeGreaterThan(1);
      } else {
        expect(stats.widestCurve).toBe(0);
      }
      expectAttachmentsOnOutlines(cylinderLayout);

      const rectangleSource: string = inDirection(RECTANGLE_FAN_GRAPH, direction);
      const rectangleDocument: FlowDocument = documentOf(rectangleSource);
      const rectangleLayout: FlowLayout = layoutFlowchart(
        rectangleDocument,
        METRICS,
      );
      expectRectangleAttachments(rectangleDocument, rectangleLayout);
    }
  });
});

describe("shape attachments: broad endpoint invariants", () => {
  test("keeps every endpoint on its owner outline across representative graphs", () => {
    for (const graph of REPRESENTATIVE_GRAPHS) {
      const layout: FlowLayout = layoutOf(graph.source);
      expect(layout.edges.length, graph.name).toBeGreaterThan(0);
      expectAttachmentsOnOutlines(layout);
      expectAttachmentsOwnedByEndpoint(layout);
    }
  });

  test("starts and ends every rendered path at the routed endpoints", () => {
    for (const graph of REPRESENTATIVE_GRAPHS) {
      const layout: FlowLayout = layoutOf(graph.source);
      for (const edge of layout.edges) {
        if (edge.points.length === 0) {
          continue;
        }
        const endpoints: PathEndpoints = pathEndpoints(edge.path);
        const first: FlowPoint = edge.points[0];
        const last: FlowPoint = edge.points[edge.points.length - 1];
        expect(
          Math.hypot(endpoints.start.x - first.x, endpoints.start.y - first.y),
          `${graph.name} ${edge.id} start`,
        ).toBeLessThanOrEqual(0.011);
        expect(
          Math.hypot(endpoints.end.x - last.x, endpoints.end.y - last.y),
          `${graph.name} ${edge.id} end`,
        ).toBeLessThanOrEqual(0.011);
      }
    }
  });

  test("keeps the arrow tip of every arrowed edge on the target outline", () => {
    for (const graph of REPRESENTATIVE_GRAPHS) {
      const document: FlowDocument = documentOf(graph.source);
      const layout: FlowLayout = layoutFlowchart(document, METRICS);
      for (const edge of layout.edges) {
        if (!edge.arrow || edge.points.length === 0 || edge.to.kind !== "node") {
          continue;
        }
        const target: FlowPositionedNode = nodeById(layout, edge.to.id);
        const tip: FlowPoint = edge.points[edge.points.length - 1];
        expect(
          outlineDistance(
            target.shape,
            tip,
            boxOf(target),
            METRICS,
            target.shape === "cylinder" ? target : null,
          ),
          `${graph.name} ${edge.id} arrow tip on ${target.id}`,
        ).toBeLessThanOrEqual(OUTLINE_TOLERANCE);
      }
    }
  });
});
