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

/** Exact distance between two rects; 0 when they touch or intersect. */
function rectDistance(a: Rect, b: Rect): number {
  const dx: number = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy: number = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy);
}

/** Number of non-overlapping bands a set of intervals collapses into. */
function bandCount(
  intervals: readonly { readonly min: number; readonly max: number }[],
): number {
  const sorted = [...intervals].sort(
    (a, b): number => a.min - b.min || a.max - b.max,
  );
  let count: number = 0;
  let end: number = Number.NEGATIVE_INFINITY;
  for (const interval of sorted) {
    if (interval.min >= end) {
      count += 1;
      end = interval.max;
    } else {
      end = Math.max(end, interval.max);
    }
  }
  return count;
}

/** Cards never overlap and keep at least one grid gap between them. */
function expectCardGaps(layout: ErLayout): void {
  const minimum: number = Math.min(
    DEFAULT_ER_METRICS.gridGapX,
    DEFAULT_ER_METRICS.gridGapY,
  );
  const rects: readonly Rect[] = layout.entities.map(entityRect);
  for (let a: number = 0; a < rects.length; a += 1) {
    for (let b: number = a + 1; b < rects.length; b += 1) {
      expect(
        rectDistance(rects[a], rects[b]),
        `entities ${layout.entities[a].id} and ${layout.entities[b].id}`,
      ).toBeGreaterThanOrEqual(minimum - EPSILON);
    }
  }
}

/**
 * Parallel runs of different relationships keep `laneSpacing` outside the
 * anchor exit trunks. Adjacent field anchors are 12 apart by design (§17.16),
 * so their immediate exit stubs are the only exempt band; a distinct lane run
 * outside it must never be closer than one lane.
 */
function expectParallelSpacing(layout: ErLayout): void {
  const spacing: number = DEFAULT_ER_METRICS.laneSpacing;
  interface Seg {
    readonly id: string;
    readonly a: ErPoint;
    readonly b: ErPoint;
    readonly anchors: readonly string[];
  }
  const anchorPoint: Map<string, ErPoint> = new Map<string, ErPoint>();
  for (const anchor of layout.fieldAnchors) {
    anchorPoint.set(anchor.id, { x: anchor.x, y: anchor.y });
  }
  /*
   * The exit band of one anchor reaches into its neighbour's: anchors on one
   * card are `fieldAnchorSpacing` apart by design (§17.16), so the band gets
   * that one pitch of allowance.
   */
  const trunkReach: number =
    ER_ANCHOR_STUB_DISTANCE + DEFAULT_ER_METRICS.fieldAnchorSpacing;
  const insideTrunk = (point: ErPoint, ids: readonly string[]): boolean =>
    ids.some((id: string): boolean => {
      const anchor: ErPoint | undefined = anchorPoint.get(id);
      if (anchor === undefined) {
        return false;
      }
      return (
        point.x >= anchor.x - trunkReach - EPSILON &&
        point.x <= anchor.x + EPSILON &&
        point.y >= anchor.y - trunkReach - EPSILON &&
        point.y <= anchor.y + trunkReach + EPSILON
      );
    });
  const segments: Seg[] = [];
  for (const relationship of layout.relationships) {
    for (let index: number = 0; index < relationship.points.length - 1; index += 1) {
      segments.push({
        id: relationship.id,
        a: relationship.points[index],
        b: relationship.points[index + 1],
        anchors: [relationship.from.anchorId, relationship.to.anchorId],
      });
    }
  }
  for (let first: number = 0; first < segments.length; first += 1) {
    for (let second: number = first + 1; second < segments.length; second += 1) {
      if (segments[first].id === segments[second].id) {
        continue;
      }
      const firstHorizontal: boolean =
        Math.abs(segments[first].a.y - segments[first].b.y) < EPSILON;
      const secondHorizontal: boolean =
        Math.abs(segments[second].a.y - segments[second].b.y) < EPSILON;
      if (firstHorizontal !== secondHorizontal) {
        continue;
      }
      const firstMin: number = firstHorizontal
        ? Math.min(segments[first].a.x, segments[first].b.x)
        : Math.min(segments[first].a.y, segments[first].b.y);
      const firstMax: number = firstHorizontal
        ? Math.max(segments[first].a.x, segments[first].b.x)
        : Math.max(segments[first].a.y, segments[first].b.y);
      const secondMin: number = firstHorizontal
        ? Math.min(segments[second].a.x, segments[second].b.x)
        : Math.min(segments[second].a.y, segments[second].b.y);
      const secondMax: number = firstHorizontal
        ? Math.max(segments[second].a.x, segments[second].b.x)
        : Math.max(segments[second].a.y, segments[second].b.y);
      const from: number = Math.max(firstMin, secondMin);
      const to: number = Math.min(firstMax, secondMax);
      if (to - from <= 0.5) {
        continue;
      }
      const distance: number = firstHorizontal
        ? Math.abs(segments[first].a.y - segments[second].a.y)
        : Math.abs(segments[first].a.x - segments[second].a.x);
      if (distance <= 0.5) {
        continue;
      }
      const start: ErPoint = firstHorizontal
        ? { x: from, y: segments[first].a.y }
        : { x: segments[first].a.x, y: from };
      const finish: ErPoint = firstHorizontal
        ? { x: to, y: segments[first].a.y }
        : { x: segments[first].a.x, y: to };
      const anchors: readonly string[] = [
        ...segments[first].anchors,
        ...segments[second].anchors,
      ];
      if (insideTrunk(start, anchors) && insideTrunk(finish, anchors)) {
        continue;
      }
      expect(
        distance,
        `parallel ${segments[first].id}/${segments[second].id} ` +
          `${firstHorizontal ? "H" : "V"} ${from.toFixed(1)}..${to.toFixed(1)} ` +
          `at ${firstHorizontal ? segments[first].a.y.toFixed(1) : segments[first].a.x.toFixed(1)}` +
          `/${firstHorizontal ? segments[second].a.y.toFixed(1) : segments[second].a.x.toFixed(1)}`,
      ).toBeGreaterThanOrEqual(spacing - EPSILON);
    }
  }
}


