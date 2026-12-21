import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { computeArchitectureHops, layoutArchitecture } from "./layout";
import { auditArchitectureRouting } from "./layout";
import type { ArchitectureRoutingAudit } from "./layout";
import { DEFAULT_ARCHITECTURE_METRICS } from "./metrics";
import { parseMermaidArchitecture } from "./parse-mermaid";
import type {
  ArchitectureDocument,
  ArchitectureGroup,
  ArchitectureHop,
  ArchitectureJunction,
  ArchitectureLayout,
  ArchitectureMetrics,
  ArchitectureParseResult,
  ArchitecturePoint,
  ArchitecturePositionedEdge,
  ArchitecturePositionedGroup,
  ArchitecturePositionedJunction,
  ArchitecturePositionedService,
  ArchitectureService,
  ArchitectureSide,
} from "./types";

const EPSILON: number = 0.01;

function layoutOf(
  source: string,
  metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS,
): ArchitectureLayout {
  const result: ArchitectureParseResult = parseMermaidArchitecture(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return layoutArchitecture(result.document, metrics);
}

function serviceAt(
  layout: ArchitectureLayout,
  id: string,
): ArchitecturePositionedService {
  const found: ArchitecturePositionedService | undefined = layout.services.find(
    (candidate: ArchitecturePositionedService): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a positioned service ${id}`);
  }
  return found;
}

function groupAt(
  layout: ArchitectureLayout,
  id: string,
): ArchitecturePositionedGroup {
  const found: ArchitecturePositionedGroup | undefined = layout.groups.find(
    (candidate: ArchitecturePositionedGroup): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a positioned group ${id}`);
  }
  return found;
}

function edgeAt(
  layout: ArchitectureLayout,
  index: number,
): ArchitecturePositionedEdge {
  const found: ArchitecturePositionedEdge | undefined = layout.edges[index];
  if (found === undefined) {
    throw new Error(`Expected a positioned edge at ${index}`);
  }
  return found;
}

function numbersOf(layout: ArchitectureLayout): readonly number[] {
  const numbers: number[] = [
    layout.width,
    layout.height,
    layout.bounds.minX,
    layout.bounds.minY,
    layout.bounds.maxX,
    layout.bounds.maxY,
    layout.bounds.width,
    layout.bounds.height,
  ];
  for (const group of layout.groups) {
    numbers.push(group.x, group.y, group.width, group.height);
  }
  for (const service of layout.services) {
    numbers.push(service.x, service.y, service.width, service.height);
  }
  for (const junction of layout.junctions) {
    numbers.push(junction.x, junction.y, junction.width, junction.height);
  }
  for (const edge of layout.edges) {
    for (const point of edge.points) {
      numbers.push(point.x, point.y);
    }
  }
  return numbers;
}

function expectFinite(layout: ArchitectureLayout): void {
  for (const value of numbersOf(layout)) {
    expect(Number.isFinite(value)).toBe(true);
  }
  expect(layout.width).toBeGreaterThan(0);
  expect(layout.height).toBeGreaterThan(0);
  for (const edge of layout.edges) {
    expect(edge.path).not.toContain("NaN");
    expect(edge.path).not.toContain("Infinity");
  }
}

interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function childrenOfGroup(
  layout: ArchitectureLayout,
  group: ArchitecturePositionedGroup,
): readonly Frame[] {
  const frames: Frame[] = [];
  for (const child of layout.groups) {
    if (child.parentId === group.id) {
      frames.push(child);
    }
  }
  for (const service of layout.services) {
    if (service.groupId === group.id) {
      frames.push(service);
    }
  }
  for (const junction of layout.junctions) {
    if (junction.groupId === group.id) {
      frames.push(junction);
    }
  }
  return frames;
}

function rootChildren(layout: ArchitectureLayout): readonly Frame[] {
  const frames: Frame[] = [];
  for (const group of layout.groups) {
    if (group.parentId === null) {
      frames.push(group);
    }
  }
  for (const service of layout.services) {
    if (service.groupId === null) {
      frames.push(service);
    }
  }
  for (const junction of layout.junctions) {
    if (junction.groupId === null) {
      frames.push(junction);
    }
  }
  return frames;
}

function overlap(a: Frame, b: Frame): boolean {
  return (
    a.x < b.x + b.width - EPSILON &&
    b.x < a.x + a.width - EPSILON &&
    a.y < b.y + b.height - EPSILON &&
    b.y < a.y + a.height - EPSILON
  );
}

function expectNoSiblingOverlap(frames: readonly Frame[]): void {
  for (let i: number = 0; i < frames.length; i += 1) {
    for (let j: number = i + 1; j < frames.length; j += 1) {
      expect(overlap(frames[i], frames[j])).toBe(false);
    }
  }
}

/**
 * Every pair of frames in one container keeps at least `minGap` on the axis
 * they share: frames that overlap vertically are horizontally separated, and
 * frames that overlap horizontally are vertically separated. Diagonal pairs
 * have no constraint.
 */
function expectMinimumSeparation(
  frames: readonly Frame[],
  minGap: number,
): void {
  for (let i: number = 0; i < frames.length; i += 1) {
    for (let j: number = i + 1; j < frames.length; j += 1) {
      const a: Frame = frames[i];
      const b: Frame = frames[j];
      const overlapY: boolean =
        a.y < b.y + b.height - EPSILON && b.y < a.y + a.height - EPSILON;
      const overlapX: boolean =
        a.x < b.x + b.width - EPSILON && b.x < a.x + a.width - EPSILON;
      if (overlapY) {
        const left: Frame = a.x <= b.x ? a : b;
        const right: Frame = a.x <= b.x ? b : a;
        expect(right.x - (left.x + left.width)).toBeGreaterThanOrEqual(
          minGap - EPSILON,
        );
      }
      if (overlapX) {
        const top: Frame = a.y <= b.y ? a : b;
        const bottom: Frame = a.y <= b.y ? b : a;
        expect(bottom.y - (top.y + top.height)).toBeGreaterThanOrEqual(
          minGap - EPSILON,
        );
      }
    }
  }
}

function expectContained(
  layout: ArchitectureLayout,
  metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS,
): void {
  for (const group of layout.groups) {
    for (const child of childrenOfGroup(layout, group)) {
      expect(child.x).toBeGreaterThanOrEqual(
        group.x + metrics.groupPadding - EPSILON,
      );
      expect(child.y).toBeGreaterThanOrEqual(
        group.y + metrics.groupTitleHeight - EPSILON,
      );
      expect(child.x + child.width).toBeLessThanOrEqual(
        group.x + group.width - metrics.groupPadding + EPSILON,
      );
      expect(child.y + child.height).toBeLessThanOrEqual(
        group.y + group.height - metrics.groupPadding + EPSILON,
      );
    }
    expectNoSiblingOverlap(childrenOfGroup(layout, group));
  }
  expectNoSiblingOverlap(rootChildren(layout));
}

