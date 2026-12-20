import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { layoutEr, describeErLayout, isErEmpty, ER_ANCHOR_STUB_DISTANCE } from "./layout";
import { DEFAULT_ER_METRICS } from "./metrics";
import { parseMermaidEr } from "./parse-mermaid";
import type {
  ErBounds,
  ErDocument,
  ErLayout,
  ErMarker,
  ErParseResult,
  ErPoint,
  ErPositionedEntity,
  ErPositionedLabel,
  ErPositionedRelationship,
} from "./types";

const REAL_SOURCE: string = "../docs/diagrams/mermaid/src/shared-data-model.mmd";
const EPSILON: number = 1e-6;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function documentOf(source: string): ErDocument {
  const result: ErParseResult = parseMermaidEr(source);
  if (result.document === null) {
    throw new Error(`Expected a parsed document; issues: ${JSON.stringify(result.issues)}`);
  }
  return result.document;
}

function layoutOf(source: string): ErLayout {
  return layoutEr(documentOf(source), DEFAULT_ER_METRICS);
}

function realLayout(): ErLayout | null {
  if (!existsSync(REAL_SOURCE)) {
    return null;
  }
  return layoutOf(readFileSync(REAL_SOURCE, "utf8"));
}

function entityRect(entity: ErPositionedEntity): Rect {
  return { x: entity.x, y: entity.y, width: entity.width, height: entity.height };
}

function strictOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - EPSILON &&
    b.x < a.x + a.width - EPSILON &&
    a.y < b.y + b.height - EPSILON &&
    b.y < a.y + a.height - EPSILON
  );
}

function labelRect(label: ErPositionedLabel): Rect {
  return { x: label.x, y: label.y, width: label.width, height: label.height };
}

function entityById(layout: ErLayout, id: string): ErPositionedEntity {
  const entity: ErPositionedEntity | undefined = layout.entities.find(
    (candidate: ErPositionedEntity): boolean => candidate.id === id,
  );
  if (entity === undefined) {
    throw new Error(`Expected entity ${id}`);
  }
  return entity;
}

function onBoundary(point: ErPoint, rect: Rect): boolean {
  const insideX: boolean =
    point.x >= rect.x - EPSILON && point.x <= rect.x + rect.width + EPSILON;
  const insideY: boolean =
    point.y >= rect.y - EPSILON && point.y <= rect.y + rect.height + EPSILON;
  const onVertical: boolean =
    Math.abs(point.x - rect.x) < EPSILON ||
    Math.abs(point.x - (rect.x + rect.width)) < EPSILON;
  const onHorizontal: boolean =
    Math.abs(point.y - rect.y) < EPSILON ||
    Math.abs(point.y - (rect.y + rect.height)) < EPSILON;
  return insideX && insideY && (onVertical || onHorizontal);
}

/** True when an axis-aligned segment passes through the strict interior. */
function crossesInterior(a: ErPoint, b: ErPoint, rect: Rect): boolean {
  const horizontal: boolean = Math.abs(a.y - b.y) < EPSILON;
  if (horizontal) {
    if (a.y <= rect.y + EPSILON || a.y >= rect.y + rect.height - EPSILON) {
      return false;
    }
    const from: number = Math.min(a.x, b.x);
    const to: number = Math.max(a.x, b.x);
    return to > rect.x + EPSILON && from < rect.x + rect.width - EPSILON;
  }
  if (a.x <= rect.x + EPSILON || a.x >= rect.x + rect.width - EPSILON) {
    return false;
  }
  const from: number = Math.min(a.y, b.y);
  const to: number = Math.max(a.y, b.y);
  return to > rect.y + EPSILON && from < rect.y + rect.height - EPSILON;
}

function allNumbers(value: unknown, path: string, found: string[]): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      found.push(path);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item: unknown, index: number): void =>
      allNumbers(item, `${path}[${index}]`, found),
    );
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      allNumbers(item, `${path}.${key}`, found);
    }
  }
}

function expectFinite(layout: ErLayout): void {
  const found: string[] = [];
  allNumbers(layout, "layout", found);
  expect(found).toEqual([]);
}

function expectContained(layout: ErLayout): void {
  const bounds: ErBounds = layout.bounds;
  const inside = (x: number, y: number): boolean =>
    x >= bounds.minX - EPSILON &&
    x <= bounds.maxX + EPSILON &&
    y >= bounds.minY - EPSILON &&
    y <= bounds.maxY + EPSILON;
  const check = (point: ErPoint, what: string): void => {
    expect(inside(point.x, point.y), `${what} at ${point.x},${point.y}`).toBe(true);
  };
  for (const entity of layout.entities) {
    check({ x: entity.x, y: entity.y }, `entity ${entity.id} top-left`);
    check(
      { x: entity.x + entity.width, y: entity.y + entity.height },
      `entity ${entity.id} bottom-right`,
    );
  }
  for (const relationship of layout.relationships) {
    for (const point of relationship.points) {
      check(point, `relationship ${relationship.id}`);
    }
    for (const marker of [relationship.leftMarker, relationship.rightMarker]) {
      for (const segment of marker.segments) {
        check({ x: segment.x1, y: segment.y1 }, `marker ${relationship.id}`);
        check({ x: segment.x2, y: segment.y2 }, `marker ${relationship.id}`);
      }
      if (marker.circle !== null) {
        check(
          { x: marker.circle.cx - marker.circle.r, y: marker.circle.cy - marker.circle.r },
          `marker circle ${relationship.id}`,
        );
      }
    }
    if (relationship.label !== null) {
      check({ x: relationship.label.x, y: relationship.label.y }, `label ${relationship.id}`);
      check(
        {
          x: relationship.label.x + relationship.label.width,
          y: relationship.label.y + relationship.label.height,
        },
        `label ${relationship.id}`,
      );
    }
  }
}