/**
 * True when a chip's line breaks fall only on readable boundaries: a dot,
 * underscore, hyphen or a camelCase transition. Lines must still reconstruct
 * the label text.
 */
function labelBoundariesReadable(label: ErPositionedLabel): boolean {
  if (label.lines.length <= 1) {
    return true;
  }
  const compact = (value: string): string => value.replace(/\s+/g, "");
  if (compact(label.lines.join("")) !== compact(label.text)) {
    return false;
  }
  for (let index: number = 0; index < label.lines.length - 1; index += 1) {
    const last: string = label.lines[index].slice(-1);
    const next: string = label.lines[index + 1].slice(0, 1);
    const separator: boolean = last === "." || last === "_" || last === "-";
    const camel: boolean = /[a-z0-9]/.test(last) && /[A-Z]/.test(next);
    if (!separator && !camel) {
      return false;
    }
  }
  return true;
}

/**
 * Every label chip keeps `labelClearance` from every other relationship's
 * segments, every card, every anchor keep-out, and every other label.
 */
function expectLabelsSpaced(layout: ErLayout): void {
  const clearance: number = DEFAULT_ER_METRICS.labelClearance;
  const labels: readonly { readonly id: string; readonly rect: Rect }[] =
    layout.relationships
      .filter(
        (relationship: ErPositionedRelationship): boolean =>
          relationship.label !== null,
      )
      .map((relationship: ErPositionedRelationship) => ({
        id: relationship.id,
        rect: labelRect(relationship.label as ErPositionedLabel),
      }));
  // The drawn marker geometry is the label keep-out (plus labelClearance).
  const anchorKeepOuts: readonly Rect[] = layout.fieldAnchors.map(
    (anchor): Rect => {
      let minX: number = anchor.x;
      let maxX: number = anchor.x;
      let minY: number = anchor.y;
      let maxY: number = anchor.y;
      for (const segment of anchor.marker.segments) {
        minX = Math.min(minX, segment.x1, segment.x2);
        maxX = Math.max(maxX, segment.x1, segment.x2);
        minY = Math.min(minY, segment.y1, segment.y2);
        maxY = Math.max(maxY, segment.y1, segment.y2);
      }
      if (anchor.marker.circle !== null) {
        minX = Math.min(minX, anchor.marker.circle.cx - anchor.marker.circle.r);
        maxX = Math.max(maxX, anchor.marker.circle.cx + anchor.marker.circle.r);
        minY = Math.min(minY, anchor.marker.circle.cy - anchor.marker.circle.r);
        maxY = Math.max(maxY, anchor.marker.circle.cy + anchor.marker.circle.r);
      }
      return {
        x: minX,
        y: minY,
        width: Math.max(0, maxX - minX),
        height: Math.max(0, maxY - minY),
      };
    },
  );
  for (const label of labels) {
    const relationship = layout.relationships.find(
      (candidate: ErPositionedRelationship): boolean => candidate.id === label.id,
    );
    let own: number = Number.POSITIVE_INFINITY;
    if (relationship !== undefined) {
      for (
        let index: number = 0;
        index < relationship.points.length - 1;
        index += 1
      ) {
        own = Math.min(
          own,
          segmentRectDistance(
            relationship.points[index],
            relationship.points[index + 1],
            label.rect,
          ),
        );
      }
    }
    // Attached to its own route, covering exactly one straight segment.
    expect(own, `label ${label.id} attachment`).toBeLessThanOrEqual(
      DEFAULT_ER_METRICS.labelGap + EPSILON,
    );
    if (relationship !== undefined) {
      const hits: number = relationship.points.filter(
        (point: ErPoint, index: number): boolean =>
          index < relationship.points.length - 1 &&
          segmentRectDistance(point, relationship.points[index + 1], label.rect) <=
            EPSILON,
      ).length;
      expect(hits, `label ${label.id} covered own segments`).toBeLessThanOrEqual(1);
      const nearOwn: number = relationship.points.filter(
        (point: ErPoint, index: number): boolean =>
          index < relationship.points.length - 1 &&
          segmentRectDistance(
            point,
            relationship.points[index + 1],
            label.rect,
          ) <=
            DEFAULT_ER_METRICS.labelGap + EPSILON,
      ).length;
      expect(
        nearOwn,
        `label ${label.id} abuts its own route`,
      ).toBeGreaterThanOrEqual(1);
      for (
        let index: number = 1;
        index < relationship.points.length - 1;
        index += 1
      ) {
        const corner: ErPoint = relationship.points[index];
        const inside: boolean =
          corner.x > label.rect.x + EPSILON &&
          corner.x < label.rect.x + label.rect.width - EPSILON &&
          corner.y > label.rect.y + EPSILON &&
          corner.y < label.rect.y + label.rect.height - EPSILON;
        expect(inside, `label ${label.id} covers an elbow`).toBe(false);
      }
    }
    for (const card of layout.entities) {
      expect(
        rectDistance(label.rect, entityRect(card)),
        `label ${label.id} to card ${card.id}`,
      ).toBeGreaterThanOrEqual(clearance - EPSILON);
    }
    for (const relationship of layout.relationships) {
      if (relationship.id === label.id) {
        continue;
      }
      for (
        let index: number = 0;
        index < relationship.points.length - 1;
        index += 1
      ) {
        const distance: number = segmentRectDistance(
          relationship.points[index],
          relationship.points[index + 1],
          label.rect,
        );
        expect(
          distance,
          `label ${label.id} to edge ${relationship.id} (own ${own.toFixed(2)})`,
        ).toBeGreaterThanOrEqual(clearance - EPSILON);
      }
    }
    for (const keepOut of anchorKeepOuts) {
      expect(
        rectDistance(label.rect, keepOut),
        `label ${label.id} to an anchor keep-out`,
      ).toBeGreaterThanOrEqual(clearance - EPSILON);
    }
    for (const other of labels) {
      if (other.id === label.id) {
        continue;
      }
      expect(
        rectDistance(label.rect, other.rect),
        `label ${label.id} to label ${other.id}`,
      ).toBeGreaterThanOrEqual(clearance - EPSILON);
    }
  }
}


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
  /** True when the whole run stays in the exit stub zone of a shared anchor. */
  readonly inStubZone: boolean;
}