/** True when an orthogonal segment enters the rect's open interior. */
function segmentCrossesInterior(
  a: ArchitecturePoint,
  b: ArchitecturePoint,
  rect: Frame,
): boolean {
  const horizontal: boolean = Math.abs(a.y - b.y) < EPSILON;
  if (horizontal) {
    return (
      a.y > rect.y + EPSILON &&
      a.y < rect.y + rect.height - EPSILON &&
      Math.max(a.x, b.x) > rect.x + EPSILON &&
      Math.min(a.x, b.x) < rect.x + rect.width - EPSILON
    );
  }
  return (
    a.x > rect.x + EPSILON &&
    a.x < rect.x + rect.width - EPSILON &&
    Math.max(a.y, b.y) > rect.y + EPSILON &&
    Math.min(a.y, b.y) < rect.y + rect.height - EPSILON
  );
}

/** No routed segment may enter a group's top title band. */
function expectNoTitleBandCrossings(layout: ArchitectureLayout): void {
  const hits: string[] = [];
  for (const group of layout.groups) {
    const band: Frame = {
      x: group.x,
      y: group.y,
      width: group.width,
      height: DEFAULT_ARCHITECTURE_METRICS.groupTitleHeight,
    };
    for (const edge of layout.edges) {
      for (let i: number = 0; i + 1 < edge.points.length; i += 1) {
        if (segmentCrossesInterior(edge.points[i], edge.points[i + 1], band)) {
          hits.push(`${edge.id}@${group.id}:${JSON.stringify([edge.points[i], edge.points[i + 1]])}`);
        }
      }
    }
  }
  expect(hits).toEqual([]);
}

const pointAt = (x: number, y: number): ArchitecturePoint => ({ x, y });

/** SVG sweep flags of the hop arcs in a path. */
function arcSweeps(edge: ArchitecturePositionedEdge): readonly number[] {
  const pattern: RegExp = /A [\d.]+ [\d.]+ 0 0 ([01]) /g;
  const sweeps: number[] = [];
  let match: RegExpExecArray | null = pattern.exec(edge.path);
  while (match !== null) {
    sweeps.push(Number(match[1]));
    match = pattern.exec(edge.path);
  }
  return sweeps;
}

function firstHoppedEdge(
  layout: ArchitectureLayout,
  axis: "horizontal" | "vertical" = "horizontal",
): ArchitecturePositionedEdge {
  const found: ArchitecturePositionedEdge | undefined = layout.edges.find(
    (edge: ArchitecturePositionedEdge): boolean =>
      (edge.hops ?? []).some((hop: ArchitectureHop): boolean => hop.axis === axis),
  );
  if (found === undefined) {
    throw new Error(`Expected a hopped ${axis} edge`);
  }
  return found;
}

/** Shortest distance between an orthogonal segment and a rectangle. */
function segmentRectDistance(
  a: ArchitecturePoint,
  b: ArchitecturePoint,
  rect: Frame,
): number {
  const horizontal: boolean = Math.abs(a.y - b.y) < EPSILON;
  if (horizontal) {
    const minX: number = Math.min(a.x, b.x);
    const maxX: number = Math.max(a.x, b.x);
    const dx: number = Math.max(rect.x - maxX, minX - (rect.x + rect.width), 0);
    const dy: number = Math.max(rect.y - a.y, a.y - (rect.y + rect.height), 0);
    return Math.hypot(dx, dy);
  }
  const minY: number = Math.min(a.y, b.y);
  const maxY: number = Math.max(a.y, b.y);
  const dy: number = Math.max(rect.y - maxY, minY - (rect.y + rect.height), 0);
  const dx: number = Math.max(rect.x - a.x, a.x - (rect.x + rect.width), 0);
  return Math.hypot(dx, dy);
}

/**
 * Every routed segment keeps the card clearance from every service and
 * junction that is not its own endpoint. The first and last segments are the
 * declared port stubs of their own nodes, which are exempt.
 */
function expectEdgeClearance(
  layout: ArchitectureLayout,
  clearance: number,
): void {
  const nodes: readonly (Frame & { readonly id: string })[] = [
    ...layout.services,
    ...layout.junctions,
  ];
  for (const edge of layout.edges) {
    for (let i: number = 0; i + 1 < edge.points.length; i += 1) {
      const exempt: boolean = i === 0 || i === edge.points.length - 2;
      for (const node of nodes) {
        const own: boolean = node.id === edge.from || node.id === edge.to;
        if (own && exempt) {
          continue;
        }
        expect(
          segmentRectDistance(edge.points[i], edge.points[i + 1], node),
        ).toBeGreaterThanOrEqual(clearance - EPSILON);
      }
    }
  }
}

/**
 * Parallel portions of an edge keep the clearance from every group frame
 * border; perpendicular border crossings are allowed but stay away from the
 * corners.
 */
function expectGroupBorderClearance(
  layout: ArchitectureLayout,
  clearance: number,
): void {
  for (const group of layout.groups) {
    const sides: readonly {
      readonly axis: "horizontal" | "vertical";
      readonly fixed: number;
      readonly start: number;
      readonly end: number;
    }[] = [
      { axis: "horizontal", fixed: group.y, start: group.x, end: group.x + group.width },
      { axis: "horizontal", fixed: group.y + group.height, start: group.x, end: group.x + group.width },
      { axis: "vertical", fixed: group.x, start: group.y, end: group.y + group.height },
      { axis: "vertical", fixed: group.x + group.width, start: group.y, end: group.y + group.height },
    ];
    for (const edge of layout.edges) {
      for (let i: number = 0; i + 1 < edge.points.length; i += 1) {
        const a: ArchitecturePoint = edge.points[i];
        const b: ArchitecturePoint = edge.points[i + 1];
        const horizontal: boolean = Math.abs(a.y - b.y) < EPSILON;
        const fixed: number = horizontal ? a.y : a.x;
        const low: number = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
        const high: number = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
        for (const side of sides) {
          const moveAxis: "horizontal" | "vertical" = horizontal
            ? "horizontal"
            : "vertical";
          if (side.axis === moveAxis) {
            if (Math.min(high, side.end) - Math.max(low, side.start) > 0.5) {
              expect(Math.abs(side.fixed - fixed)).toBeGreaterThanOrEqual(
                clearance - EPSILON,
              );
            }
          } else if (
            low < side.fixed &&
            high > side.fixed &&
            fixed >= side.start &&
            fixed <= side.end
          ) {
            expect(fixed).toBeGreaterThanOrEqual(
              side.start + clearance - EPSILON,
            );
            expect(fixed).toBeLessThanOrEqual(side.end - clearance + EPSILON);
          }
        }
      }
    }
  }
}

/**
 * Every parallel-run violation between different edges: a collinear overlap
 * or two runs closer than `spacing`. Perpendicular crossings are allowed.
 * Returned as readable strings so a failure names the offending edges.
 */