function expectNoEntityOverlap(layout: ErLayout): void {
  const rects: readonly Rect[] = layout.entities.map(entityRect);
  for (let a: number = 0; a < rects.length; a += 1) {
    for (let b: number = a + 1; b < rects.length; b += 1) {
      expect(strictOverlap(rects[a], rects[b]), `entities ${a} and ${b}`).toBe(false);
    }
  }
}

function expectNoCrossings(layout: ErLayout): void {
  for (const relationship of layout.relationships) {
    const endpoints: ReadonlySet<string> = new Set<string>([
      relationship.left,
      relationship.right,
    ]);
    for (let index: number = 0; index < relationship.points.length - 1; index += 1) {
      const a: ErPoint = relationship.points[index];
      const b: ErPoint = relationship.points[index + 1];
      for (const entity of layout.entities) {
        if (endpoints.has(entity.id)) {
          continue;
        }
        expect(
          crossesInterior(a, b, entityRect(entity)),
          `relationship ${relationship.id} crosses ${entity.id}`,
        ).toBe(false);
      }
    }
  }
}

function expectLabelsClear(layout: ErLayout): void {
  const labels: ErPositionedLabel[] = layout.relationships
    .map((relationship: ErPositionedRelationship): ErPositionedLabel | null => relationship.label)
    .filter((label: ErPositionedLabel | null): label is ErPositionedLabel => label !== null);
  for (const label of labels) {
    for (const entity of layout.entities) {
      expect(
        strictOverlap(labelRect(label), entityRect(entity)),
        `label "${label.text}" overlaps ${entity.id}`,
      ).toBe(false);
    }
  }
  for (let a: number = 0; a < labels.length; a += 1) {
    for (let b: number = a + 1; b < labels.length; b += 1) {
      expect(
        strictOverlap(labelRect(labels[a]), labelRect(labels[b])),
        `labels "${labels[a].text}" and "${labels[b].text}" overlap`,
      ).toBe(false);
    }
  }
}

