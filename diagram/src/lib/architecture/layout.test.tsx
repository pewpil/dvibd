import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { layoutArchitecture } from "./layout";
import { DEFAULT_ARCHITECTURE_METRICS } from "./metrics";
import { parseMermaidArchitecture } from "./parse-mermaid";
import type {
  ArchitectureDocument,
  ArchitectureGroup,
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
    expect(DEFAULT_ARCHITECTURE_METRICS.groupGap).toBe(48);
    const layout: ArchitectureLayout = layoutOf(NESTED_SOURCE);
    expectMinimumSeparation(
      rootChildren(layout),
      DEFAULT_ARCHITECTURE_METRICS.groupGap,
    );
  });

  test("keeps the designed padding between a group frame and its content", () => {
    expect(DEFAULT_ARCHITECTURE_METRICS.groupPadding).toBe(20);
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
    // Root children stack vertically, so the facing sides are bottom and top.
    expect(edge.fromSide).toBe("B");
    expect(edge.toSide).toBe("T");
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
        "  a:R -- L:b",
      ].join("\n"),
    );
    expect(serviceAt(layout, "a").x).toBeLessThan(serviceAt(layout, "b").x);
  });

  test("puts align row members on one row", () => {
    const layout: ArchitectureLayout = layoutOf(
      "architecture-beta\n  service a(server)[A]\n  service b(server)[B]\n  service c(server)[C]\n  align row a b c\n",
    );
    expect(serviceAt(layout, "a").y).toBeCloseTo(serviceAt(layout, "b").y, 3);
    expect(serviceAt(layout, "b").y).toBeCloseTo(serviceAt(layout, "c").y, 3);
  });

  test("puts align column members in one column", () => {
    const layout: ArchitectureLayout = layoutOf(
      [
        "architecture-beta",
        "  service a(server)[A]",
        "  service b(server)[B]",
        "  service c(server)[C]",
        "  service d(server)[D]",
        "  service e(server)[E]",
        "  service f(server)[F]",
        "  align column a b c",
      ].join("\n"),
    );
    expect(serviceAt(layout, "a").x).toBeCloseTo(serviceAt(layout, "b").x, 3);
    expect(serviceAt(layout, "b").x).toBeCloseTo(serviceAt(layout, "c").x, 3);
  });
});

describe("layoutArchitecture sizing", () => {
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

describe("layoutArchitecture at system-topology scale", () => {
  test("lays out 3 groups, 20 services, and 29 edges with every invariant", () => {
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

describe("layoutArchitecture on the local system-topology source", () => {
  const localSource: string = "../docs/diagrams/mermaid/src/system-topology.mmd";
  const hasLocalSource: boolean = existsSync(localSource);

  test.skipIf(!hasLocalSource)(
    "lays out the real converted architecture source cleanly",
    () => {
      const result: ArchitectureParseResult = parseMermaidArchitecture(
        readFileSync(localSource, "utf8"),
      );
      expect(result.document).not.toBeNull();
      const document: ArchitectureDocument | null = result.document;
      if (document === null) {
        return;
      }
      const layout: ArchitectureLayout = layoutArchitecture(document);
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