function edgeSeparationViolations(
  layout: ArchitectureLayout,
  spacing: number,
): string[] {
  const segments: { readonly edge: number; readonly a: ArchitecturePoint; readonly b: ArchitecturePoint }[] = [];
  layout.edges.forEach((edge: ArchitecturePositionedEdge, edgeIndex: number): void => {
    for (let i: number = 0; i + 1 < edge.points.length; i += 1) {
      segments.push({ edge: edgeIndex, a: edge.points[i], b: edge.points[i + 1] });
    }
  });
  const violations: string[] = [];
  for (let i: number = 0; i < segments.length; i += 1) {
    for (let j: number = i + 1; j < segments.length; j += 1) {
      const first = segments[i];
      const second = segments[j];
      if (first.edge === second.edge) {
        continue;
      }
      const firstHorizontal: boolean = Math.abs(first.a.y - first.b.y) < EPSILON;
      const secondHorizontal: boolean = Math.abs(second.a.y - second.b.y) < EPSILON;
      if (firstHorizontal !== secondHorizontal) {
        continue;
      }
      const overlap: number = firstHorizontal
        ? Math.min(Math.max(first.a.x, first.b.x), Math.max(second.a.x, second.b.x)) -
          Math.max(Math.min(first.a.x, first.b.x), Math.min(second.a.x, second.b.x))
        : Math.min(Math.max(first.a.y, first.b.y), Math.max(second.a.y, second.b.y)) -
          Math.max(Math.min(first.a.y, first.b.y), Math.min(second.a.y, second.b.y));
      if (overlap <= 0.5) {
        continue;
      }
      const distance: number = firstHorizontal
        ? Math.abs(first.a.y - second.a.y)
        : Math.abs(first.a.x - second.a.x);
      if (distance < spacing - EPSILON) {
        violations.push(
          `${layout.edges[first.edge].id} vs ${layout.edges[second.edge].id}: ${distance.toFixed(2)}px`,
        );
      }
    }
  }
  return violations;
}

/**
 * Different edges never share a collinear run and parallel runs keep the
 * lane spacing. Perpendicular crossings are the only allowed contact.
 */
function expectEdgeSeparation(
  layout: ArchitectureLayout,
  spacing: number,
): void {
  expect(edgeSeparationViolations(layout, spacing)).toEqual([]);
}

interface GridShape {
  readonly columns: number;
  readonly rows: number;
}

/** The grid shape of a group, read from its children's distinct x and y. */
function groupGrid(layout: ArchitectureLayout, groupId: string): GridShape {
  const children: readonly Frame[] = childrenOfGroup(layout, groupAt(layout, groupId));
  const xs: ReadonlySet<number> = new Set<number>(
    children.map((child: Frame): number => Math.round(child.x)),
  );
  const ys: ReadonlySet<number> = new Set<number>(
    children.map((child: Frame): number => Math.round(child.y)),
  );
  return { columns: xs.size, rows: ys.size };
}

function expectOrthogonal(edge: ArchitecturePositionedEdge): void {
  expect(edge.points.length).toBeGreaterThanOrEqual(2);
  for (let i: number = 1; i < edge.points.length; i += 1) {
    const previous: ArchitecturePoint = edge.points[i - 1];
    const current: ArchitecturePoint = edge.points[i];
    const horizontal: boolean = Math.abs(previous.y - current.y) < EPSILON;
    const vertical: boolean = Math.abs(previous.x - current.x) < EPSILON;
    expect(horizontal || vertical).toBe(true);
  }
}

function anchorFrame(
  layout: ArchitectureLayout,
  edge: ArchitecturePositionedEdge,
  end: "from" | "to",
): Frame {
  const kind: string = end === "from" ? edge.fromKind : edge.toKind;
  const id: string = end === "from" ? edge.from : edge.to;
  if (kind === "group") {
    const service: ArchitecturePositionedService | undefined = layout.services.find(
      (candidate: ArchitecturePositionedService): boolean => candidate.id === id,
    );
    const groupId: string | null =
      service !== undefined ? service.groupId : id;
    if (groupId !== null) {
      return groupAt(layout, groupId);
    }
    return groupAt(layout, id);
  }
  if (kind === "junction") {
    const junction: ArchitecturePositionedJunction | undefined =
      layout.junctions.find(
        (candidate: ArchitecturePositionedJunction): boolean => candidate.id === id,
      );
    if (junction === undefined) {
      throw new Error(`Expected a junction ${id}`);
    }
    return junction;
  }
  return serviceAt(layout, id);
}

function expectPort(
  layout: ArchitectureLayout,
  edge: ArchitecturePositionedEdge,
  end: "from" | "to",
): void {
  const side: ArchitectureSide = end === "from" ? edge.fromSide : edge.toSide;
  const kind: string = end === "from" ? edge.fromKind : edge.toKind;
  const frame: Frame = anchorFrame(layout, edge, end);
  const point: ArchitecturePoint =
    end === "from" ? edge.points[0] : edge.points[edge.points.length - 1];
  const neighbor: ArchitecturePoint =
    end === "from" ? edge.points[1] : edge.points[edge.points.length - 2];
  const centerX: number = frame.x + frame.width / 2;
  const centerY: number = frame.y + frame.height / 2;

  if (kind === "junction") {
    const reach: number =
      DEFAULT_ARCHITECTURE_METRICS.junctionSize / 2 +
      DEFAULT_ARCHITECTURE_METRICS.junctionClearance;
    switch (side) {
      case "T":
        expect(point.y).toBeCloseTo(centerY - reach, 3);
        break;
      case "B":
        expect(point.y).toBeCloseTo(centerY + reach, 3);
        break;
      case "L":
        expect(point.x).toBeCloseTo(centerX - reach, 3);
        break;
      case "R":
        expect(point.x).toBeCloseTo(centerX + reach, 3);
        break;
    }
  } else {
    switch (side) {
      case "T":
        expect(point.y).toBeCloseTo(frame.y, 3);
        expect(point.x).toBeGreaterThanOrEqual(frame.x - EPSILON);
        expect(point.x).toBeLessThanOrEqual(frame.x + frame.width + EPSILON);
        break;
      case "B":
        expect(point.y).toBeCloseTo(frame.y + frame.height, 3);
        expect(point.x).toBeGreaterThanOrEqual(frame.x - EPSILON);
        expect(point.x).toBeLessThanOrEqual(frame.x + frame.width + EPSILON);
        break;
      case "L":
        expect(point.x).toBeCloseTo(frame.x, 3);
        expect(point.y).toBeGreaterThanOrEqual(frame.y - EPSILON);
        expect(point.y).toBeLessThanOrEqual(frame.y + frame.height + EPSILON);
        break;
      case "R":
        expect(point.x).toBeCloseTo(frame.x + frame.width, 3);
        expect(point.y).toBeGreaterThanOrEqual(frame.y - EPSILON);
        expect(point.y).toBeLessThanOrEqual(frame.y + frame.height + EPSILON);
        break;
    }
  }

  switch (side) {
    case "T":
      expect(neighbor.y).toBeLessThan(point.y);
      break;
    case "B":
      expect(neighbor.y).toBeGreaterThan(point.y);
      break;
    case "L":
      expect(neighbor.x).toBeLessThan(point.x);
      break;
    case "R":
      expect(neighbor.x).toBeGreaterThan(point.x);
      break;
  }
}