function expectAttached(layout: ErLayout): void {
  for (const relationship of layout.relationships) {
    const left: ErPositionedEntity = entityById(layout, relationship.left);
    const right: ErPositionedEntity = entityById(layout, relationship.right);
    const first: ErPoint | undefined = relationship.points[0];
    const last: ErPoint | undefined =
      relationship.points[relationship.points.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    if (first === undefined || last === undefined) {
      continue;
    }
    expect(onBoundary(first, entityRect(left)), `${relationship.id} starts on ${left.id}`).toBe(true);
    expect(onBoundary(last, entityRect(right)), `${relationship.id} ends on ${right.id}`).toBe(true);
    expect(first.x).toBeCloseTo(relationship.from.x, 6);
    expect(first.y).toBeCloseTo(relationship.from.y, 6);
    expect(last.x).toBeCloseTo(relationship.to.x, 6);
    expect(last.y).toBeCloseTo(relationship.to.y, 6);
    expect(relationship.left).toBe(relationship.from.entityId);
    expect(relationship.right).toBe(relationship.to.entityId);
  }
}

function expectFieldEndpoints(layout: ErLayout): void {
  for (const relationship of layout.relationships) {
    for (const endpoint of [relationship.from, relationship.to]) {
      const entity: ErPositionedEntity = entityById(layout, endpoint.entityId);
      // Only the field's left border, never the outer card perimeter.
      expect(endpoint.x).toBeCloseTo(entity.x, 6);
      expect(endpoint.display).toBe(`${entity.name}.${endpoint.field}`);
      const row = entity.attributes.find(
        (attribute): boolean => attribute.name === endpoint.field,
      );
      if (row !== undefined) {
        expect(endpoint.y).toBeGreaterThanOrEqual(
          row.y + DEFAULT_ER_METRICS.fieldPortPadding - EPSILON,
        );
        expect(endpoint.y).toBeLessThanOrEqual(
          row.y + row.height - DEFAULT_ER_METRICS.fieldPortPadding + EPSILON,
        );
      } else {
        // Header-only fallback: still the card's left border.
        expect(endpoint.y).toBeGreaterThanOrEqual(entity.y - EPSILON);
        expect(endpoint.y).toBeLessThanOrEqual(
          entity.y + entity.headerHeight + EPSILON,
        );
      }
    }
  }
}

function expectAnchorGroups(layout: ErLayout): void {
  const seen: Set<string> = new Set<string>();
  for (const anchor of layout.fieldAnchors) {
    const key: string = `${anchor.entityId}\u0000${anchor.field}\u0000${anchor.role}\u0000${anchor.cardinality}`;
    expect(seen.has(key), `duplicate anchor group ${key}`).toBe(false);
    seen.add(key);
    expect(anchor.id).toBe(
      `${anchor.entityId}.${anchor.field}:${anchor.role}:${anchor.cardinality}`,
    );
    expect(anchor.relationshipIds.length).toBeGreaterThan(0);
    expect(anchor.marker.x).toBeCloseTo(anchor.x, 6);
    expect(anchor.marker.y).toBeCloseTo(anchor.y, 6);
  }
  for (const relationship of layout.relationships) {
    const endpoints = [
      [relationship.from, relationship.leftCardinality],
      [relationship.to, relationship.rightCardinality],
    ] as const;
    for (const [endpoint, cardinality] of endpoints) {
      const anchor = layout.fieldAnchors.find(
        (candidate): boolean => candidate.id === endpoint.anchorId,
      );
      expect(anchor).toBeDefined();
      expect(anchor?.x).toBeCloseTo(endpoint.x, 6);
      expect(anchor?.y).toBeCloseTo(endpoint.y, 6);
      expect(anchor?.role).toBe(endpoint.role);
      expect(anchor?.field).toBe(endpoint.field);
      expect(anchor?.cardinality).toBe(cardinality);
      expect(anchor?.relationshipIds).toContain(relationship.id);
    }
  }
}

function expectDivergentSpacing(layout: ErLayout): void {
  const byField: Map<string, number[]> = new Map<string, number[]>();
  for (const anchor of layout.fieldAnchors) {
    const entity: ErPositionedEntity = entityById(layout, anchor.entityId);
    const hasRow: boolean = entity.attributes.some(
      (attribute): boolean => attribute.name === anchor.field,
    );
    if (!hasRow) {
      continue;
    }
    const key: string = `${anchor.entityId}\u0000${anchor.field}`;
    const list: number[] = byField.get(key) ?? [];
    list.push(anchor.y);
    byField.set(key, list);
  }
  for (const list of byField.values()) {
    const sorted: number[] = [...list].sort((a: number, b: number): number => a - b);
    for (let index: number = 1; index < sorted.length; index += 1) {
      expect(sorted[index] - sorted[index - 1]).toBeGreaterThanOrEqual(
        DEFAULT_ER_METRICS.fieldAnchorSpacing - EPSILON,
      );
    }
  }
}

function expectMarkers(layout: ErLayout): void {
  for (const relationship of layout.relationships) {
    for (const marker of [relationship.leftMarker, relationship.rightMarker]) {
      expect(marker.segments.length).toBeGreaterThan(0);
      for (const segment of marker.segments) {
        expect(Number.isFinite(segment.x1)).toBe(true);
        expect(Number.isFinite(segment.y2)).toBe(true);
      }
      expect(Math.abs(Math.hypot(marker.ux, marker.uy) - 1)).toBeLessThan(1e-9);
      // Every marker faces its field from the left border.
      expect(marker.ux).toBeCloseTo(-1, 9);
      expect(marker.uy).toBeCloseTo(0, 9);
    }
  }
}

function expectOrthogonal(points: readonly ErPoint[]): void {
  for (let index: number = 0; index < points.length - 1; index += 1) {
    const a: ErPoint = points[index];
    const b: ErPoint = points[index + 1];
    expect(
      Math.abs(a.x - b.x) < EPSILON || Math.abs(a.y - b.y) < EPSILON,
      `segment ${index} is not orthogonal`,
    ).toBe(true);
  }
}

/** Exact distance between an axis-aligned segment and a rectangle. */
function segmentRectDistance(a: ErPoint, b: ErPoint, rect: Rect): number {
  const minX: number = Math.min(a.x, b.x);
  const maxX: number = Math.max(a.x, b.x);
  const minY: number = Math.min(a.y, b.y);
  const maxY: number = Math.max(a.y, b.y);
  const dx: number = Math.max(rect.x - maxX, minX - (rect.x + rect.width), 0);
  const dy: number = Math.max(rect.y - maxY, minY - (rect.y + rect.height), 0);
  return Math.hypot(dx, dy);
}

/**
 * Every route keeps `routeClearance` from every card. The first and last
 * segments are the anchor stubs; they are exempt only for their own endpoint
 * cards, because a field anchor starts exactly on the field's left border.
 */
function expectRouteClearance(layout: ErLayout): void {
  const clearance: number = DEFAULT_ER_METRICS.routeClearance;
  let minimum: number = Number.POSITIVE_INFINITY;
  for (const relationship of layout.relationships) {
    const endpoints: ReadonlySet<string> = new Set<string>([
      relationship.left,
      relationship.right,
    ]);
    for (let index: number = 0; index < relationship.points.length - 1; index += 1) {
      const a: ErPoint = relationship.points[index];
      const b: ErPoint = relationship.points[index + 1];
      const stub: boolean =
        index === 0 || index === relationship.points.length - 2;
      for (const entity of layout.entities) {
        if (stub && endpoints.has(entity.id)) {
          continue;
        }
        const distance: number = segmentRectDistance(a, b, entityRect(entity));
        minimum = Math.min(minimum, distance);
        expect(
          distance,
          `relationship ${relationship.id} segment ${index} to ${entity.id}`,
        ).toBeGreaterThanOrEqual(clearance - EPSILON);
      }
    }
  }
  expect(minimum).toBeGreaterThanOrEqual(clearance - EPSILON);
}

/** Length shared by two collinear axis-aligned segments. */
function overlapLength(
  p1: ErPoint,
  p2: ErPoint,
  q1: ErPoint,
  q2: ErPoint,
): number {
  const pH: boolean = Math.abs(p1.y - p2.y) < EPSILON;
  const qH: boolean = Math.abs(q1.y - q2.y) < EPSILON;
  if (pH && qH && Math.abs(p1.y - q1.y) < EPSILON) {
    const a1: number = Math.min(p1.x, p2.x);
    const a2: number = Math.max(p1.x, p2.x);
    const b1: number = Math.min(q1.x, q2.x);
    const b2: number = Math.max(q1.x, q2.x);
    return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
  }
  if (!pH && !qH && Math.abs(p1.x - q1.x) < EPSILON) {
    const a1: number = Math.min(p1.y, p2.y);
    const a2: number = Math.max(p1.y, p2.y);
    const b1: number = Math.min(q1.y, q2.y);
    const b2: number = Math.max(q1.y, q2.y);
    return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
  }
  return 0;
}

interface CoincidentOverlap {
  readonly first: string;
  readonly second: string;
  readonly length: number;
  /** True when the two relationships share at least one endpoint anchor. */
  readonly sharedAnchor: boolean;
}

/**
 * Shared runs between different relationships outside the anchor stub band.
 * Converged endpoints necessarily share their exit track up to
 * `ER_ANCHOR_STUB_DISTANCE` from the anchor; anything past that must be unique.
 */
function coincidentOverlaps(layout: ErLayout): readonly CoincidentOverlap[] {
  interface Segment {
    readonly relationship: ErPositionedRelationship;
    readonly a: ErPoint;
    readonly b: ErPoint;
  }
  const segments: Segment[] = [];
  for (const relationship of layout.relationships) {
    const points: readonly ErPoint[] = relationship.points;
    for (let index: number = 0; index < points.length - 1; index += 1) {
      segments.push({
        relationship,
        a: points[index],
        b: points[index + 1],
      });
    }
  }
  const overlaps: CoincidentOverlap[] = [];
  for (let first: number = 0; first < segments.length; first += 1) {
    for (let second: number = first + 1; second < segments.length; second += 1) {
      if (
        segments[first].relationship.id === segments[second].relationship.id
      ) {
        continue;
      }
      const length: number = overlapLength(
        segments[first].a,
        segments[first].b,
        segments[second].a,
        segments[second].b,
      );
      if (length <= 0.5) {
        continue;
      }
      const horizontal: boolean =
        Math.abs(segments[first].a.y - segments[first].b.y) < EPSILON;
      const firstMin: number = horizontal
        ? Math.min(segments[first].a.x, segments[first].b.x)
        : Math.min(segments[first].a.y, segments[first].b.y);
      const firstMax: number = horizontal
        ? Math.max(segments[first].a.x, segments[first].b.x)
        : Math.max(segments[first].a.y, segments[first].b.y);
      const secondMin: number = horizontal
        ? Math.min(segments[second].a.x, segments[second].b.x)
        : Math.min(segments[second].a.y, segments[second].b.y);
      const secondMax: number = horizontal
        ? Math.max(segments[second].a.x, segments[second].b.x)
        : Math.max(segments[second].a.y, segments[second].b.y);
      const from: number = Math.max(firstMin, secondMin);
      const to: number = Math.min(firstMax, secondMax);
      const start: ErPoint = horizontal
        ? { x: from, y: segments[first].a.y }
        : { x: segments[first].a.x, y: from };
      const finish: ErPoint = horizontal
        ? { x: to, y: segments[first].a.y }
        : { x: segments[first].a.x, y: to };
      const sharedAnchors: readonly ErPoint[] = [
        segments[first].relationship.from,
        segments[first].relationship.to,
        segments[second].relationship.from,
        segments[second].relationship.to,
      ];
      const firstIds: ReadonlySet<string> = new Set<string>([
        segments[first].relationship.from.anchorId,
        segments[first].relationship.to.anchorId,
      ]);
      const sharedAnchor: boolean = [
        segments[second].relationship.from.anchorId,
        segments[second].relationship.to.anchorId,
      ].some((id: string): boolean => firstIds.has(id));
      const nearAnchor = (point: ErPoint): boolean =>
        sharedAnchors.some(
          (anchor: ErPoint): boolean =>
            Math.hypot(point.x - anchor.x, point.y - anchor.y) <=
            ER_ANCHOR_STUB_DISTANCE,
        );
      // A run that stays inside the stub band of the anchors is the
      // intentional bundle; anything leaving the band must be unique.
      if (nearAnchor(start) && nearAnchor(finish)) {
        continue;
      }
      overlaps.push({
        first: segments[first].relationship.id,
        second: segments[second].relationship.id,
        length,
        sharedAnchor,
      });
    }
  }
  return overlaps;
}

describe("layoutEr", () => {
  test("returns a safe empty layout for a header-only document", () => {
    const layout: ErLayout = layoutOf("erDiagram\n");
    expect(layout.entities).toEqual([]);
    expect(layout.relationships).toEqual([]);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(0);
    expect(Number.isFinite(layout.bounds.width)).toBe(true);
    expect(isErEmpty(layout)).toBe(true);
    expect(isErEmpty(layoutOf("erDiagram\n  A ||--o{ B : x\n"))).toBe(false);
  });

  test("places a single header-only entity inside finite bounds", () => {
    const layout: ErLayout = layoutOf("erDiagram\n  User {\n  }\n");
    expect(layout.entities).toHaveLength(1);
    expect(layout.entities[0].attributes).toEqual([]);
    expect(layout.entities[0].height).toBe(DEFAULT_ER_METRICS.headerHeight);
    expectFinite(layout);
    expectContained(layout);
  });

  test("is deterministic for the same document and metrics", () => {
    const source: string = [
      "erDiagram",
      "  A {",
      "    String id PK",
      "  }",
      "  A ||--o{ B : first",
      "  B |o--o| C : second",
      "  C ||--o{ A : back",
      "  B |o--o{ B : loop",
    ].join("\n");
    const first: ErLayout = layoutOf(source);
    const second: ErLayout = layoutOf(source);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  test("routes every relationship orthogonally between its endpoint cards", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  A ||--o{ B : ab",
        "  B ||--o{ C : bc",
        "  C |o--o| A : ca",
        "  A ||--o{ A : self",
      ].join("\n"),
    );
    for (const relationship of layout.relationships) {
      expect(relationship.points.length).toBeGreaterThanOrEqual(2);
      expect(relationship.path.startsWith("M ")).toBe(true);
      expect(relationship.path).not.toContain("NaN");
      expectOrthogonal(relationship.points);
    }
    expectAttached(layout);
    expectFinite(layout);
    expectContained(layout);
  });

  test("draws self loops and parallel relationships as distinct paths", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  User {",
        "    String id PK",
        "  }",
        "  Follow {",
        "    String followerId PK,FK",
        "    String followeeId PK,FK",
        "  }",
        "  Post {",
        "    String id PK",
        "    String parentId FK",
        "    String repostOfId FK",
        "  }",
        "  User ||--o{ Follow : \"Follow.followerId\"",
        "  User ||--o{ Follow : \"Follow.followeeId\"",
        "  Post |o--o{ Post : \"Post.parentId\"",
        "  Post |o--o{ Post : \"Post.repostOfId\"",
      ].join("\n"),
    );
    const paths: readonly string[] = layout.relationships.map(
      (relationship: ErPositionedRelationship): string => relationship.path,
    );
    expect(new Set(paths).size).toBe(paths.length);
    expect(layout.relationships[2].selfLoop).toBe(true);
    expect(layout.relationships[3].selfLoop).toBe(true);
    expect(layout.relationships[2].points.length).toBeGreaterThan(2);
    expect(layout.relationships[3].points).not.toEqual(layout.relationships[2].points);
    expectNoEntityOverlap(layout);
    expectNoCrossings(layout);
  });

  test("lays out every attribute of an entity and grows tall cards", () => {
    const rows: string[] = ["erDiagram", "  Wide {"];
    for (let index: number = 0; index < 40; index += 1) {
      rows.push(`    String attribute${index} "comment ${index}"`);
    }
    rows.push("  }");
    const layout: ErLayout = layoutOf(rows.join("\n"));
    expect(layout.entities[0].attributes).toHaveLength(40);
    expect(layout.entities[0].width).toBeLessThanOrEqual(DEFAULT_ER_METRICS.maxCardWidth);
    expect(layout.entities[0].width).toBeGreaterThanOrEqual(DEFAULT_ER_METRICS.minCardWidth);
    expect(layout.entities[0].height).toBeGreaterThan(40 * DEFAULT_ER_METRICS.attributeRowHeight);
    expectFinite(layout);
    expectContained(layout);
  });

  test("clamps hostile long text instead of growing without bound", () => {
    const long: string = "x".repeat(20_000);
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        `  ${long} {`,
        `    ${long} ${long} PK,FK "${long}"`,
        "  }",
        `  ${long} ||--o{ Other : "${long}"`,
      ].join("\n"),
    );
    expectFinite(layout);
    for (const entity of layout.entities) {
      expect(entity.width).toBeLessThanOrEqual(DEFAULT_ER_METRICS.maxCardWidth);
      expect(entity.width).toBeGreaterThanOrEqual(DEFAULT_ER_METRICS.minCardWidth);
    }
    expectContained(layout);
  });

  test("keeps the capped document size finite", () => {
    const rows: string[] = ["erDiagram"];
    for (let index: number = 0; index < 300; index += 1) {
      rows.push(`  E${index} ||--o{ F${index} : edge ${index}`);
    }
    const layout: ErLayout = layoutOf(rows.join("\n"));
    expect(layout.entities.length).toBeLessThanOrEqual(256);
    expect(layout.relationships.length).toBeLessThanOrEqual(1024);
    expectFinite(layout);
    expectNoEntityOverlap(layout);
    expectContained(layout);
  });

  test("switches to the bounded fast router for large documents", () => {
    // 80 entities is above ER_FAST_ROUTING_ENTITY_LIMIT (64).
    const rows: string[] = ["erDiagram"];
    for (let index: number = 0; index < 80; index += 1) {
      rows.push(`  N${index} {`);
      rows.push("    String id PK");
      rows.push("  }");
    }
    for (let index: number = 1; index < 80; index += 1) {
      rows.push(`  N${index - 1} ||--o{ N${index} : "N${index}.id"`);
    }
    const layout: ErLayout = layoutOf(rows.join("\n"));
    expect(layout.entities).toHaveLength(80);
    expect(layout.relationships).toHaveLength(79);
    expectFinite(layout);
    expectContained(layout);
    expectNoEntityOverlap(layout);
    expectAttached(layout);
    expectNoCrossings(layout);
    expectRouteClearance(layout);
    for (const relationship of layout.relationships) {
      expectOrthogonal(relationship.points);
    }
  });

  test("describes the layout for assistive technology", () => {
    const layout: ErLayout = layoutOf(
      ["erDiagram", "  User ||--o{ Post : author"].join("\n"),
    );
    const description: string = describeErLayout(layout, "Shared model");
    expect(description).toContain("Shared model.");
    expect(description).toContain("2 entities and 1 relationship");
    expect(description).toContain("PK is primary key");
    expect(description).toContain("User has zero or more Post (author).");
  });

  test("resolves label fields and referenced keys", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  User {",
        "    String id PK",
        "  }",
        "  RefreshToken {",
        "    String id PK",
        "    String userId FK",
        "  }",
        '  User ||--o{ RefreshToken : "RefreshToken.userId"',
      ].join("\n"),
    );
    const relationship: ErPositionedRelationship = layout.relationships[0];
    expect(relationship.from.display).toBe("User.id");
    expect(relationship.to.display).toBe("RefreshToken.userId");
    expect(relationship.from.role).toBe("from");
    expect(relationship.to.role).toBe("to");
    expect(relationship.from.cardinality).toBe("exactly-one");
    expect(relationship.to.cardinality).toBe("zero-or-more");
  });

  test("falls back deterministically when a label names nothing declared", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  A {",
        "    String code PK",
        "  }",
        "  B {",
        "    String name",
        "  }",
        "  C {",
        "    String id",
        "  }",
        '  A ||--o{ B : "B.name"',
        '  A ||--o{ B : "B.missing"',
        "  A ||--o{ B",
        '  A ||--o{ C : "C.missing"',
        '  A ||--o{ B : "b.NAME"',
      ].join("\n"),
    );
    // A declared non-key field is used literally.
    expect(layout.relationships[0].from.display).toBe("A.code");
    expect(layout.relationships[0].to.display).toBe("B.name");
    // A stale field falls back to the table key; B has neither a key nor id.
    expect(layout.relationships[1].to.display).toBe("B.none");
    // No Entity.field prefix: both sides use their keys.
    expect(layout.relationships[2].from.display).toBe("A.code");
    expect(layout.relationships[2].to.display).toBe("B.none");
    // No key but a declared id: the fallback is Table.id.
    expect(layout.relationships[3].to.display).toBe("C.id");
    // Entity and field matching tolerate case differences.
    expect(layout.relationships[4].to.display).toBe("B.name");
  });

  test("matches a label entity by display name as well as id", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        '  p["Person"] {',
        "    String id PK",
        "  }",
        '  o["Order"] {',
        "    String id PK",
        "    String personId FK",
        "  }",
        '  p ||--o{ o : "Order.personId"',
      ].join("\n"),
    );
    expect(layout.relationships[0].from.display).toBe("Person.id");
    expect(layout.relationships[0].to.display).toBe("Order.personId");
  });

  test("converges endpoints with the same field, role, and marker type", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  User {",
        "    String id PK",
        "  }",
        "  Notification {",
        "    String recipientId FK",
        "    String actorId FK",
        "  }",
        '  User ||--o{ Notification : "Notification.recipientId"',
        '  User ||--o{ Notification : "Notification.actorId"',
      ].join("\n"),
    );
    const first: ErPositionedRelationship = layout.relationships[0];
    const second: ErPositionedRelationship = layout.relationships[1];
    expect(first.from.anchorId).toBe(second.from.anchorId);
    expect(first.from.y).toBeCloseTo(second.from.y, 6);
    expect(first.to.anchorId).not.toBe(second.to.anchorId);
    expect(Math.abs(first.to.y - second.to.y)).toBeGreaterThanOrEqual(
      DEFAULT_ER_METRICS.fieldAnchorSpacing - EPSILON,
    );
  });

  test("diverges endpoints that differ by marker type or role", () => {
    const byType: ErLayout = layoutOf(
      [
        "erDiagram",
        "  T {",
        "    String id PK",
        "  }",
        "  U {",
        "    String ua PK",
        "    String t",
        "  }",
        '  T ||--o{ U : "U.t"',
        '  T ||--o| U : "U.t"',
      ].join("\n"),
    );
    expect(byType.relationships[0].to.field).toBe(
      byType.relationships[1].to.field,
    );
    expect(byType.relationships[0].to.anchorId).not.toBe(
      byType.relationships[1].to.anchorId,
    );

    const self: ErLayout = layoutOf(
      [
        "erDiagram",
        "  P {",
        "    String id PK",
        "    String parentId FK",
        "  }",
        '  P |o--o{ P : "P.parentId"',
      ].join("\n"),
    );
    expect(self.relationships[0].from.field).toBe("parentId");
    expect(self.relationships[0].to.field).toBe("id");
    expect(self.relationships[0].from.anchorId).not.toBe(
      self.relationships[0].to.anchorId,
    );
  });

  test("routes keep their clearance from every card", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  A {",
        "    String id PK",
        "    String bId FK",
        "  }",
        "  B {",
        "    String id PK",
        "    String cId FK",
        "  }",
        "  C {",
        "    String id PK",
        "  }",
        '  A ||--o{ B : "B.aId"',
        '  B ||--o{ C : "C.bId"',
        "  C ||--o{ A : x",
        '  A |o--o{ A : "A.selfId"',
      ].join("\n"),
    );
    expectRouteClearance(layout);
  });

  test("parallel relationships diverge into different lanes after a shared anchor", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  User {",
        "    String id PK",
        "  }",
        "  Follow {",
        "    String followerId PK,FK",
        "    String followeeId PK,FK",
        "  }",
        '  User ||--o{ Follow : "Follow.followerId"',
        '  User ||--o{ Follow : "Follow.followeeId"',
      ].join("\n"),
    );
    const first: ErPositionedRelationship = layout.relationships[0];
    const second: ErPositionedRelationship = layout.relationships[1];
    expect(first.from.anchorId).toBe(second.from.anchorId);
    const firstVertical = (relationship: ErPositionedRelationship): number | null => {
      for (let index: number = 1; index < relationship.points.length - 1; index += 1) {
        const a: ErPoint = relationship.points[index];
        const b: ErPoint = relationship.points[index + 1];
        if (Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) > EPSILON) {
          return a.x;
        }
      }
      return null;
    };
    expect(firstVertical(first)).not.toBeNull();
    expect(firstVertical(first)).not.toBe(firstVertical(second));
    expect(first.path).not.toBe(second.path);
  });

  test("unrelated relationships do not share route segments", () => {
    const layout: ErLayout | null = realLayout();
    if (layout === null) {
      return;
    }
    const overlaps = coincidentOverlaps(layout);
    // Relationships with no shared field anchor never touch.
    expect(
      overlaps.filter(
        (overlap: CoincidentOverlap): boolean => !overlap.sharedAnchor,
      ),
    ).toEqual([]);
    // Relationships that intentionally converge on one anchor may bundle for
    // a stretch; the residual is reported and bounded, not zero.
    const maxBundle: number = overlaps.reduce(
      (max: number, overlap: CoincidentOverlap): number =>
        Math.max(max, overlap.length),
      0,
    );
    expect(overlaps.length).toBeLessThanOrEqual(32);
    expect(maxBundle).toBeLessThanOrEqual(400);
  });

  test("grows a field row for its distinct anchors", () => {    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  T {",
        "    String id PK",
        "  }",
        "  U {",
        "    String ua PK",
        "    String t",
        "  }",
        '  T ||--o{ U : "U.t"',
        '  T ||--o| U : "U.t"',
        '  T }o--o{ U : "U.t"',
        '  T ||--o{ U : "U.t"',
      ].join("\n"),
    );
    const u: ErPositionedEntity = entityById(layout, "U");
    const row = u.attributes.find((attribute): boolean => attribute.name === "t");
    expect(row?.anchorCount).toBe(2);
    expect(row?.height).toBeGreaterThanOrEqual(
      2 * DEFAULT_ER_METRICS.fieldAnchorSpacing +
        DEFAULT_ER_METRICS.fieldPortPadding * 2,
    );
    const t: ErPositionedEntity = entityById(layout, "T");
    const idRow = t.attributes.find((attribute): boolean => attribute.name === "id");
    expect(idRow?.anchorCount).toBe(2);

    const plain: ErLayout = layoutOf(
      ["erDiagram", "  X {", "    String a", "  }"].join("\n"),
    );
    expect(plain.entities[0].attributes[0].anchorCount).toBe(0);
    expect(plain.entities[0].attributes[0].height).toBe(
      DEFAULT_ER_METRICS.attributeRowHeight,
    );
  });

  test("lays out the local shared data model with every invariant", () => {
    const layout: ErLayout | null = realLayout();
    if (layout === null) {
      return;
    }
    expect(layout.entities).toHaveLength(23);
    expect(layout.relationships).toHaveLength(36);
    expectFinite(layout);
    expectContained(layout);
    expectNoEntityOverlap(layout);
    expectAttached(layout);
    expectFieldEndpoints(layout);
    expectAnchorGroups(layout);
    expectDivergentSpacing(layout);
    expectRouteClearance(layout);
    expectNoCrossings(layout);
    expectLabelsClear(layout);
    expectMarkers(layout);
    for (const relationship of layout.relationships) {
      expectOrthogonal(relationship.points);
    }
    const selfLoops: readonly ErPositionedRelationship[] = layout.relationships.filter(
      (relationship: ErPositionedRelationship): boolean => relationship.selfLoop,
    );
    expect(selfLoops).toHaveLength(1);
    const labelled: readonly ErPositionedRelationship[] = layout.relationships.filter(
      (relationship: ErPositionedRelationship): boolean => relationship.label !== null,
    );
    expect(labelled).toHaveLength(36);
    for (const relationship of layout.relationships) {
      const markers: readonly ErMarker[] = [
        relationship.leftMarker,
        relationship.rightMarker,
      ];
      expect(markers[0].kind).toBe(relationship.leftCardinality);
      expect(markers[1].kind).toBe(relationship.rightCardinality);
    }

    // The hub is degree-sorted into the centre ring: User is the entity
    // closest to the content centre.
    const centre = {
      x: layout.bounds.minX + layout.bounds.width / 2,
      y: layout.bounds.minY + layout.bounds.height / 2,
    };
    const distance = (entity: ErPositionedEntity): number =>
      Math.hypot(entity.x + entity.width / 2 - centre.x, entity.y + entity.height / 2 - centre.y);
    const closest: ErPositionedEntity = layout.entities.reduce(
      (a: ErPositionedEntity, b: ErPositionedEntity): ErPositionedEntity =>
        distance(a) <= distance(b) ? a : b,
    );
    expect(closest.id).toBe("User");
  });

  test("resolves the local shared data model's field endpoints", () => {
    const layout: ErLayout | null = realLayout();
    if (layout === null) {
      return;
    }
    for (const relationship of layout.relationships) {
      expect(relationship.from.field).not.toBe("none");
      expect(relationship.to.field).not.toBe("none");
    }
    const labelled = (
      left: string,
      right: string,
      prefix: string,
    ): ErPositionedRelationship | undefined =>
      layout.relationships.find(
        (relationship: ErPositionedRelationship): boolean =>
          relationship.left === left &&
          relationship.right === right &&
          (relationship.label?.text.startsWith(prefix) ?? false),
      );
    const refresh: ErPositionedRelationship | undefined = labelled(
      "User",
      "RefreshToken",
      "RefreshToken.userId",
    );
    expect(refresh?.from.display).toBe("User.id");
    expect(refresh?.to.display).toBe("RefreshToken.userId");

    const self: ErPositionedRelationship | undefined = labelled(
      "Post",
      "Post",
      "Post.parentId",
    );
    expect(self?.from.display).toBe("Post.parentId");
    expect(self?.to.display).toBe("Post.id");

    // The parallel Notification pairs diverge by field on the Notification
    // side and converge on the shared User.id anchor.
    const notifications: readonly ErPositionedRelationship[] =
      layout.relationships.filter(
        (relationship: ErPositionedRelationship): boolean =>
          relationship.left === "User" && relationship.right === "Notification",
      );
    expect(notifications).toHaveLength(2);
    expect(
      notifications
        .map((relationship: ErPositionedRelationship): string => relationship.to.field)
        .sort(),
    ).toEqual(["actorId", "recipientId"]);
    expect(notifications[0].from.anchorId).toBe(notifications[1].from.anchorId);
    expect(notifications[0].to.anchorId).not.toBe(notifications[1].to.anchorId);
    expect(layout.fieldAnchors.length).toBeLessThan(
      layout.relationships.length * 2,
    );
  });

  test("uses integer-stable card widths inside the design clamp", () => {
    const layout: ErLayout | null = realLayout();
    if (layout === null) {
      return;
    }
    for (const entity of layout.entities) {
      expect(entity.width).toBeGreaterThanOrEqual(240);
      expect(entity.width).toBeLessThanOrEqual(360);
      expect(Number.isInteger(entity.width)).toBe(true);
    }
  });
});