/**
 * Shared runs between different relationships. Converged endpoints share the
 * bounded exit stub zone around their common anchor; every run outside it must
 * be unique.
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
  const anchorPoint: Map<string, ErPoint> = new Map<string, ErPoint>();
  for (const anchor of layout.fieldAnchors) {
    anchorPoint.set(anchor.id, { x: anchor.x, y: anchor.y });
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
      const firstIds: readonly string[] = [
        segments[first].relationship.from.anchorId,
        segments[first].relationship.to.anchorId,
      ];
      const secondIds: readonly string[] = [
        segments[second].relationship.from.anchorId,
        segments[second].relationship.to.anchorId,
      ];
      const shared: readonly string[] = firstIds.filter((id: string): boolean =>
        secondIds.includes(id),
      );
      const inside = (point: ErPoint, anchor: ErPoint): boolean =>
        point.x >= anchor.x - ER_ANCHOR_STUB_DISTANCE - EPSILON &&
        point.x <= anchor.x + EPSILON &&
        point.y >= anchor.y - ER_ANCHOR_STUB_DISTANCE - EPSILON &&
        point.y <= anchor.y + ER_ANCHOR_STUB_DISTANCE + EPSILON;
      const inStubZone: boolean = shared.some((id: string): boolean => {
        const anchor: ErPoint | undefined = anchorPoint.get(id);
        return (
          anchor !== undefined &&
          inside(start, anchor) &&
          inside(finish, anchor)
        );
      });
      overlaps.push({
        first: segments[first].relationship.id,
        second: segments[second].relationship.id,
        length,
        sharedAnchor: shared.length > 0,
        inStubZone,
      });
    }
  }
  return overlaps;
}

describe("layoutEr", () => {
  test("uses the compact routing metrics from the handoff", () => {
    expect(DEFAULT_ER_METRICS.gridGapX).toBe(96);
    expect(DEFAULT_ER_METRICS.gridGapY).toBe(96);
    expect(DEFAULT_ER_METRICS.margin).toBe(32);
    expect(DEFAULT_ER_METRICS.routeClearance).toBe(16);
    expect(DEFAULT_ER_METRICS.laneSpacing).toBe(20);
    expect(DEFAULT_ER_METRICS.labelClearance).toBe(8);
    expect(DEFAULT_ER_METRICS.fieldAnchorSpacing).toBe(12);
    expect(DEFAULT_ER_METRICS.fieldPortPadding).toBe(6);
    expect(DEFAULT_ER_METRICS.markerZone).toBe(20);
    expect(DEFAULT_ER_METRICS.labelGap).toBe(8);
    expect(DEFAULT_ER_METRICS.maxLabelWidth).toBe(180);
  });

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
    const verticals = (
      relationship: ErPositionedRelationship,
    ): { x: number; min: number; max: number }[] => {
      const runs: { x: number; min: number; max: number }[] = [];
      for (let index = 1; index < relationship.points.length - 1; index += 1) {
        const a: ErPoint = relationship.points[index];
        const b: ErPoint = relationship.points[index + 1];
        if (Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) > EPSILON) {
          runs.push({ x: a.x, min: Math.min(a.y, b.y), max: Math.max(a.y, b.y) });
        }
      }
      return runs;
    };
    const firstRuns = verticals(first);
    const secondRuns = verticals(second);
    expect(firstRuns.length).toBeGreaterThan(0);
    let sharedTrack = false;
    for (const a of firstRuns) {
      for (const b of secondRuns) {
        if (
          Math.abs(a.x - b.x) < EPSILON &&
          Math.min(a.max, b.max) - Math.max(a.min, b.min) > 0.5
        ) {
          sharedTrack = true;
        }
      }
    }
    // They may leave the shared anchor on the same lane in opposite
    // directions, but they never share a vertical track.
    expect(sharedTrack).toBe(false);
    expect(first.path).not.toBe(second.path);
  });

  test("shared runs stay inside the anchor exit stub", () => {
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
    // Converged endpoints share only the bounded exit stub around their
    // common anchor; nothing may bundle a lane beyond it.
    expect(
      overlaps.filter(
        (overlap: CoincidentOverlap): boolean => !overlap.inStubZone,
      ),
    ).toEqual([]);
    const maxBundle: number = overlaps.reduce(
      (max: number, overlap: CoincidentOverlap): number =>
        Math.max(max, overlap.length),
      0,
    );
    expect(maxBundle).toBeLessThanOrEqual(ER_ANCHOR_STUB_DISTANCE);
  });

  test("grows a field row for its distinct anchors", () => {
    const layout: ErLayout = layoutOf(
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
    const started: number = performance.now();
    const layout: ErLayout | null = realLayout();
    const elapsed: number = performance.now() - started;
    if (layout === null) {
      return;
    }
    // The layout runs synchronously on render; it must stay interactive.
    expect(elapsed).toBeLessThan(1500);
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
    expectLabelsSpaced(layout);
    expectCardGaps(layout);
    expectParallelSpacing(layout);
    expectMarkers(layout);
    expect(layout.routing).toBe("exact");
    /*
     * Readable wraps: every chip reconstructs its text and breaks on readable
     * boundaries, except at most three hub labels whose only remaining
     * narrow slot needs a character wrap.
     */
    const wrapped: readonly ErPositionedRelationship[] = layout.relationships.filter(
      (relationship: ErPositionedRelationship): boolean =>
        relationship.label !== null && relationship.label.lines.length > 1,
    );
    const fragmented: readonly ErPositionedRelationship[] = wrapped.filter(
      (relationship: ErPositionedRelationship): boolean =>
        !labelBoundariesReadable(relationship.label as ErPositionedLabel),
    );
    expect(fragmented.length).toBeLessThanOrEqual(3);
    // Compact metrics keep the real model near the design budget
    // (~2100 x 2700, §17.6) without breaking any clearance.
    expect(layout.width).toBeLessThanOrEqual(2500);
    expect(layout.height).toBeLessThanOrEqual(2800);
    // A real two-dimensional grid, not a degenerate strip.
    const columns: number = bandCount(
      layout.entities.map((entity: ErPositionedEntity) => ({
        min: entity.x,
        max: entity.x + entity.width,
      })),
    );
    const rows: number = bandCount(
      layout.entities.map((entity: ErPositionedEntity) => ({
        min: entity.y,
        max: entity.y + entity.height,
      })),
    );
    expect(columns).toBeGreaterThanOrEqual(4);
    expect(rows).toBeGreaterThanOrEqual(4);
    for (const relationship of layout.relationships) {
      expectOrthogonal(relationship.points);
    }
    const selfLoops: readonly ErPositionedRelationship[] = layout.relationships.filter(
      (relationship: ErPositionedRelationship): boolean => relationship.selfLoop,
    );
    expect(selfLoops).toHaveLength(1);
    // Every relationship carries its label, attached and clear.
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
    /* Match by endpoints and label text. */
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