const NESTED_SOURCE: string = [
  "architecture-beta",
  "  group outer(cloud)[Outer group]",
  "  group inner(disk)[Inner group] in outer",
  "  service a(server)[Service A] in inner",
  "  service b(database)[Service B] in inner",
  "  service c(disk)[Service C] in outer",
  "  junction j in outer",
  "  service d(internet)[Service D]",
  "  a:R -- L:b",
  "  b:B --> T:c",
  "  c:L <-- R:j",
  "  d:T <--> B:a",
].join("\n");

describe("layoutArchitecture determinism and bounds", () => {
  test("is deterministic for the same document and metrics", () => {
    const first: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    const second: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  test("produces finite, positive bounds on every fixture", () => {
    for (const source of [
      NESTED_SOURCE,
      "architecture-beta",
      "architecture-beta\n  service a(server)[A]\n",
      "architecture-beta\n  group g(cloud)[G]\n  service a(server)[A] in g\n  a:R -- L:a\n",
    ]) {
      expectFinite(layoutOf(source));
    }
  });

  test("renders an empty document on the minimum canvas", () => {
    const layout: ArchitectureLayout = layoutOf("architecture-beta");
    expect(layout.groups).toEqual([]);
    expect(layout.services).toEqual([]);
    expect(layout.junctions).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(layout.width).toBe(DEFAULT_ARCHITECTURE_METRICS.minCanvasWidth);
    expect(layout.height).toBe(DEFAULT_ARCHITECTURE_METRICS.minCanvasHeight);
  });
});

describe("layoutArchitecture containment", () => {
  test("keeps children inside their group and siblings apart", () => {
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    expectContained(layout);
    expect(groupAt(layout, "inner").y).toBeGreaterThanOrEqual(
      groupAt(layout, "outer").y + DEFAULT_ARCHITECTURE_METRICS.groupTitleHeight,
    );
  });

  test("never routes an edge through a group title band", { timeout: 30000 }, () => {
    expectNoTitleBandCrossings(layoutOf(NESTED_SOURCE));
    expectNoTitleBandCrossings(layoutOf(largeFixture()));
  });

  test("keeps the designed clearance between edges and non-endpoint nodes", () => {
    expect(DEFAULT_ARCHITECTURE_METRICS.edgeClearance).toBe(16);
    expectEdgeClearance(
      layoutOf(NESTED_SOURCE),
      DEFAULT_ARCHITECTURE_METRICS.edgeClearance,
    );
  });

  test("separates edges from each other by at least one lane", () => {
    expectEdgeSeparation(
      layoutOf(NESTED_SOURCE),
      DEFAULT_ARCHITECTURE_METRICS.edgeTrackGap,
    );
  });

  test("gives a group a title band above its children", () => {
    const layout: ArchitectureLayout = layoutOf(
      "architecture-beta\n  group g(cloud)[G]\n  service a(server)[A] in g\n",
    );
    const group: ArchitecturePositionedGroup = groupAt(layout, "g");
    const service: ArchitecturePositionedService = serviceAt(layout, "a");
    expect(service.y).toBeGreaterThanOrEqual(
      group.y + DEFAULT_ARCHITECTURE_METRICS.groupTitleHeight,
    );
  });

  test("honours a custom metrics object", () => {
    const metrics: ArchitectureMetrics = {
      ...DEFAULT_ARCHITECTURE_METRICS,
      maxServiceWidth: 180,
      groupPadding: 24,
    };
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE, metrics);
    for (const service of layout.services) {
      expect(service.width).toBeLessThanOrEqual(180 + EPSILON);
    }
    expectContained(layout, metrics);
  });

  test("uses custom metrics as-is instead of widening them", () => {
    const metrics: ArchitectureMetrics = {
      ...DEFAULT_ARCHITECTURE_METRICS,
      groupPadding: 24,
      groupTitleGap: 30,
      groupGap: 40,
      margin: 10,
    };
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE, metrics);
    // The margin is exactly the requested one, not a multiple of it.
    expect(layout.bounds.minX).toBeCloseTo(metrics.margin, 3);
    expect(layout.bounds.minY).toBeCloseTo(metrics.margin, 3);
    for (const group of layout.groups) {
      const children: readonly Frame[] = childrenOfGroup(layout, group);
      const left: number = Math.min(...children.map((child: Frame): number => child.x));
      const top: number = Math.min(...children.map((child: Frame): number => child.y));
      // No retry scaling: padding and title gap stay exactly as requested.
      expect(left - group.x).toBeCloseTo(metrics.groupPadding, 3);
      expect(top - group.y).toBeCloseTo(
        metrics.groupTitleHeight + metrics.groupTitleGap,
        3,
      );
    }
    expectMinimumSeparation(rootChildren(layout), metrics.groupGap);
  });
});

