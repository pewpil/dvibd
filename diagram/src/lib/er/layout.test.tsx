import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { layoutEr, describeErLayout, isErEmpty } from "./layout";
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
        "  User ||--o{ Follow : follower",
        "  User ||--o{ Follow : followee",
        "  Post |o--o{ Post : parent",
        "  Post |o--o{ Post : repost",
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

  test("describes the layout for assistive technology", () => {
    const layout: ErLayout = layoutOf(
      ["erDiagram", "  User ||--o{ Post : author"].join("\n"),
    );
    const description: string = describeErLayout(layout, "Shared model");
    expect(description).toContain("Shared model.");
    expect(description).toContain("2 entities and 1 relationship");
    expect(description).toContain("PK is primary key");
    expect(description).toContain("User has zero or more Post (author).");  });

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