describe("dense synthetic layouts", () => {
  const synthetic = (
    entities: number,
    relationships: readonly (readonly [number, number])[],
  ): string => {
    const lines: string[] = ["erDiagram"];
    for (let index: number = 0; index < entities; index += 1) {
      lines.push(
        `  E${index} {`,
        "    String id PK",
        "    String otherId FK",
        "  }",
      );
    }
    relationships.forEach(([from, to], index: number): void => {
      lines.push(
        `  E${from} ||--o{ E${to} : "E${to}.otherId (Link${index})"`,
      );
    });
    return lines.join("\n");
  };

  const dense12: (readonly [number, number])[] = [];
  for (let index: number = 0; index < 66; index += 1) {
    dense12.push([index % 12, (index * 5 + 3) % 12]);
  }
  const dense20: (readonly [number, number])[] = [];
  for (let index: number = 0; index < 125; index += 1) {
    dense20.push([index % 20, (index * 7 + 3) % 20]);
  }
  const complete8: (readonly [number, number])[] = [];
  for (let first: number = 0; first < 8; first += 1) {
    for (let second: number = first + 1; second < 8; second += 1) {
      complete8.push([first, second]);
    }
  }

  test("a moderate dense document keeps every label attached and clear", () => {
    const layout: ErLayout = layoutOf(
      synthetic(3, [
        [0, 1],
        [1, 2],
        [2, 0],
        [0, 1],
        [1, 2],
        [2, 0],
      ]),
    );
    expect(layout.relationships).toHaveLength(6);
    expect(
      layout.relationships.filter(
        (relationship: ErPositionedRelationship): boolean =>
          relationship.label !== null,
      ),
    ).toHaveLength(6);
    expect(layout.routing).toBe("degraded");
    expectLabelsSpaced(layout);
  });

  /*
   * Beyond the exclusive-router capacity the layered planner is used. It must
   * stay orthogonal, contained, and interactive, and every chip it does place
   * must still be attached and clear; omitted labels are the documented
   * capacity policy, never detached ones.
   */
  test("dense documents stay orthogonal, contained, and bounded in time", () => {
    /*
     * Counts are deterministic snapshots: a change here is a routing-capacity
     * change, not noise, and must be reviewed.
     */
    const cases: (readonly [
      number,
      readonly (readonly [number, number])[],
      number,
    ])[] = [
      [8, complete8, 25],
      [12, dense12, 62],
      [20, dense20, 66],
    ];
    for (const [entities, relationships, labels] of cases) {
      const started: number = performance.now();
      const layout: ErLayout = layoutOf(synthetic(entities, relationships));
      const elapsed: number = performance.now() - started;
      expect(elapsed).toBeLessThan(2000);
      expect(layout.routing).toBe("degraded");
      expect(
        layout.relationships.filter(
          (relationship: ErPositionedRelationship): boolean =>
            relationship.label !== null,
        ),
      ).toHaveLength(labels);
      expectFinite(layout);
      expectContained(layout);
      expectNoEntityOverlap(layout);
      for (const relationship of layout.relationships) {
        expectOrthogonal(relationship.points);
      }
      expectLabelsSpaced(layout);
    }
  });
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