describe("layoutArchitecture spacing", () => {
  test("keeps the designed grid gap between sibling cells inside a group", () => {
    expect(DEFAULT_ARCHITECTURE_METRICS.gridGap).toBe(48);
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    for (const group of layout.groups) {
      expectMinimumSeparation(
        childrenOfGroup(layout, group),
        DEFAULT_ARCHITECTURE_METRICS.gridGap,
      );
    }
  });

  test("keeps the designed group gap between root-level items", () => {
    expect(DEFAULT_ARCHITECTURE_METRICS.groupGap).toBe(64);
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    expectMinimumSeparation(
      rootChildren(layout),
      DEFAULT_ARCHITECTURE_METRICS.groupGap,
    );
  });

  test("lays root items out in one horizontal row, sources first", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  group dev(server)[Dev]",
        "  group prod(cloud)[Prod]",
        "  service browser(internet)[Browser]",
        "  service web(server)[Web] in dev",
        "  service db(database)[Database] in prod",
        "  browser:B -- T:web",
      ].join("\n"),
    );
    const root: readonly Frame[] = rootChildren(layout);
    expect(root.length).toBe(3);
    const first: Frame = root[0];
    for (const frame of root) {
      expect(frame.y).toBeCloseTo(first.y, 3);
    }
    const leftToRight: readonly Frame[] = [...root].sort(
      (a: Frame, b: Frame): number => a.x - b.x,
    );
    expect(leftToRight[0]).toBe(serviceAt(layout, "browser"));
    expectMinimumSeparation(root, DEFAULT_ARCHITECTURE_METRICS.groupGap);
    expectNoTitleBandCrossings(layout);
  });

  test("wraps a very wide root row without overlap", () => {
    const lines: string[] = ["architecture-beta"];
    for (let i: number = 0; i < 30; i += 1) {
      lines.push(`  service s${i}(server)[Service number ${i}]`);
    }
    const layout: ArchitectureLayout = layoutOf(lines.join("\n"));
    const root: readonly Frame[] = rootChildren(layout);
    expect(root.length).toBe(30);
    const rows: ReadonlySet<number> = new Set<number>(
      root.map((frame: Frame): number => Math.round(frame.y)),
    );
    expect(rows.size).toBeGreaterThan(1);
    expectMinimumSeparation(root, DEFAULT_ARCHITECTURE_METRICS.groupGap);
  });

  test("keeps the designed padding between a group frame and its content", () => {
    expect(DEFAULT_ARCHITECTURE_METRICS.groupPadding).toBe(48);
    expect(DEFAULT_ARCHITECTURE_METRICS.groupTitleGap).toBe(56);
    expect(DEFAULT_ARCHITECTURE_METRICS.margin).toBe(32);
    expect(DEFAULT_ARCHITECTURE_METRICS.edgeClearance).toBe(16);
    expect(DEFAULT_ARCHITECTURE_METRICS.edgeTrackGap).toBe(16);
    expect(DEFAULT_ARCHITECTURE_METRICS.stubLength).toBe(16);
    expect(DEFAULT_ARCHITECTURE_METRICS.portSpacing).toBe(16);
    expect(DEFAULT_ARCHITECTURE_METRICS.junctionClearance).toBe(6);
    const metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS;
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    for (const group of layout.groups) {
      for (const child of childrenOfGroup(layout, group)) {
        expect(child.x - group.x).toBeGreaterThanOrEqual(
          metrics.groupPadding - EPSILON,
        );
        expect(group.x + group.width - (child.x + child.width)).toBeGreaterThanOrEqual(
          metrics.groupPadding - EPSILON,
        );
        expect(child.y - group.y).toBeGreaterThanOrEqual(
          metrics.groupTitleHeight - EPSILON,
        );
        expect(
          group.y + group.height - (child.y + child.height),
        ).toBeGreaterThanOrEqual(metrics.groupPadding - EPSILON);
      }
    }
  });

  test("nested groups inherit the same grid gap and padding", () => {
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    const outer: ArchitecturePositionedGroup = groupAt(layout, "outer");
    const inner: ArchitecturePositionedGroup = groupAt(layout, "inner");
    expect(inner.x - outer.x).toBeGreaterThanOrEqual(
      DEFAULT_ARCHITECTURE_METRICS.groupPadding - EPSILON,
    );
    expectMinimumSeparation(
      childrenOfGroup(layout, outer),
      DEFAULT_ARCHITECTURE_METRICS.gridGap,
    );
  });
});

describe("layoutArchitecture ports and paths", () => {
  test("puts every edge end on its declared port side, with an outward stub", () => {
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    expect(layout.edges.length).toBeGreaterThanOrEqual(4);
    for (const edge of layout.edges) {
      expectPort(layout, edge, "from");
      expectPort(layout, edge, "to");
    }
  });

  test("routes every edge orthogonally", () => {
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    for (const edge of layout.edges) {
      expectOrthogonal(edge);
    }
  });

  test("keeps arrow flags from the source operator", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  service a(server)[A]",
        "  service b(server)[B]",
        "  a:R -- L:b",
        "  a:R --> L:b",
        "  a:R <-- L:b",
        "  a:R <--> L:b",
      ].join("\n"),
    );
    expect(edgeAt(layout, 0).startArrow).toBe(false);
    expect(edgeAt(layout, 0).endArrow).toBe(false);
    expect(edgeAt(layout, 1).startArrow).toBe(false);
    expect(edgeAt(layout, 1).endArrow).toBe(true);
    expect(edgeAt(layout, 2).startArrow).toBe(true);
    expect(edgeAt(layout, 2).endArrow).toBe(false);
    expect(edgeAt(layout, 3).startArrow).toBe(true);
    expect(edgeAt(layout, 3).endArrow).toBe(true);
  });

  test("gives a self edge a finite loop", () => {
    const layout: ArchitectureLayout = layoutOf(
      "architecture-beta\n  service a(server)[A]\n  a:R -- R:a\n",
    );
    const edge: ArchitecturePositionedEdge = edgeAt(layout, 0);
    expect(edge.points.length).toBeGreaterThanOrEqual(2);
    expectOrthogonal(edge);
    expect(edge.path).not.toContain("NaN");
  });

  test("gives parallel edges distinct ports and paths", () => {
    const layout: ArchitectureLayout = layoutOf(
      "architecture-beta\n  service a(server)[A]\n  service b(server)[B]\n  a:R -- L:b\n  a:R -- L:b\n",
    );
    const first: ArchitecturePositionedEdge = edgeAt(layout, 0);
    const second: ArchitecturePositionedEdge = edgeAt(layout, 1);
    expect(first.points[0]).not.toEqual(second.points[0]);
    expect(first.path).not.toBe(second.path);
    expectOrthogonal(first);
    expectOrthogonal(second);
  });

  test("anchors a {group} endpoint on the group boundary", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  group g(cloud)[G]",
        "  service a(server)[A] in g",
        "  service b(server)[B] in g",
        "  a{group}:R -- L:b{group}",
      ].join("\n"),
    );
    const edge: ArchitecturePositionedEdge = edgeAt(layout, 0);
    expect(edge.fromKind).toBe("group");
    expect(edge.toKind).toBe("group");
    expect(edge.points[0].x).toBeCloseTo(
      groupAt(layout, "g").x + groupAt(layout, "g").width,
      3,
    );
    expect(edge.points[edge.points.length - 1].x).toBeCloseTo(
      groupAt(layout, "g").x,
      3,
    );
  });

  test("infers a side when the source omits it", () => {
    const layout: ArchitectureLayout = layoutOf(
      "architecture-beta\n  service a(server)[A]\n  service b(server)[B]\n  a -- b\n",
    );
    const edge: ArchitecturePositionedEdge = edgeAt(layout, 0);
    // Root children sit in one row, so the facing sides are right and left.
    expect(edge.fromSide).toBe("R");
    expect(edge.toSide).toBe("L");
    expectOrthogonal(edge);
  });
});

describe("layoutArchitecture ordering", () => {
  test("orders siblings from port relations", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  group g(cloud)[G]",
        "  service a(server)[A] in g",
        "  service b(server)[B] in g",
        "  service c(server)[C] in g",
        "  service d(server)[D] in g",
        "  a:R -- L:b",
      ].join("\n"),
    );
    // Four children make a 2 x 2 portrait grid, so a and b share the first row.
    expect(serviceAt(layout, "a").y).toBeCloseTo(serviceAt(layout, "b").y, 3);
    expect(serviceAt(layout, "a").x).toBeLessThan(serviceAt(layout, "b").x);
  });

  test("keeps align row members on one row when the portrait grid allows it", () => {
    const lines: string[] = ["architecture-beta", "  group g(cloud)[G]"];
    for (const id of ["a", "b", "c", "d", "e", "f"]) {
      lines.push(`  service ${id}(server)[Service ${id}] in g`);
    }
    lines.push("  align row a b");
    const layout: ArchitectureLayout = layoutOf(lines.join("\n"));
    expect(serviceAt(layout, "a").y).toBeCloseTo(serviceAt(layout, "b").y, 3);
  });

  test("puts align column members in one column", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  group g(cloud)[G]",
        "  service a(server)[A] in g",
        "  service b(server)[B] in g",
        "  service c(server)[C] in g",
        "  service d(server)[D] in g",
        "  service e(server)[E] in g",
        "  service f(server)[F] in g",
        "  align column a b c",
      ].join("\n"),
    );
    expect(serviceAt(layout, "a").x).toBeCloseTo(serviceAt(layout, "b").x, 3);
    expect(serviceAt(layout, "b").x).toBeCloseTo(serviceAt(layout, "c").x, 3);
  });
});

describe("layoutArchitecture sizing", () => {
  test("orients every group grid to portrait: columns <= rows", () => {
    const cases: readonly (readonly [number, GridShape])[] = [
      [3, { columns: 2, rows: 2 }],
      [5, { columns: 2, rows: 3 }],
      [10, { columns: 3, rows: 4 }],
    ];
    for (const [count, expected] of cases) {
      const lines: string[] = ["architecture-beta", "  group g(cloud)[G]"];
      for (let i: number = 0; i < count; i += 1) {
        lines.push(`  service s${i}(server)[Service ${i}] in g`);
      }
      const layout: ArchitectureLayout = layoutOf(lines.join("\n"));
      const grid: GridShape = groupGrid(layout, "g");
      expect(grid.columns).toBeLessThanOrEqual(grid.rows);
      expect(grid).toEqual(expected);
    }
  });

  test("transposes a hinted wide grid instead of only shrinking it", () => {
    const lines: string[] = ["architecture-beta", "  group g(cloud)[G]"];
    for (let i: number = 0; i < 10; i += 1) {
      lines.push(`  service s${i}(server)[Service ${i}] in g`);
    }
    lines.push("  align row s0 s1 s2 s3 s4");
    const layout: ArchitectureLayout = layoutOf(lines.join("\n"));
    // Initial 5 x 2 (the row hint), transposed to 2 x 5.
    expect(groupGrid(layout, "g")).toEqual({ columns: 2, rows: 5 });
  });

  test("wraps a long label and never exceeds the maximum card width", () => {
    const layout: ArchitectureLayout = layoutOf(
      "architecture-beta\n  service a(server)[A very long service label that must wrap across several lines in the card]\n",
    );
    const service: ArchitecturePositionedService = serviceAt(layout, "a");
    expect(service.width).toBeLessThanOrEqual(
      DEFAULT_ARCHITECTURE_METRICS.maxServiceWidth,
    );
    expect(service.width).toBeGreaterThanOrEqual(
      DEFAULT_ARCHITECTURE_METRICS.minServiceWidth,
    );
    expect(service.lines.length).toBeGreaterThan(1);
    expect(service.height).toBeGreaterThan(
      DEFAULT_ARCHITECTURE_METRICS.minServiceHeight,
    );
  });

  test("resolves the six icon kinds, including the unknown fallback", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  service a(cloud)[A]",
        "  service b(database)[B]",
        "  service c(disk)[C]",
        "  service d(internet)[D]",
        "  service e(server)[E]",
        "  service f(widget)[F]",
        "  service g[G]",
      ].join("\n"),
    );
    expect(serviceAt(layout, "a").icon).toBe("cloud");
    expect(serviceAt(layout, "b").icon).toBe("database");
    expect(serviceAt(layout, "c").icon).toBe("disk");
    expect(serviceAt(layout, "d").icon).toBe("internet");
    expect(serviceAt(layout, "e").icon).toBe("server");
    expect(serviceAt(layout, "f").icon).toBe("unknown");
    expect(serviceAt(layout, "g").icon).toBeNull();
  });
});

/** A synthetic source at the scale of the local system-topology diagram. */
function largeFixture(): string {
  const lines: string[] = [
    "architecture-beta",
    "  group dev(server)[Local development]",
    "  group shared(database)[Shared code and configuration]",
    "  group prod(cloud)[Production]",
  ];
  const dev: string[] = [];
  const shared: string[] = [];
  const prod: string[] = [];
  const root: string[] = [];
  for (let i: number = 0; i < 10; i += 1) {
    const id: string = `dev${i}`;
    dev.push(id);
    lines.push(`  service ${id}(server)[Development service ${i} with a longer label] in dev`);
  }
  for (let i: number = 0; i < 3; i += 1) {
    const id: string = `shared${i}`;
    shared.push(id);
    lines.push(`  service ${id}(disk)[Shared item ${i}] in shared`);
  }
  for (let i: number = 0; i < 5; i += 1) {
    const id: string = `prod${i}`;
    prod.push(id);
    lines.push(`  service ${id}(cloud)[Production item ${i}] in prod`);
  }
  for (let i: number = 0; i < 2; i += 1) {
    const id: string = `root${i}`;
    root.push(id);
    lines.push(`  service ${id}(internet)[Root service ${i}]`);
  }
  lines.push("  junction hub in dev");

  const portPairs: readonly (readonly [string, string, string])[] = [
    ["R", "--", "L"],
    ["B", "--", "T"],
    ["L", "--", "R"],
    ["T", "--", "B"],
    ["R", "-->", "L"],
    ["B", "<--", "T"],
    ["L", "<-->", "R"],
  ];
  const all: readonly string[] = [...dev, ...shared, ...prod, ...root, "hub"];
  for (let i: number = 0; i < 29; i += 1) {
    const from: string = all[i % all.length];
    const to: string = all[(i * 7 + 3) % all.length];
    const pair: readonly [string, string, string] = portPairs[i % portPairs.length];
    lines.push(`  ${from}:${pair[0]} ${pair[1]} ${pair[2]}:${to}`);
  }
  lines.push(
    `  align row ${dev.slice(0, 5).join(" ")}`,
    `  align row ${shared.join(" ")}`,
    `  align column ${dev.slice(0, 3).join(" ")}`,
  );
  return lines.join("\n");
}

/**
 * A dense 3-group fixture with `edgeCount` cross-group edges. At 12 edges it
 * reaches a lane-clean result while still driving the pairwise rip-up repair
 * through both failed candidate orders, which is the path that used to
 * double-release lane occupancy.
 */
function repairFixture(edgeCount: number, multiplier: number = 7, offset: number = 3): string {
  const lines: string[] = [
    "architecture-beta",
    "  group dev(server)[Local development]",
    "  group shared(database)[Shared code and configuration]",
    "  group prod(cloud)[Production]",
  ];
  const ids: string[] = [];
  for (let i: number = 0; i < 10; i += 1) {
    ids.push(`dev${i}`);
    lines.push(`  service dev${i}(server)[Development service ${i} with a longer label] in dev`);
  }
  for (let i: number = 0; i < 3; i += 1) {
    ids.push(`shared${i}`);
    lines.push(`  service shared${i}(disk)[Shared item ${i}] in shared`);
  }
  for (let i: number = 0; i < 5; i += 1) {
    ids.push(`prod${i}`);
    lines.push(`  service prod${i}(cloud)[Production item ${i}] in prod`);
  }
  for (let i: number = 0; i < 2; i += 1) {
    ids.push(`root${i}`);
    lines.push(`  service root${i}(internet)[Root service ${i}]`);
  }
  lines.push("  junction hub in dev");
  const all: readonly string[] = [...ids, "hub"];
  const portPairs: readonly (readonly [string, string, string])[] = [
    ["R", "--", "L"],
    ["B", "--", "T"],
    ["L", "--", "R"],
    ["T", "--", "B"],
    ["R", "-->", "L"],
    ["B", "<--", "T"],
    ["L", "<-->", "R"],
  ];
  for (let i: number = 0; i < edgeCount; i += 1) {
    const from: string = all[i % all.length];
    const to: string = all[(i * multiplier + offset) % all.length];
    const pair: readonly [string, string, string] = portPairs[i % portPairs.length];
    lines.push(`  ${from}:${pair[0]} ${pair[1]} ${pair[2]}:${to}`);
  }
  lines.push(
    `  align row ${ids.slice(0, 5).join(" ")}`,
    `  align row ${ids.slice(10, 13).join(" ")}`,
    `  align column ${ids.slice(0, 3).join(" ")}`,
  );
  return lines.join("\n");
}

describe("layoutArchitecture at system-topology scale", () => {
  test("lays out 3 groups, 20 services, and 29 edges with every invariant", { timeout: 30000 }, () => {
    const layout: ArchitectureLayout = layoutOf(largeFixture());
    expect(layout.groups).toHaveLength(3);
    expect(layout.services).toHaveLength(20);
    expect(layout.junctions).toHaveLength(1);
    expect(layout.edges).toHaveLength(29);
    expectFinite(layout);
    expectContained(layout);
    for (const edge of layout.edges) {
      expectOrthogonal(edge);
      expectPort(layout, edge, "from");
      expectPort(layout, edge, "to");
    }
  });
});

describe("layoutArchitecture lane repair", () => {
  /*
   * `repairFixture(11, 7, 1)` drives the pairwise rip-up repair with both
   * candidate orders of a pair failing. Releasing an edge twice there used to
   * decrement lane occupancy twice, and restoring the best assignment left the
   * occupancy arrays describing the wrong routes. The audit makes both
   * failures visible: occupancy must always agree with the routed edges.
   */
  test("keeps lane bookkeeping consistent through pairwise repair", { timeout: 30000 }, () => {
    const source: string = repairFixture(11, 7, 1);
    const result: ArchitectureParseResult = parseMermaidArchitecture(source);
    if (result.document === null) {
      throw new Error("repair fixture did not parse");
    }
    const audit: ArchitectureRoutingAudit = auditArchitectureRouting(
      result.document,
    );
    // The fixture drives both candidate orders of a pair into failure.
    expect(audit.pairRepairRounds).toBeGreaterThan(0);
    expect(audit.failedPairOrders).toBeGreaterThan(0);
    // Released edges are never decremented twice, and restoring the best
    // assignment rebuilds the occupancy from the routes it restored.
    expect(audit.negativeOccupancy).toBe(0);
    expect(audit.occupancyMismatch).toBe(0);

    const layout: ArchitectureLayout = layoutOf(source);
    expectFinite(layout);
    expectContained(layout);
    for (const edge of layout.edges) {
      expectOrthogonal(edge);
      expectPort(layout, edge, "from");
      expectPort(layout, edge, "to");
    }
    // No shared mutable lane state: a second run is identical.
    expect(JSON.stringify(layoutOf(source))).toBe(JSON.stringify(layout));
  });
});

const CROSSING_SOURCE: string = [
  "architecture-beta",
  "  group g(cloud)[G]",
  "  service a(server)[A service with a long wrapping label] in g",
  "  junction j in g",
  "  service b(server)[B service with a long wrapping label] in g",
  "  service c(server)[C] in g",
  "  service d(server)[D] in g",
  "  service e(server)[E] in g",
  "  service f(server)[F] in g",
  "  service h(server)[H] in g",
  "  service i(server)[I] in g",
  "  service k(server)[K] in g",
  "  align row a j b",
  "  a:R -- L:b",
  "  j:B -- T:c",
].join("\n");

describe("architecture crossing hops", () => {
  test("bridges a perpendicular crossing on the horizontal segment", () => {
    const hops: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(200, 100)],
      [pointAt(100, 0), pointAt(100, 200)],
    ]);
    expect(hops[0]).toHaveLength(1);
    expect(hops[0][0]).toMatchObject({
      axis: "horizontal",
      x: 100,
      y: 100,
      segment: 0,
    });
    expect(hops[1]).toHaveLength(0);
  });

  test("falls back to the vertical segment when the horizontal run is too short", () => {
    const hops: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(20, 100)],
      [pointAt(10, 0), pointAt(10, 200)],
    ]);
    expect(hops[0]).toHaveLength(0);
    expect(hops[1]).toHaveLength(1);
    expect(hops[1][0]).toMatchObject({ axis: "vertical", x: 10, y: 100 });
  });

  test("merges close crossings on one segment into one bridge", () => {
    const hops: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(200, 100)],
      [pointAt(100, 0), pointAt(100, 200)],
      [pointAt(110, 0), pointAt(110, 200)],
    ]);
    expect(hops[0]).toHaveLength(1);
    expect(hops[0][0].x).toBeCloseTo(105, 3);
  });

  test("hops only one line when several edges meet at one point", () => {
    const hops: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(200, 100)],
      [pointAt(100, 0), pointAt(100, 200)],
      [pointAt(100, -100), pointAt(100, 50)],
    ]);
    expect(hops.flat()).toHaveLength(1);
  });

  test("never hops at endpoints, corners, or collinear overlaps", () => {
    const nearEnd: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(200, 100)],
      [pointAt(5, 50), pointAt(5, 150)],
    ]);
    expect(nearEnd.flat()).toHaveLength(0);

    const atCorner: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(100, 100), pointAt(100, 200)],
      [pointAt(100, 0), pointAt(100, 300)],
    ]);
    expect(atCorner.flat()).toHaveLength(0);

    const collinear: readonly (readonly ArchitectureHop[])[] = computeArchitectureHops([
      [pointAt(0, 100), pointAt(200, 100)],
      [pointAt(50, 100), pointAt(150, 100)],
    ]);
    expect(collinear.flat()).toHaveLength(0);
  });

  test("is deterministic", () => {
    const polylines: readonly (readonly ArchitecturePoint[])[] = [
      [pointAt(0, 100), pointAt(200, 100)],
      [pointAt(100, 0), pointAt(100, 200)],
    ];
    expect(computeArchitectureHops(polylines)).toEqual(
      computeArchitectureHops(polylines),
    );
  });

  test("routes a hop where two edges cross and still ends at the ports", () => {
    const layout: ArchitectureLayout = layoutOf(CROSSING_SOURCE);
    const hopped: ArchitecturePositionedEdge = firstHoppedEdge(layout);
    const hop: ArchitectureHop | undefined = hopped.hops?.[0];
    expect(hop?.axis).toBe("horizontal");
    expect(hop?.radius).toBeGreaterThanOrEqual(2.5);
    expect(hop?.radius).toBeLessThanOrEqual(
      DEFAULT_ARCHITECTURE_METRICS.edgeHopRadius,
    );
    expect(hopped.path).toMatch(/A [\d.]+ [\d.]+ 0 0 [01] /);
    expectNoTitleBandCrossings(layout);
    for (const edge of layout.edges) {
      expectPort(layout, edge, "from");
      expectPort(layout, edge, "to");
    }
  });

  test("bulges to the same visual side on reverse-travel segments", () => {
    const forward: ArchitectureLayout = layoutOf(CROSSING_SOURCE);
    const reverse: ArchitectureLayout = layoutOf(
      CROSSING_SOURCE.replace("a:R -- L:b", "b:L -- R:a"),
    );
    expect(arcSweeps(firstHoppedEdge(forward))[0]).toBe(1);
    expect(arcSweeps(firstHoppedEdge(reverse))[0]).toBe(0);
  });
});

describe("layoutArchitecture on the local system-topology source", () => {
  const localSource: string = "../docs/diagrams/mermaid/src/system-topology.mmd";
  const hasLocalSource: boolean = existsSync(localSource);

  test.skipIf(!hasLocalSource)(
    "lays out the real converted architecture source cleanly",
    { timeout: 30000 },
    () => {
      const result: ArchitectureParseResult = parseMermaidArchitecture(
        readFileSync(localSource, "utf8"),
      );
      expect(result.document).not.toBeNull();
      const document: ArchitectureDocument | null = result.document;
      if (document === null) {
        return;
      }
      const startedAt: number = performance.now();
      const layout: ArchitectureLayout = layoutArchitecture(document);
      const elapsed: number = performance.now() - startedAt;
      /*
       * Timing guard, generously above the measured runtime so a loaded CI
       * machine does not flake: the compact layout is budget-bound work, not a
       * retry loop, so a real regression (seconds) still trips this.
       */
      expect(elapsed).toBeLessThan(1500);
      expect(layout.groups.length).toBeGreaterThan(0);
      expect(layout.services.length).toBeGreaterThan(0);
      expect(layout.edges.length).toBeGreaterThan(0);
      expectFinite(layout);
      expectContained(layout);
      for (const group of layout.groups) {
        expectMinimumSeparation(
          childrenOfGroup(layout, group),
          DEFAULT_ARCHITECTURE_METRICS.gridGap,
        );
      }
      expectMinimumSeparation(
        rootChildren(layout),
        DEFAULT_ARCHITECTURE_METRICS.groupGap,
      );
      expectNoTitleBandCrossings(layout);
      expectEdgeClearance(layout, DEFAULT_ARCHITECTURE_METRICS.edgeClearance);
      expectGroupBorderClearance(
        layout,
        DEFAULT_ARCHITECTURE_METRICS.edgeClearance,
      );
      expectEdgeSeparation(layout, DEFAULT_ARCHITECTURE_METRICS.edgeTrackGap);
      // Compact canvas: no global 1.5x widening pass.
      expect(layout.width).toBeLessThan(3100);
      expect(layout.height).toBeLessThan(1000);
      // One horizontal root row in the designed left-to-right order.
      const browser: ArchitecturePositionedService = serviceAt(layout, "browser");
      const dev: ArchitecturePositionedGroup = groupAt(layout, "dev");
      const shared: ArchitecturePositionedGroup = groupAt(layout, "shared");
      const prod: ArchitecturePositionedGroup = groupAt(layout, "prod");
      const deploy: ArchitecturePositionedService = serviceAt(
        layout,
        "diagramDeploy",
      );
      for (const frame of [dev, shared, prod, deploy]) {
        expect(frame.y).toBeCloseTo(browser.y, 3);
      }
      expect(browser.x).toBeLessThan(dev.x);
      expect(dev.x).toBeLessThan(shared.x);
      expect(shared.x).toBeLessThan(prod.x);
      expect(prod.x).toBeLessThan(deploy.x);
      const shapes: Readonly<Record<string, GridShape>> = {
        dev: { columns: 2, rows: 5 },
        shared: { columns: 2, rows: 2 },
        prod: { columns: 2, rows: 3 },
      };
      for (const group of layout.groups) {
        const grid: GridShape = groupGrid(layout, group.id);
        expect(grid.columns).toBeLessThanOrEqual(grid.rows);
        expect(grid).toEqual(shapes[group.id]);
      }
      const hopCount: number = layout.edges.reduce(
        (total: number, edge: ArchitecturePositionedEdge): number =>
          total + (edge.hops?.length ?? 0),
        0,
      );
      expect(hopCount).toBeGreaterThan(0);
      for (const edge of layout.edges) {
        expectOrthogonal(edge);
      }
      // Every declared id is placed.
      const declared: readonly string[] = [
        ...document.groups.map((group: ArchitectureGroup): string => group.id),
        ...document.services.map((service: ArchitectureService): string => service.id),
        ...document.junctions.map((junction: ArchitectureJunction): string => junction.id),
      ];
      const placed: ReadonlySet<string> = new Set<string>([
        ...layout.groups.map((group: ArchitecturePositionedGroup): string => group.id),
        ...layout.services.map((service: ArchitecturePositionedService): string => service.id),
        ...layout.junctions.map((junction: ArchitecturePositionedJunction): string => junction.id),
      ]);
      for (const id of declared) {
        expect(placed.has(id)).toBe(true);
      }
      for (const edge of document.edges) {
        expect(
          layout.edges.some(
            (candidate: ArchitecturePositionedEdge): boolean =>
              candidate.from === edge.from.id && candidate.to === edge.to.id,
          ),
        ).toBe(true);
      }
    },
  );
});

