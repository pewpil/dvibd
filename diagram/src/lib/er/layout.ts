/**
 * Deterministic ER layout: measured entity cards on a hub-centred grid and
 * orthogonal relationship routing through the grid's channels.
 *
 * Pipeline: resolve every relationship endpoint to `Table.field` and group
 * anchors by `(field, role, marker type)` -> measure every card (header plus
 * attribute rows, width clamped, field rows grown for their anchors) -> order
 * entities by degree and assign them to grid cells from the centre outwards ->
 * size the columns and rows from their cards -> derive one channel per grid gap
 * -> place anchors on field left borders -> route each relationship through the
 * channel lattice with a bend- and occupancy-aware shortest path -> place
 * cardinality markers at the anchors -> place label chips on clear straight
 * runs, longest first -> compute the content bounds.
 *
 * The whole algorithm is pure and deterministic: no DOM, no randomness, no
 * time. Every coordinate is finite, and every routed segment stays inside a
 * grid gap, so a path can never cross a non-endpoint card.
 */
import {
  measureBlock,
  measureLineWidth,
  normalizeLabel,
  wrapLines,
} from "../flowchart/text";
import { ER_LIMITS } from "./types";
import { resolveErFields } from "./fields";
import type {
  ErResolvedEndpoint,
  ErResolvedRelationship,
} from "./fields";
import type {
  ErAttribute,
  ErBounds,
  ErCardinality,
  ErDocument,
  ErEndpointRole,
  ErFieldAnchor,
  ErKey,
  ErLayout,
  ErMarker,
  ErMetrics,
  ErPoint,
  ErPositionedAttribute,
  ErPositionedBadge,
  ErPositionedEntity,
  ErPositionedLabel,
  ErPositionedRelationship,
  ErRelationship,
  ErRelationshipEndpoint,
  ErSegment,
} from "./types";

/**
 * Radius of the anchor exit stub zone. Converged endpoints may share edges
 * only inside this square around a shared anchor; every run past it must be
 * exclusive (§17.6). The bound is what keeps a shared bundle from running a
 * whole lane.
 */
export const ER_ANCHOR_STUB_DISTANCE: number = 288;

/**
 * Above this many entities the exact lattice search is too slow for a
 * capped 256-entity document. Large graphs switch to a deterministic
 * channel router: every segment still lies on a routing lane, so card
 * clearance and containment hold, at O(1) routing work per relationship.
 */
export const ER_FAST_ROUTING_ENTITY_LIMIT: number = 64;

/**
 * Relationship cap for the exact router as well: past this many edges the
 * lattice search stops paying for itself and the deterministic channel
 * router keeps the reader interactive.
 */
export const ER_FAST_ROUTING_RELATIONSHIP_LIMIT: number = 40;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface SizedBadge {
  readonly key: ErKey;
  readonly width: number;
}

interface SizedAttribute {
  readonly source: ErAttribute;
  readonly nameLines: readonly string[];
  readonly typeLines: readonly string[];
  readonly typeInline: boolean;
  readonly commentLines: readonly string[];
  readonly badges: readonly SizedBadge[];
  readonly anchorCount: number;
  readonly height: number;
}

interface SizedEntity {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly headerHeight: number;
  readonly nameLines: readonly string[];
  readonly attributes: readonly SizedAttribute[];
}

interface PlacedEntity {
  readonly sized: SizedEntity;
  readonly x: number;
  readonly y: number;
  readonly row: number;
  readonly column: number;
}

interface RouteRequest {
  readonly relationshipId: string;
  readonly start: ErPoint;
  readonly startHorizontal: boolean;
  /** Candidate lanes on the start side (one per lane in the adjacent gap). */
  readonly startChannels: readonly number[];
  readonly end: ErPoint;
  readonly endHorizontal: boolean;
  /** Candidate lanes on the end side. */
  readonly endChannels: readonly number[];
}

/** Lanes of one axis, flattened and grouped by grid gap. */
interface LaneSet {
  readonly all: readonly number[];
  readonly byGap: readonly (readonly number[])[];
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function nearestIndex(values: readonly number[], value: number): number {
  let best: number = 0;
  for (let index: number = 1; index < values.length; index += 1) {
    if (
      Math.abs(values[index] - value) <
      Math.abs(values[best] - value)
    ) {
      best = index;
    }
  }
  return best;
}

/**
 * Conservative axis-aligned segment/rect touch test. A zero-width or
 * zero-height rect (a marker line) still counts.
 */
function segmentTouchesRect(a: ErPoint, b: ErPoint, rect: Rect): boolean {
  const minX: number = Math.min(a.x, b.x);
  const maxX: number = Math.max(a.x, b.x);
  const minY: number = Math.min(a.y, b.y);
  const maxY: number = Math.max(a.y, b.y);
  return (
    minX <= rect.x + rect.width + 1e-9 &&
    maxX >= rect.x - 1e-9 &&
    minY <= rect.y + rect.height + 1e-9 &&
    maxY >= rect.y - 1e-9
  );
}

/** Exact distance between a rect and an axis-aligned segment. */
function segmentRectDistance(a: ErPoint, b: ErPoint, rect: Rect): number {
  const minX: number = Math.min(a.x, b.x);
  const maxX: number = Math.max(a.x, b.x);
  const minY: number = Math.min(a.y, b.y);
  const maxY: number = Math.max(a.y, b.y);
  const dx: number = Math.max(rect.x - maxX, minX - (rect.x + rect.width), 0);
  const dy: number = Math.max(rect.y - maxY, minY - (rect.y + rect.height), 0);
  return Math.hypot(dx, dy);
}

/** True when two rects describe the same area. */
function sameRect(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-6 &&
    Math.abs(a.y - b.y) < 1e-6 &&
    Math.abs(a.width - b.width) < 1e-6 &&
    Math.abs(a.height - b.height) < 1e-6
  );
}

/** Exact distance between two rects; 0 when they intersect or touch. */
function rectDistance(a: Rect, b: Rect): number {
  const dx: number = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy: number = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy);
}

function badgeWidth(key: ErKey, metrics: ErMetrics): number {
  return (
    measureLineWidth(key, metrics.keyFontSize, metrics.keyCharWidth) +
    metrics.keyPaddingX * 2
  );
}

function badgesWidth(keys: readonly ErKey[], metrics: ErMetrics): number {
  let total: number = 0;
  keys.forEach((key: ErKey, index: number): void => {
    total += badgeWidth(key, metrics) + (index > 0 ? metrics.keyGap : 0);
  });
  return total;
}

function attributeIntrinsicWidth(
  attribute: ErAttribute,
  metrics: ErMetrics,
): number {
  const name: number = measureLineWidth(
    attribute.name,
    metrics.attributeFontSize,
    metrics.attributeCharWidth,
  );
  const type: number =
    attribute.type === ""
      ? 0
      : 6 +
        measureLineWidth(
          attribute.type,
          metrics.attributeFontSize,
          metrics.attributeCharWidth,
        );
  const badges: number = badgesWidth(attribute.keys, metrics);
  return name + type + (badges > 0 ? metrics.keyGap + badges : 0);
}

function measureAttribute(
  attribute: ErAttribute,
  cardWidth: number,
  metrics: ErMetrics,
  anchorCount: number,
): SizedAttribute {
  const innerWidth: number = Math.max(
    1,
    cardWidth - metrics.cardPaddingX * 2,
  );
  const badges: readonly SizedBadge[] = attribute.keys.map(
    (key: ErKey): SizedBadge => ({ key, width: badgeWidth(key, metrics) }),
  );
  const badgesTotal: number = badgesWidth(attribute.keys, metrics);
  const textArea: number = Math.max(
    1,
    innerWidth - (badgesTotal > 0 ? badgesTotal + 8 : 0),
  );

  const nameWidth: number = measureLineWidth(
    attribute.name,
    metrics.attributeFontSize,
    metrics.attributeCharWidth,
  );
  const typeWidth: number =
    attribute.type === ""
      ? 0
      : measureLineWidth(
          attribute.type,
          metrics.attributeFontSize,
          metrics.attributeCharWidth,
        );
  const typeInline: boolean =
    typeWidth > 0 && nameWidth + 6 + typeWidth <= textArea;

  const nameLines: readonly string[] = typeInline
    ? [attribute.name]
    : wrapLines([attribute.name], {
        maxWidth: textArea,
        fontSize: metrics.attributeFontSize,
        charWidth: metrics.attributeCharWidth,
      });
  const typeLines: readonly string[] =
    attribute.type === ""
      ? []
      : typeInline
        ? [attribute.type]
        : wrapLines([attribute.type], {
            maxWidth: textArea,
            fontSize: metrics.attributeFontSize,
            charWidth: metrics.attributeCharWidth,
          });
  const commentLines: readonly string[] =
    attribute.commentLines.length === 0
      ? []
      : wrapLines(attribute.commentLines, {
          maxWidth: innerWidth,
          fontSize: metrics.attributeFontSize,
          charWidth: metrics.attributeCharWidth,
        });

  const titleLines: number = typeInline
    ? 1
    : nameLines.length + typeLines.length;
  const paddingY: number = Math.max(
    0,
    (metrics.attributeRowHeight - metrics.attributeLineHeight) / 2,
  );
  const textHeight: number =
    titleLines * metrics.attributeLineHeight +
    paddingY * 2 +
    (commentLines.length > 0
      ? metrics.commentGap + commentLines.length * metrics.attributeLineHeight
      : 0);
  /*
   * The field row grows so its endpoint anchors fit: every distinct anchor
   * needs `fieldAnchorSpacing` and the row keeps `fieldPortPadding` above and
   * below them (§17.16). Comment lines are part of the base height.
   */
  const anchorHeight: number =
    anchorCount > 0
      ? anchorCount * metrics.fieldAnchorSpacing + metrics.fieldPortPadding * 2
      : 0;
  const height: number = Math.max(
    metrics.attributeRowHeight,
    textHeight,
    anchorHeight,
  );

  return {
    source: attribute,
    nameLines,
    typeLines,
    typeInline,
    commentLines,
    badges,
    anchorCount,
    height,
  };
}

function measureEntity(
  entity: ErEntityLike,
  metrics: ErMetrics,
  anchorCounts: ReadonlyMap<string, number>,
): SizedEntity {
  const rawName: string = entity.name.trim() === "" ? entity.id : entity.name;
  const headerSource: readonly string[] = normalizeLabel(rawName);
  const headerLines: readonly string[] =
    headerSource.length > 0 ? headerSource : [entity.id];

  let intrinsic: number = 0;
  for (const line of headerLines) {
    intrinsic = Math.max(
      intrinsic,
      measureLineWidth(line, metrics.headerFontSize, metrics.headerCharWidth),
    );
  }
  for (const attribute of entity.attributes) {
    intrinsic = Math.max(intrinsic, attributeIntrinsicWidth(attribute, metrics));
    for (const line of attribute.commentLines) {
      intrinsic = Math.max(
        intrinsic,
        Math.min(
          measureLineWidth(
            line,
            metrics.attributeFontSize,
            metrics.attributeCharWidth,
          ),
          metrics.maxCardWidth - metrics.cardPaddingX * 2,
        ),
      );
    }
  }

  const width: number = clamp(
    Math.ceil(intrinsic + metrics.cardPaddingX * 2),
    metrics.minCardWidth,
    metrics.maxCardWidth,
  );
  const innerWidth: number = Math.max(1, width - metrics.cardPaddingX * 2);
  const nameLines: readonly string[] = wrapLines(headerLines, {
    maxWidth: innerWidth,
    fontSize: metrics.headerFontSize,
    charWidth: metrics.headerCharWidth,
  });
  const headerHeight: number = Math.max(
    metrics.headerHeight,
    nameLines.length * metrics.headerLineHeight + 12,
  );

  const attributes: readonly SizedAttribute[] = entity.attributes.map(
    (attribute: ErAttribute): SizedAttribute =>
      measureAttribute(
        attribute,
        width,
        metrics,
        anchorCounts.get(`${entity.id}\u0000${attribute.name}`) ?? 0,
      ),
  );
  let height: number = headerHeight;
  if (attributes.length > 0) {
    height += 1 + metrics.cardPaddingBottom;
    attributes.forEach((attribute: SizedAttribute): void => {
      height += attribute.height;
    });
    height += metrics.rowGap * (attributes.length - 1);
  }

  return {
    id: entity.id,
    name: rawName,
    width,
    height,
    headerHeight,
    nameLines,
    attributes,
  };
}

/** The parser's entity shape, kept structural so layout stays decoupled. */
interface ErEntityLike {
  readonly id: string;
  readonly name: string;
  readonly attributes: readonly ErAttribute[];
}

function positionAttributes(
  sized: SizedEntity,
  originX: number,
  originY: number,
  metrics: ErMetrics,
): readonly ErPositionedAttribute[] {
  const output: ErPositionedAttribute[] = [];
  const rowX: number = originX + metrics.cardPaddingX;
  const rowWidth: number = sized.width - metrics.cardPaddingX * 2;
  const paddingY: number = Math.max(
    0,
    (metrics.attributeRowHeight - metrics.attributeLineHeight) / 2,
  );
  let rowY: number = originY + sized.headerHeight + 1;

  for (const attribute of sized.attributes) {
    const badgesTotal: number = attribute.badges.reduce(
      (total: number, badge: SizedBadge): number => total + badge.width,
      0,
    );
    const badges: ErPositionedBadge[] = [];
    let badgeX: number =
      rowX + rowWidth - badgesTotal - metrics.keyGap * Math.max(0, attribute.badges.length - 1);
    attribute.badges.forEach((badge: SizedBadge): void => {
      badges.push({
        key: badge.key,
        x: badgeX,
        y: rowY + paddingY + (metrics.attributeLineHeight - metrics.keyHeight) / 2,
        width: badge.width,
        height: metrics.keyHeight,
      });
      badgeX += badge.width + metrics.keyGap;
    });

    output.push({
      name: attribute.source.name,
      type: attribute.source.type,
      keys: attribute.source.keys,
      commentLines: attribute.commentLines,
      x: rowX,
      y: rowY,
      width: rowWidth,
      height: attribute.height,
      anchorCount: attribute.anchorCount,
      nameLines: attribute.nameLines,
      typeLines: attribute.typeLines,
      typeInline: attribute.typeInline,
      typeX: attribute.typeInline
        ? rowX +
          measureLineWidth(
            attribute.source.name,
            metrics.attributeFontSize,
            metrics.attributeCharWidth,
          ) +
          6
        : rowX,
      badges,
    });
    rowY += attribute.height + metrics.rowGap;
  }
  return output;
}

function columnCount(sizes: readonly SizedEntity[]): number {
  const count: number = sizes.length;
  if (count <= 1) {
    return 1;
  }
  let totalWidth: number = 0;
  let totalHeight: number = 0;
  for (const size of sizes) {
    totalWidth += size.width;
    totalHeight += size.height;
  }
  const averageWidth: number = Math.max(1, totalWidth / count);
  const averageHeight: number = Math.max(1, totalHeight / count);
  const ideal: number = Math.sqrt((count * averageHeight) / averageWidth);
  return clamp(Math.round(ideal), count > 1 ? 2 : 1, count);
}

function entityDegrees(document: ErDocument): Map<string, number> {
  const degrees: Map<string, number> = new Map<string, number>();
  for (const entity of document.entities) {
    degrees.set(entity.id, 0);
  }
  for (const relationship of document.relationships) {
    degrees.set(relationship.left, (degrees.get(relationship.left) ?? 0) + 1);
    degrees.set(relationship.right, (degrees.get(relationship.right) ?? 0) + 1);
  }
  return degrees;
}

function placeEntities(
  document: ErDocument,
  sizes: ReadonlyMap<string, SizedEntity>,
  metrics: ErMetrics,
  gapX?: readonly number[],
): readonly PlacedEntity[] {
  const count: number = document.entities.length;
  const columns: number = columnCount(
    document.entities
      .map((entity: ErEntityLike): SizedEntity => sizes.get(entity.id) as SizedEntity),
  );
  const rows: number = Math.max(1, Math.ceil(count / columns));
  const degrees: Map<string, number> = entityDegrees(document);

  const sourceIndex: Map<string, number> = new Map<string, number>();
  document.entities.forEach((entity: ErEntityLike, index: number): void => {
    sourceIndex.set(entity.id, index);
  });
  const order: readonly ErEntityLike[] = [...document.entities].sort(
    (a: ErEntityLike, b: ErEntityLike): number => {
      const degreeDelta: number = (degrees.get(b.id) ?? 0) - (degrees.get(a.id) ?? 0);
      if (degreeDelta !== 0) {
        return degreeDelta;
      }
      return (sourceIndex.get(a.id) ?? 0) - (sourceIndex.get(b.id) ?? 0);
    },
  );

  interface Cell {
    readonly row: number;
    readonly column: number;
  }
  const cells: Cell[] = [];
  for (let row: number = 0; row < rows; row += 1) {
    for (let column: number = 0; column < columns; column += 1) {
      cells.push({ row, column });
    }
  }
  const centreRow: number = (rows - 1) / 2;
  const centreColumn: number = (columns - 1) / 2;
  const ring = (cell: Cell): number =>
    Math.max(
      Math.abs(cell.row - centreRow),
      Math.abs(cell.column - centreColumn),
    );
  cells.sort(
    (a: Cell, b: Cell): number =>
      ring(a) - ring(b) || b.row - a.row || a.column - b.column,
  );

  const assigned: { readonly entity: ErEntityLike; readonly cell: Cell }[] = [];
  order.forEach((entity: ErEntityLike, index: number): void => {
    const cell: Cell | undefined = cells[index];
    if (cell !== undefined) {
      assigned.push({ entity, cell });
    }
  });

  const columnWidths: number[] = Array.from({ length: columns }, (): number => 0);
  const rowHeights: number[] = Array.from({ length: rows }, (): number => 0);
  for (const item of assigned) {
    const size: SizedEntity = sizes.get(item.entity.id) as SizedEntity;
    columnWidths[item.cell.column] = Math.max(
      columnWidths[item.cell.column],
      size.width,
    );
    rowHeights[item.cell.row] = Math.max(rowHeights[item.cell.row], size.height);
  }

  const columnX: number[] = [];
  let cursorX: number = metrics.margin;
  for (let column: number = 0; column < columns; column += 1) {
    columnX.push(cursorX);
    cursorX += columnWidths[column] + (gapX?.[column] ?? metrics.gridGapX);
  }
  const rowY: number[] = [];
  let cursorY: number = metrics.margin;
  for (let row: number = 0; row < rows; row += 1) {
    rowY.push(cursorY);
    cursorY += rowHeights[row] + metrics.gridGapY;
  }

  const placed: PlacedEntity[] = [];
  for (const item of assigned) {
    const size: SizedEntity = sizes.get(item.entity.id) as SizedEntity;
    placed.push({
      sized: size,
      x: columnX[item.cell.column] + (columnWidths[item.cell.column] - size.width) / 2,
      y: rowY[item.cell.row] + (rowHeights[item.cell.row] - size.height) / 2,
      row: item.cell.row,
      column: item.cell.column,
    });
  }
  // Keep the document's source order in the output, not the degree order.
  return [...placed].sort(
    (a: PlacedEntity, b: PlacedEntity): number =>
      document.entities.findIndex((entity: ErEntityLike): boolean => entity.id === a.sized.id) -
      document.entities.findIndex((entity: ErEntityLike): boolean => entity.id === b.sized.id),
  );
}

/**
 * Routing lanes for one axis: every grid gap (including the outer margins)
 * gets as many lanes as fit with `routeClearance` from both card boundaries
 * and `laneSpacing` between them. More lanes let unrelated relationships keep
 * their own track instead of running together.
 */
function laneSet(
  offsets: readonly number[],
  sizes: readonly number[],
  margin: number,
  metrics: ErMetrics,
): LaneSet {
  interface Interval {
    readonly start: number;
    readonly end: number;
  }
  const intervals: Interval[] = [{ start: 0, end: margin }];
  for (let index: number = 0; index < offsets.length - 1; index += 1) {
    intervals.push({
      start: offsets[index] + sizes[index],
      end: offsets[index + 1],
    });
  }
  const last: number =
    offsets.length === 0
      ? 0
      : offsets[offsets.length - 1] + sizes[sizes.length - 1];
  intervals.push({ start: last, end: last + margin });

  const byGap: number[][] = [];
  const all: number[] = [];
  for (const interval of intervals) {
    const lanes: number[] = [];
    for (
      let position: number = interval.start + metrics.routeClearance;
      position <= interval.end - metrics.routeClearance + 1e-9;
      position += metrics.laneSpacing
    ) {
      lanes.push(position);
    }
    if (lanes.length === 0) {
      lanes.push((interval.start + interval.end) / 2);
    }
    byGap.push(lanes);
    all.push(...lanes);
  }
  return { all, byGap };
}

/**
 * Merge coordinate lists into one sorted, de-duplicated axis. Anchor rows are
 * merged into the routing rows so every port sits exactly on the lattice
 * instead of being reached by an unpenalized jump.
 */
function mergeCoordinates(
  base: readonly number[],
  extra: readonly number[],
): readonly number[] {
  const sorted: number[] = [...base, ...extra].sort(
    (a: number, b: number): number => a - b,
  );
  const output: number[] = [];
  for (const value of sorted) {
    const last: number | undefined = output[output.length - 1];
    if (last === undefined || value - last > 1e-6) {
      output.push(value);
    }
  }
  return output;
}

/**
 * Mark the lattice edges a polyline covers, so later routes know who owns
 * them. Partial edges at a stub are counted for the lattice span they cross.
 */
function claimedEdges(
  points: readonly ErPoint[],
  xs: readonly number[],
  ys: readonly number[],
): readonly string[] {
  const keys: string[] = [];
  const claim = (key: string): void => {
    if (!keys.includes(key)) {
      keys.push(key);
    }
  };
  for (let index: number = 0; index < points.length - 1; index += 1) {
    const a: ErPoint = points[index];
    const b: ErPoint = points[index + 1];
    if (Math.abs(a.y - b.y) < 1e-9) {
      const yi: number = ys.findIndex(
        (value: number): boolean => Math.abs(value - a.y) < 1e-9,
      );
      if (yi === -1) {
        continue;
      }
      const minX: number = Math.min(a.x, b.x);
      const maxX: number = Math.max(a.x, b.x);
      for (let xi: number = 0; xi < xs.length - 1; xi += 1) {
        if (xs[xi] >= minX - 1e-9 && xs[xi + 1] <= maxX + 1e-9) {
          claim(`H:${yi}:${xi}`);
        }
      }
    } else {
      const xi: number = xs.findIndex(
        (value: number): boolean => Math.abs(value - a.x) < 1e-9,
      );
      if (xi === -1) {
        continue;
      }
      const minY: number = Math.min(a.y, b.y);
      const maxY: number = Math.max(a.y, b.y);
      for (let yi: number = 0; yi < ys.length - 1; yi += 1) {
        if (ys[yi] >= minY - 1e-9 && ys[yi + 1] <= maxY + 1e-9) {
          claim(`V:${xi}:${yi}`);
        }
      }
    }
  }
  return keys;
}

function recordOccupancy(
  points: readonly ErPoint[],
  xs: readonly number[],
  ys: readonly number[],
  owners: Map<string, string[]>,
  relationshipId: string,
): void {
  for (const key of claimedEdges(points, xs, ys)) {
    const list: string[] = owners.get(key) ?? [];
    if (!list.includes(relationshipId)) {
      list.push(relationshipId);
    }
    owners.set(key, list);
  }
}

function simplify(points: readonly ErPoint[]): readonly ErPoint[] {
  const output: ErPoint[] = [];
  for (const point of points) {
    const last: ErPoint | undefined = output[output.length - 1];
    if (last !== undefined && Math.abs(last.x - point.x) < 1e-9 && Math.abs(last.y - point.y) < 1e-9) {
      continue;
    }
    while (output.length >= 2) {
      const a: ErPoint = output[output.length - 2];
      const b: ErPoint = output[output.length - 1];
      const collinear =
        (Math.abs(a.x - b.x) < 1e-9 && Math.abs(b.x - point.x) < 1e-9) ||
        (Math.abs(a.y - b.y) < 1e-9 && Math.abs(b.y - point.y) < 1e-9);
      if (!collinear) {
        break;
      }
      output.pop();
    }
    output.push(point);
  }
  return output;
}

function roundedPath(points: readonly ErPoint[], radius: number): string {
  if (points.length === 0) {
    return "";
  }
  const first: ErPoint = points[0];
  let path: string = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let index: number = 1; index < points.length - 1; index += 1) {
    const previous: ErPoint = points[index - 1];
    const current: ErPoint = points[index];
    const next: ErPoint = points[index + 1];
    const inLength: number = Math.hypot(current.x - previous.x, current.y - previous.y);
    const outLength: number = Math.hypot(next.x - current.x, next.y - current.y);
    if (inLength < 1e-9 || outLength < 1e-9) {
      continue;
    }
    const trim: number = Math.min(radius, inLength / 2, outLength / 2);
    if (trim <= 0) {
      continue;
    }
    const before: ErPoint = {
      x: current.x - ((current.x - previous.x) / inLength) * trim,
      y: current.y - ((current.y - previous.y) / inLength) * trim,
    };
    const after: ErPoint = {
      x: current.x + ((next.x - current.x) / outLength) * trim,
      y: current.y + ((next.y - current.y) / outLength) * trim,
    };
    path += ` L ${before.x.toFixed(2)} ${before.y.toFixed(2)}`;
    path += ` Q ${current.x.toFixed(2)} ${current.y.toFixed(2)} ${after.x.toFixed(2)} ${after.y.toFixed(2)}`;
  }
  const last: ErPoint = points[points.length - 1];
  path += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return path;
}

function markerAt(
  kind: ErCardinality,
  x: number,
  y: number,
  ux: number,
  uy: number,
  metrics: ErMetrics,
): ErMarker {
  const at = (distance: number, spread: number): ErPoint => ({
    x: x + ux * distance - uy * spread,
    y: y + uy * distance + ux * spread,
  });
  const tick = (distance: number): ErSegment => {
    const a: ErPoint = at(distance, -metrics.markerTickLength / 2);
    const b: ErPoint = at(distance, metrics.markerTickLength / 2);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  };
  const crowFoot = (): readonly ErSegment[] => {
    const apex: ErPoint = at(metrics.crowFootLength, 0);
    const toes: readonly ErPoint[] = [
      at(0, -metrics.crowFootSpread),
      at(0, 0),
      at(0, metrics.crowFootSpread),
    ];
    return toes.map(
      (toe: ErPoint): ErSegment => ({
        x1: apex.x,
        y1: apex.y,
        x2: toe.x,
        y2: toe.y,
      }),
    );
  };

  switch (kind) {
    case "exactly-one":
      return {
        kind,
        x,
        y,
        ux,
        uy,
        circle: null,
        segments: [tick(metrics.markerTickGap), tick(metrics.markerTickGap * 2.5)],
      };
    case "zero-or-one": {
      const centre: ErPoint = at(metrics.markerTickGap * 2.75, 0);
      return {
        kind,
        x,
        y,
        ux,
        uy,
        circle: { cx: centre.x, cy: centre.y, r: metrics.markerCircleRadius },
        segments: [tick(metrics.markerTickGap)],
      };
    }
    case "one-or-more":
      return {
        kind,
        x,
        y,
        ux,
        uy,
        circle: null,
        segments: [...crowFoot(), tick(metrics.crowFootLength + metrics.markerTickGap)],
      };
    case "zero-or-more": {
      const centre: ErPoint = at(metrics.crowFootLength + metrics.markerTickGap * 1.5, 0);
      return {
        kind,
        x,
        y,
        ux,
        uy,
        circle: { cx: centre.x, cy: centre.y, r: metrics.markerCircleRadius },
        segments: crowFoot(),
      };
    }
  }
}

/**
 * Split one label line at readable boundaries: spaces, dots, underscores and
 * hyphens, plus the lower-to-upper case transition of a camelCase name. The
 * chunks concatenate back to the original text, so wrapping never inserts or
 * drops a character.
 */
function labelChunks(line: string): readonly string[] {
  const chunks: string[] = [];
  let current: string = "";
  for (let index: number = 0; index < line.length; index += 1) {
    const char: string = line[index];
    current += char;
    const next: string = line[index + 1] ?? "";
    const boundary: boolean =
      char === " " ||
      char === "." ||
      char === "_" ||
      char === "-" ||
      (/[a-z0-9]/.test(char) && /[A-Z]/.test(next));
    if (boundary && current.trim() !== "") {
      chunks.push(current);
      current = "";
    }
  }
  if (current !== "") {
    chunks.push(current);
  }
  return chunks;
}

/**
 * Wrap a label at readable boundaries only. A chunk too wide for the chip is
 * hard-split as a last resort, but identifiers are never cut mid-word while a
 * natural break exists.
 */
function wrapErLabel(
  lines: readonly string[],
  maxWidth: number,
  metrics: ErMetrics,
): readonly string[] {
  const output: string[] = [];
  for (const line of lines) {
    let current: string = "";
    for (const chunk of labelChunks(line)) {
      const candidate: string = current + chunk;
      const width: number = measureLineWidth(
        candidate,
        metrics.labelFontSize,
        metrics.labelCharWidth,
      );
      if (current !== "" && width > maxWidth) {
        output.push(current.trimEnd());
        current = chunk;
      } else {
        current = candidate;
      }
    }
    if (current !== "") {
      output.push(current.trimEnd());
    }
  }
  return output.length > 0 ? output : [""];
}

function chipOf(
  text: string,
  lines: readonly string[],
  metrics: ErMetrics,
): { readonly lines: readonly string[]; readonly width: number; readonly height: number } {
  const wrapped: readonly string[] = wrapErLabel(
    lines.length > 0 ? lines : [text],
    metrics.maxLabelWidth,
    metrics,
  );
  const block = measureBlock(
    wrapped,
    metrics.labelFontSize,
    metrics.labelLineHeight,
    metrics.labelCharWidth,
  );
  return {
    lines: wrapped,
    width: block.width + metrics.labelPaddingX * 2,
    height: block.height + metrics.labelPaddingY * 2,
  };
}

interface RouteSegment {
  readonly a: ErPoint;
  readonly b: ErPoint;
}

/**
 * Place one label chip (§17.6). A chip is accepted only when it is attached to
 * its own relationship (covers or abuts one own straight segment), covers no
 * elbow and at most that one own segment, keeps `labelClearance` from every
 * other relationship's segments, every card, every anchor keep-out, and every
 * already placed label, and never sits closer to an unrelated edge than to its
 * own route. The chip first tries its natural wrap, then narrower wraps, so a
 * dense neighbourhood can still hold it. There is no detached fallback:
 * `null` asks the caller to reserve room and retry.
 */
function placeLabel(
  text: string,
  lines: readonly string[],
  points: readonly ErPoint[],
  cards: readonly Rect[],
  placed: readonly Rect[],
  otherSegments: readonly RouteSegment[],
  anchorKeepOuts: readonly Rect[],
  target: ErPoint,
  metrics: ErMetrics,
  candidateOut?: Rect[],
): ErPositionedLabel | null {
  const clearance: number = metrics.labelClearance;
  const ownSegments: RouteSegment[] = [];
  for (let index: number = 0; index < points.length - 1; index += 1) {
    ownSegments.push({ a: points[index], b: points[index + 1] });
  }
  const ownHits = (rect: Rect): number =>
    ownSegments.filter(
      (segment: RouteSegment): boolean =>
        segmentRectDistance(segment.a, segment.b, rect) <= 1e-9,
    ).length;
  const ownDistance = (rect: Rect): number => {
    let best: number = Number.POSITIVE_INFINITY;
    for (const segment of ownSegments) {
      best = Math.min(
        best,
        segmentRectDistance(segment.a, segment.b, rect),
      );
    }
    return best;
  };
  /** A chip never sits on an elbow: own corners stay outside it. */
  const vertexInside = (rect: Rect): boolean =>
    points.some(
      (point: ErPoint, index: number): boolean =>
        index > 0 &&
        index < points.length - 1 &&
        point.x > rect.x + 1e-9 &&
        point.x < rect.x + rect.width - 1e-9 &&
        point.y > rect.y + 1e-9 &&
        point.y < rect.y + rect.height - 1e-9,
    );
  const valid = (rect: Rect): boolean => {
    if (ownHits(rect) > 1 || vertexInside(rect)) {
      return false;
    }
    /*
     * Attachment: the chip covers or abuts one own straight segment, so it
     * always reads as a label of this relationship.
     */
    const own: number = ownDistance(rect);
    if (own > metrics.labelGap + 1e-9) {
      return false;
    }
    for (const card of cards) {
      if (rectDistance(rect, card) < clearance - 1e-9) {
        return false;
      }
    }
    for (const segment of otherSegments) {
      const distance: number = segmentRectDistance(segment.a, segment.b, rect);
      if (distance < clearance - 1e-9) {
        return false;
      }
    }
    for (const keepOut of anchorKeepOuts) {
      if (rectDistance(rect, keepOut) < clearance - 1e-9) {
        return false;
      }
    }
    for (const other of placed) {
      if (rectDistance(rect, other) < clearance - 1e-9) {
        return false;
      }
    }
    return true;
  };

  /*
   * Natural wrap first, then narrower wraps: a shorter chip fits gaps that a
   * wide one cannot, and the design's maxLabelWidth is a maximum.
   */
  /*
   * Narrow wraps stay readable because breaks happen only at dots, case
   * changes and spaces: a chip can never fragment an identifier into letter
   * groups.
   */
  const widths: readonly number[] = [
    metrics.maxLabelWidth,
    Math.min(metrics.maxLabelWidth, 150),
    Math.min(metrics.maxLabelWidth, 120),
    Math.min(metrics.maxLabelWidth, 100),
    Math.min(metrics.maxLabelWidth, 80),
    Math.min(metrics.maxLabelWidth, 60),
    Math.min(metrics.maxLabelWidth, 40),
  ].filter(
    (width: number, index: number, all: readonly number[]): boolean =>
      width > 24 && all.indexOf(width) === index,
  );

  /*
   * Readable boundaries first at every track wide enough to hold an
   * identifier chunk. Only when every readable chip failed does the ladder
   * repeat with a hard character wrap, so a label is never omitted.
   */
  for (let widthIndex: number = 0; widthIndex < widths.length * 2; widthIndex += 1) {
    const width: number = widths[widthIndex % widths.length];
    const hard: boolean = widthIndex >= widths.length;
    if (!hard && width < 120) {
      continue;
    }
    const wrapped: readonly string[] = hard
      ? wrapLines(lines.length > 0 ? lines : [text], {
          maxWidth: width,
          fontSize: metrics.labelFontSize,
          charWidth: metrics.labelCharWidth,
        })
      : wrapErLabel(lines.length > 0 ? lines : [text], width, metrics);
    const block = measureBlock(
      wrapped,
      metrics.labelFontSize,
      metrics.labelLineHeight,
      metrics.labelCharWidth,
    );
    const chip = {
      lines: wrapped,
      width: block.width + metrics.labelPaddingX * 2,
      height: block.height + metrics.labelPaddingY * 2,
    };
    const labelFrom = (rect: Rect): ErPositionedLabel => ({
      text,
      lines: chip.lines,
      x: rect.x,
      y: rect.y,
      width: chip.width,
      height: chip.height,
    });
    const chipAt = (centreX: number, centreY: number): Rect => ({
      x: centreX - chip.width / 2,
      y: centreY - chip.height / 2,
      width: chip.width,
      height: chip.height,
    });

    interface Candidate {
      readonly centreX: number;
      readonly centreY: number;
      readonly score: number;
      readonly order: number;
    }
    const candidates: Candidate[] = [];
    const add = (centreX: number, centreY: number, score: number): void => {
      candidates.push({
        centreX,
        centreY,
        score,
        order: candidates.length,
      });
    };

    const step: number = 8;
    for (let index: number = 0; index < ownSegments.length; index += 1) {
      const a: ErPoint = ownSegments[index].a;
      const b: ErPoint = ownSegments[index].b;
      const horizontal: boolean = Math.abs(a.y - b.y) < 1e-9;
      const length: number = horizontal ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
      if (length < 1) {
        continue;
      }
      const alongExtent: number = horizontal ? chip.width : chip.height;
      const crossExtent: number = horizontal ? chip.height : chip.width;
      const direction: number = horizontal
        ? Math.sign(b.x - a.x)
        : Math.sign(b.y - a.y);
      const min: number = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      const max: number = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
      const targetCoordinate: number = horizontal ? target.x : target.y;
      const targetOnSegment: boolean =
        (horizontal
          ? Math.abs(target.y - a.y) < 1e-9
          : Math.abs(target.x - a.x) < 1e-9) &&
        targetCoordinate >= min - 1e-9 &&
        targetCoordinate <= max + 1e-9;
      const preferred: number = targetOnSegment
        ? targetCoordinate +
          direction * (metrics.markerZone + metrics.labelGap + alongExtent / 2)
        : (min + max) / 2;
      const low: number = min + alongExtent / 2;
      const high: number = max - alongExtent / 2;

      const positions: number[] = [];
      const pushPosition = (value: number): void => {
        if (
          positions.some(
            (existing: number): boolean => Math.abs(existing - value) < 1e-6,
          )
        ) {
          return;
        }
        positions.push(value);
      };
      if (low <= high) {
        pushPosition(clamp(preferred, low, high));
        const reach: number = Math.max(high - low, step);
        for (let delta: number = step; delta <= reach; delta += step) {
          pushPosition(clamp(preferred + delta, low, high));
          pushPosition(clamp(preferred - delta, low, high));
        }
      } else {
        // Shorter than the chip: only a centred slot with overhang exists.
        pushPosition((min + max) / 2);
      }
      /*
       * Sliding just past either end keeps the chip attached (distance <=
       * labelGap) while reaching space the segment itself does not have.
       */
      for (const edgePosition of [
        min - alongExtent / 2,
        min - alongExtent / 2 - metrics.labelGap,
        max + alongExtent / 2,
        max + alongExtent / 2 + metrics.labelGap,
      ]) {
        pushPosition(edgePosition);
      }

      const offsets: readonly number[] = [
        0,
        crossExtent / 2 + metrics.labelGap,
        -(crossExtent / 2 + metrics.labelGap),
      ];
      for (const position of positions) {
        const overhang: number = Math.max(
          0,
          min - (position - alongExtent / 2),
          position + alongExtent / 2 - max,
        );
        for (
          let offsetIndex: number = 0;
          offsetIndex < offsets.length;
          offsetIndex += 1
        ) {
          const offset: number = offsets[offsetIndex];
          const centreX: number = horizontal ? position : a.x + offset;
          const centreY: number = horizontal ? a.y + offset : position;
          add(
            centreX,
            centreY,
            index * 6 +
              (horizontal ? 0 : 100) +
              offsetIndex * 40 +
              overhang * 8 +
              Math.abs(position - preferred) * 0.4 +
              Math.hypot(centreX - target.x, centreY - target.y) * 0.05,
          );
        }
      }
    }

    candidates.sort(
      (p: Candidate, q: Candidate): number =>
        p.score - q.score || p.order - q.order,
    );
    for (const candidate of candidates) {
      const rect: Rect = chipAt(candidate.centreX, candidate.centreY);
      if (valid(rect)) {
        return labelFrom(rect);
      }
      /*
       * Remember attached candidates that only failed on clearance: the
       * caller can reserve such a slot and re-route the runs crossing it.
       */
      if (
        candidateOut !== undefined &&
        candidateOut.length < 12 &&
        ownHits(rect) <= 1 &&
        !vertexInside(rect) &&
        ownDistance(rect) <= metrics.labelGap + 1e-9 &&
        // Only edge clearance can be fixed by re-routing.
        cards.every(
          (card: Rect): boolean => rectDistance(rect, card) >= clearance - 1e-9,
        ) &&
        anchorKeepOuts.every(
          (keepOut: Rect): boolean =>
            rectDistance(rect, keepOut) >= clearance - 1e-9,
        ) &&
        placed.every(
          (other: Rect): boolean => rectDistance(rect, other) >= clearance - 1e-9,
        )
      ) {
        candidateOut.push(rect);
      }
    }
    }
  return null;
}

interface AnchorGroupPlan {
  readonly key: string;
  readonly entityId: string;
  readonly field: string;
  readonly role: ErEndpointRole;
  readonly cardinality: ErCardinality;
  readonly relationshipIndices: readonly number[];
  readonly relationshipIds: readonly string[];
  readonly otherDisplays: readonly string[];
  readonly slot: number;
}

interface AnchorPlan {
  readonly groups: readonly AnchorGroupPlan[];
  /** Anchor count per `${entityId}\u0000${field}`. */
  readonly counts: ReadonlyMap<string, number>;
  /** Group key per `${relationshipIndex}:${role}`. */
  readonly groupKeyByEndpoint: ReadonlyMap<string, string>;
}

interface AnchorAssignment {
  readonly anchors: readonly ErFieldAnchor[];
  readonly byGroupKey: ReadonlyMap<string, ErFieldAnchor>;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function fieldKey(entityId: string, field: string): string {
  return `${entityId}\u0000${field}`;
}

/**
 * Group every relationship endpoint by `(table, field, role, marker type)`.
 * Line style deliberately does not split a group (§17.16).
 */
function planFieldAnchors(
  document: ErDocument,
  resolved: readonly ErResolvedRelationship[],
): AnchorPlan {
  interface MutableGroup {
    readonly key: string;
    readonly entityId: string;
    readonly field: string;
    readonly role: ErEndpointRole;
    readonly cardinality: ErCardinality;
    readonly relationshipIndices: number[];
    readonly relationshipIds: string[];
    readonly otherDisplays: string[];
    slot: number;
  }

  const byKey: Map<string, MutableGroup> = new Map<string, MutableGroup>();
  const groupKeyByEndpoint: Map<string, string> = new Map<string, string>();
  const add = (
    index: number,
    role: ErEndpointRole,
    entityId: string,
    field: string,
    cardinality: ErCardinality,
    otherDisplay: string,
  ): void => {
    const key: string = fieldKey(entityId, field) + `\u0000${role}\u0000${cardinality}`;
    let group: MutableGroup | undefined = byKey.get(key);
    if (group === undefined) {
      group = {
        key,
        entityId,
        field,
        role,
        cardinality,
        relationshipIndices: [],
        relationshipIds: [],
        otherDisplays: [],
        slot: 0,
      };
      byKey.set(key, group);
    }
    group.relationshipIndices.push(index);
    group.relationshipIds.push(document.relationships[index].id);
    group.otherDisplays.push(otherDisplay);
    groupKeyByEndpoint.set(`${index}:${role}`, key);
  };

  document.relationships.forEach((relationship, index: number): void => {
    const fields: ErResolvedRelationship = resolved[index];
    add(
      index,
      "from",
      relationship.left,
      fields.from.field,
      relationship.leftCardinality,
      fields.to.display,
    );
    add(
      index,
      "to",
      relationship.right,
      fields.to.field,
      relationship.rightCardinality,
      fields.from.display,
    );
  });

  const byField: Map<string, MutableGroup[]> = new Map<string, MutableGroup[]>();
  for (const group of byKey.values()) {
    const key: string = fieldKey(group.entityId, group.field);
    const list: MutableGroup[] = byField.get(key) ?? [];
    list.push(group);
    byField.set(key, list);
  }

  const counts: Map<string, number> = new Map<string, number>();
  const groups: MutableGroup[] = [];
  for (const list of byField.values()) {
    /*
     * Deterministic slot order: earliest relationship source line, then the
     * other endpoint's Table.field, then role, then marker type.
     */
    list.sort(
      (a: MutableGroup, b: MutableGroup): number =>
        (a.relationshipIndices[0] ?? 0) - (b.relationshipIndices[0] ?? 0) ||
        compareText(a.otherDisplays[0] ?? "", b.otherDisplays[0] ?? "") ||
        compareText(a.role, b.role) ||
        compareText(a.cardinality, b.cardinality),
    );
    list.forEach((group: MutableGroup, index: number): void => {
      group.slot = index;
    });
    counts.set(fieldKey(list[0].entityId, list[0].field), list.length);
    groups.push(...list);
  }

  return { groups, counts, groupKeyByEndpoint };
}

/**
 * Turn planned groups into anchor points on field left borders. Slots are
 * centred in the grown row, `fieldAnchorSpacing` apart, and clamped inside the
 * row's `fieldPortPadding`.
 */
function assignFieldAnchors(
  plan: AnchorPlan,
  entityById: ReadonlyMap<string, ErPositionedEntity>,
  metrics: ErMetrics,
): AnchorAssignment {
  const anchors: ErFieldAnchor[] = [];
  const byGroupKey: Map<string, ErFieldAnchor> = new Map<string, ErFieldAnchor>();
  let index: number = 0;

  while (index < plan.groups.length) {
    const first: AnchorGroupPlan = plan.groups[index];
    let end: number = index + 1;
    while (
      end < plan.groups.length &&
      plan.groups[end].entityId === first.entityId &&
      plan.groups[end].field === first.field
    ) {
      end += 1;
    }
    const list: readonly AnchorGroupPlan[] = plan.groups.slice(index, end);
    index = end;

    const entity: ErPositionedEntity | undefined = entityById.get(first.entityId);
    if (entity === undefined) {
      continue;
    }
    const row: ErPositionedAttribute | undefined = entity.attributes.find(
      (attribute: ErPositionedAttribute): boolean =>
        attribute.name === first.field,
    );
    const centreY: number =
      row !== undefined
        ? row.y + row.height / 2
        : entity.y + entity.headerHeight / 2;
    const minY: number =
      row !== undefined
        ? row.y + metrics.fieldPortPadding
        : entity.y + metrics.fieldPortPadding;
    const maxY: number =
      row !== undefined
        ? row.y + row.height - metrics.fieldPortPadding
        : entity.y + entity.headerHeight - metrics.fieldPortPadding;

    list.forEach((group: AnchorGroupPlan, slot: number): void => {
      const y: number = clamp(
        centreY +
          (slot - (list.length - 1) / 2) * metrics.fieldAnchorSpacing,
        minY,
        maxY,
      );
      const anchor: ErFieldAnchor = {
        id: `${entity.id}.${group.field}:${group.role}:${group.cardinality}`,
        entityId: entity.id,
        entityName: entity.name,
        field: group.field,
        display: `${entity.name}.${group.field}`,
        role: group.role,
        cardinality: group.cardinality,
        relationshipIds: group.relationshipIds,
        x: entity.x,
        y,
        // Every endpoint sits on a left border, so the marker faces left.
        marker: markerAt(group.cardinality, entity.x, y, -1, 0, metrics),
      };
      anchors.push(anchor);
      byGroupKey.set(group.key, anchor);
    });
  }

  return { anchors, byGroupKey };
}

/**
 * Lay out a parsed ER diagram. All visual numbers come from `metrics`; the
 * result is deterministic for the same document and metrics.
 */
function layoutErOnce(
  document: ErDocument,
  metrics: ErMetrics,
  gapBoost: readonly number[],
): ErLayout {
  if (document.entities.length === 0) {
    return {
      width: 0,
      height: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      entities: [],
      relationships: [],
      fieldAnchors: [],
      routing: "exact",
    };
  }

  const resolved: readonly ErResolvedRelationship[] = resolveErFields(document);
  interface PendingLabel {
    readonly index: number;
    readonly text: string;
    readonly lines: readonly string[];
    readonly chipWidth: number;
    readonly chipHeight: number;
  }
  const pendingLabels: PendingLabel[] = [];
  document.relationships.forEach((relationship: ErRelationship, index: number): void => {
    // The canvas renders A only; B is navigation alias metadata (§17.16).
    const display: string = resolved[index].displayLabel;
    if (display === "") {
      return;
    }
    const chip = chipOf(display, normalizeLabel(display), metrics);
    pendingLabels.push({
      index,
      text: display,
      lines: chip.lines,
      chipWidth: chip.width,
      chipHeight: chip.height,
    });
  });
  pendingLabels.sort(
    (a: PendingLabel, b: PendingLabel): number => a.index - b.index,
  );
  const pendingByIndex: Map<number, PendingLabel> = new Map<number, PendingLabel>();
  for (const pending of pendingLabels) {
    pendingByIndex.set(pending.index, pending);
  }

  const plan: AnchorPlan = planFieldAnchors(document, resolved);

  const sizes: Map<string, SizedEntity> = new Map<string, SizedEntity>();
  for (const entity of document.entities) {
    sizes.set(entity.id, measureEntity(entity, metrics, plan.counts));
  }

  /*
   * Local lane capacity: the column with the most anchor endpoints (the hub)
   * needs enough >= laneSpacing tracks beside its left border for its
   * converged relationships to fan out. Only the gap immediately left of that
   * column widens; every other table gap stays compact.
   */
  const anchorWeightByEntity: Map<string, number> = new Map<string, number>();
  for (const group of plan.groups) {
    anchorWeightByEntity.set(
      group.entityId,
      (anchorWeightByEntity.get(group.entityId) ?? 0) +
        group.relationshipIndices.length,
    );
  }
  const initialPlaced: readonly PlacedEntity[] = placeEntities(
    document,
    sizes,
    metrics,
  );
  const initialColumns: number =
    Math.max(...initialPlaced.map((entity: PlacedEntity): number => entity.column)) + 1;
  const columnWeights: number[] = Array.from(
    { length: initialColumns },
    (): number => 0,
  );
  for (const entity of initialPlaced) {
    columnWeights[entity.column] +=
      anchorWeightByEntity.get(entity.sized.id) ?? 0;
  }
  const gapX: number[] = Array.from(
    { length: Math.max(0, initialColumns - 1) },
    (): number => metrics.gridGapX,
  );
  /*
   * Two relationships can leave one lane in opposite directions, so a column
   * needs about half its anchor count as lanes, plus a small buffer for
   * pass-through routes. Every gap keeps the compact default unless its
   * neighbouring column asks for more.
   */
  let busiestColumn: number = 0;
  for (let column: number = 1; column < columnWeights.length; column += 1) {
    if (columnWeights[column] > columnWeights[busiestColumn]) {
      busiestColumn = column;
    }
  }
  for (let column: number = 1; column < columnWeights.length; column += 1) {
    if (columnWeights[column] <= 0) {
      continue;
    }
    const neededLanes: number = Math.min(12, Math.max(5, Math.ceil(columnWeights[column] / 2)));
    gapX[column - 1] = Math.max(
      gapX[column - 1],
      metrics.routeClearance * 2 + (neededLanes - 1) * metrics.laneSpacing,
    );
  }
  // Local room for labels that could not place on an earlier pass.
  for (let gap: number = 0; gap < gapX.length; gap += 1) {
    gapX[gap] += gapBoost[gap] ?? 0;
  }


  const placed: readonly PlacedEntity[] = placeEntities(
    document,
    sizes,
    metrics,
    gapX,
  );
  const placedById: Map<string, PlacedEntity> = new Map<string, PlacedEntity>();
  for (const entity of placed) {
    placedById.set(entity.sized.id, entity);
  }

  const rows: number = Math.max(...placed.map((entity: PlacedEntity): number => entity.row)) + 1;
  const columns: number =
    Math.max(...placed.map((entity: PlacedEntity): number => entity.column)) + 1;

  const columnWidths: number[] = Array.from({ length: columns }, (): number => 0);
  const rowHeights: number[] = Array.from({ length: rows }, (): number => 0);
  for (const entity of placed) {
    columnWidths[entity.column] = Math.max(columnWidths[entity.column], entity.sized.width);
    rowHeights[entity.row] = Math.max(rowHeights[entity.row], entity.sized.height);
  }
  const columnX: number[] = [];
  let cursorX: number = metrics.margin;
  for (let column: number = 0; column < columns; column += 1) {
    columnX.push(cursorX);
    cursorX += columnWidths[column] + (gapX[column] ?? metrics.gridGapX);
  }
  const rowY: number[] = [];
  let cursorY: number = metrics.margin;
  for (let row: number = 0; row < rows; row += 1) {
    rowY.push(cursorY);
    cursorY += rowHeights[row] + metrics.gridGapY;
  }

  const verticalLanes: LaneSet = laneSet(
    columnX,
    columnWidths,
    metrics.margin,
    metrics,
  );
  const horizontalLanes: LaneSet = laneSet(
    rowY,
    rowHeights,
    metrics.margin,
    metrics,
  );

  const entities: readonly ErPositionedEntity[] = placed.map(
    (entity: PlacedEntity): ErPositionedEntity => ({
      id: entity.sized.id,
      name: entity.sized.name,
      x: entity.x,
      y: entity.y,
      width: entity.sized.width,
      height: entity.sized.height,
      headerHeight: entity.sized.headerHeight,
      nameLines: entity.sized.nameLines,
      attributes: positionAttributes(entity.sized, entity.x, entity.y, metrics),
    }),
  );
  const entityById: Map<string, ErPositionedEntity> = new Map<string, ErPositionedEntity>();
  for (const entity of entities) {
    entityById.set(entity.id, entity);
  }
  const cardRects: readonly Rect[] = entities.map(
    (entity: ErPositionedEntity): Rect => ({
      x: entity.x,
      y: entity.y,
      width: entity.width,
      height: entity.height,
    }),
  );

  const anchorAssignment: AnchorAssignment = assignFieldAnchors(
    plan,
    entityById,
    metrics,
  );
  const fieldAnchors: readonly ErFieldAnchor[] = anchorAssignment.anchors;
  const anchorFor = (
    index: number,
    role: ErEndpointRole,
  ): ErFieldAnchor | null => {
    const groupKey: string | undefined = plan.groupKeyByEndpoint.get(
      `${index}:${role}`,
    );
    if (groupKey === undefined) {
      return null;
    }
    return anchorAssignment.byGroupKey.get(groupKey) ?? null;
  };

  /*
   * Routing coordinates: every grid lane, plus card-adjacent tracks only when
   * they are a full lane from every kept coordinate. Two parallel runs on
   * closer tracks would visually merge, so such a track is not offered.
   */
  const xs: readonly number[] = ((): readonly number[] => {
    const kept: number[] = [...verticalLanes.all].sort(
      (a: number, b: number): number => a - b,
    );
    const extras: number[] = entities
      .flatMap((entity: ErPositionedEntity): readonly number[] =>
        [0, 1, 2].map(
          (step: number): number =>
            entity.x - metrics.routeClearance - step * metrics.laneSpacing,
        ),
      )
      .sort((a: number, b: number): number => a - b);
    for (const value of extras) {
      if (
        kept.every(
          (existing: number): boolean =>
            Math.abs(existing - value) >= metrics.laneSpacing - 1e-9,
        )
      ) {
        kept.push(value);
      }
    }
    return kept.sort((a: number, b: number): number => a - b);
  })();
  const ys: readonly number[] = mergeCoordinates(
    horizontalLanes.all,
    fieldAnchors.map((anchor: ErFieldAnchor): number => anchor.y),
  );

  /**
   * Parallel lattice edges closer than `laneSpacing` to `key`. A run on one
   * of them would visually merge with a run on the other.
   */
  const parallelKeys = (key: string): readonly string[] => {
    const parts: string[] = key.split(":");
    const horizontal: boolean = parts[0] === "H";
    const xi: number = horizontal ? Number(parts[2]) : Number(parts[1]);
    const yi: number = horizontal ? Number(parts[1]) : Number(parts[2]);
    const keys: string[] = [];
    const values: readonly number[] = horizontal ? ys : xs;
    const own: number = horizontal ? yi : xi;
    const index: number = horizontal ? xi : yi;
    for (const direction of [-1, 1]) {
      for (
        let other: number = own + direction;
        other >= 0 && other < values.length;
        other += direction
      ) {
        if (
          Math.abs(values[other] - values[own]) >=
          metrics.laneSpacing - 1e-9
        ) {
          break;
        }
        keys.push(horizontal ? `H:${other}:${index}` : `V:${index}:${other}`);
      }
    }
    return keys;
  };

  /** Anchor ids owned by each relationship, for intentional bundling. */
  const anchorIdsByRelationship: Map<string, Set<string>> = new Map<
    string,
    Set<string>
  >();
  document.relationships.forEach((relationship, index: number): void => {
    const ids: Set<string> = new Set<string>();
    const from: ErFieldAnchor | null = anchorFor(index, "from");
    const to: ErFieldAnchor | null = anchorFor(index, "to");
    if (from !== null) {
      ids.add(from.id);
    }
    if (to !== null) {
      ids.add(to.id);
    }
    anchorIdsByRelationship.set(relationship.id, ids);
  });
  const sharesAnchor = (a: string, b: string): boolean => {
    const first: Set<string> | undefined = anchorIdsByRelationship.get(a);
    const second: Set<string> | undefined = anchorIdsByRelationship.get(b);
    if (first === undefined || second === undefined) {
      return false;
    }
    for (const anchor of first) {
      if (second.has(anchor)) {
        return true;
      }
    }
    return false;
  };

  /*
   * Exit lane per endpoint: relationships that converge on one anchor take
   * distinct lanes, alternating vertical direction, so a 17-way hub fans out
   * deterministically instead of competing for the nearest lane. The stub
   * along the anchor row is the only shared part.
   */
  const indexById: Map<string, number> = new Map<string, number>();
  document.relationships.forEach((relationship, index: number): void => {
    indexById.set(relationship.id, index);
  });
  const exitLaneByEndpoint: Map<string, number> = new Map<string, number>();
  for (const group of plan.groups) {
    const anchor: ErFieldAnchor | undefined = anchorAssignment.byGroupKey.get(group.key);
    if (anchor === undefined) {
      continue;
    }
    // Every track left of the border within one trunk length, nearest first.
    const lanes: readonly number[] = xs
      .filter(
        (value: number): boolean =>
          value <= anchor.x - metrics.routeClearance + 1e-9 &&
          value >= anchor.x - ER_ANCHOR_STUB_DISTANCE - 1e-9,
      )
      .sort((a: number, b: number): number => b - a);
    if (lanes.length === 0) {
      continue;
    }
    group.relationshipIds.forEach((id: string, rank: number): void => {
      const index: number | undefined = indexById.get(id);
      if (index === undefined) {
        return;
      }
      exitLaneByEndpoint.set(
        `${index}:${group.role}`,
        lanes[Math.floor(rank / 2) % lanes.length],
      );
    });
  }

  /*
   * Large documents (the capped 256-entity case) cannot afford a full
   * lattice search per relationship. The fast router keeps every segment on
   * a lane, so a route still never crosses or crowds a card, but it picks
   * lanes by relationship index instead of searching.
   */
  const fastRouting: boolean =
    document.entities.length > ER_FAST_ROUTING_ENTITY_LIMIT ||
    document.relationships.length > ER_FAST_ROUTING_RELATIONSHIP_LIMIT;

  const fastRoute = (
    relationship: ErRelationship,
    index: number,
    fromAnchor: ErFieldAnchor,
    toAnchor: ErFieldAnchor,
  ): readonly ErPoint[] => {
    const fromColumn: number = placedById.get(relationship.left)?.column ?? 0;
    const toColumn: number = placedById.get(relationship.right)?.column ?? 0;
    const startLanes: readonly number[] = verticalLanes.byGap[fromColumn] ?? [];
    const endLanes: readonly number[] = verticalLanes.byGap[toColumn] ?? [];
    const startLane: number =
      startLanes[index % Math.max(1, startLanes.length)] ??
      fromAnchor.x - metrics.routeClearance;
    const endLane: number =
      endLanes[(index + 1) % Math.max(1, endLanes.length)] ??
      toAnchor.x - metrics.routeClearance;
    if (relationship.left === relationship.right) {
      return simplify([
        { x: fromAnchor.x, y: fromAnchor.y },
        { x: startLane, y: fromAnchor.y },
        { x: startLane, y: toAnchor.y },
        { x: toAnchor.x, y: toAnchor.y },
      ]);
    }
    const middleY: number = (fromAnchor.y + toAnchor.y) / 2;
    const rowCandidates: readonly number[] = [...horizontalLanes.all].sort(
      (a: number, b: number): number =>
        Math.abs(a - middleY) - Math.abs(b - middleY) || a - b,
    );
    const rowLane: number =
      rowCandidates[index % Math.min(3, Math.max(1, rowCandidates.length))] ??
      middleY;
    return simplify([
      { x: fromAnchor.x, y: fromAnchor.y },
      { x: startLane, y: fromAnchor.y },
      { x: startLane, y: rowLane },
      { x: endLane, y: rowLane },
      { x: endLane, y: toAnchor.y },
      { x: toAnchor.x, y: toAnchor.y },
    ]);
  };

  /*
   * Precompute which lattice edges are unusable. An edge is blocked when it
   * passes through a card or comes closer than `routeClearance` to one: anchor
   * rows sit inside card row bands, so a horizontal move along one can skim a
   * neighbouring card even when it does not cross it.
   */
  const blockedHorizontal: Set<string> = new Set<string>();
  const blockedVertical: Set<string> = new Set<string>();
  const tooCloseToCard = (a: ErPoint, b: ErPoint): boolean => {
    for (const card of cardRects) {
      const minX: number = Math.min(a.x, b.x);
      const maxX: number = Math.max(a.x, b.x);
      const minY: number = Math.min(a.y, b.y);
      const maxY: number = Math.max(a.y, b.y);
      const dx: number = Math.max(card.x - maxX, minX - (card.x + card.width), 0);
      const dy: number = Math.max(card.y - maxY, minY - (card.y + card.height), 0);
      if (Math.hypot(dx, dy) < metrics.routeClearance - 1e-6) {
        return true;
      }
    }
    return false;
  };
  for (let yi: number = 0; yi < ys.length; yi += 1) {
    for (let xi: number = 0; xi < xs.length - 1; xi += 1) {
      if (
        tooCloseToCard(
          { x: xs[xi], y: ys[yi] },
          { x: xs[xi + 1], y: ys[yi] },
        )
      ) {
        blockedHorizontal.add(`H:${yi}:${xi}`);
      }
    }
  }
  for (let xi: number = 0; xi < xs.length; xi += 1) {
    for (let yi: number = 0; yi < ys.length - 1; yi += 1) {
      if (
        tooCloseToCard(
          { x: xs[xi], y: ys[yi] },
          { x: xs[xi], y: ys[yi + 1] },
        )
      ) {
        blockedVertical.add(`V:${xi}:${yi}`);
      }
    }
  }

  /*
   * Marker keep-outs for routing: the drawn cardinality geometry at every
   * anchor. A route may cross its own anchors' markers (the stub leaves
   * through them) but never another relationship's (§17.6).
   */
  interface MarkerKeepOut {
    readonly anchorId: string;
    readonly rect: Rect;
  }
  const markerKeepOuts: readonly MarkerKeepOut[] = fieldAnchors.map(
    (anchor: ErFieldAnchor): MarkerKeepOut => {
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
        const circle = anchor.marker.circle;
        minX = Math.min(minX, circle.cx - circle.r);
        maxX = Math.max(maxX, circle.cx + circle.r);
        minY = Math.min(minY, circle.cy - circle.r);
        maxY = Math.max(maxY, circle.cy + circle.r);
      }
      return {
        anchorId: anchor.id,
        rect: {
          x: minX,
          y: minY,
          width: Math.max(0, maxX - minX),
          height: Math.max(0, maxY - minY),
        },
      };
    },
  );

  /*
   * Label keep-outs are the drawn marker geometry (plus labelClearance in the
   * checks), not a square around the anchor: the marker is wide but shallow,
   * so a square would block rows that are visually free.
   */
  const anchorKeepOuts: readonly Rect[] = fieldAnchors.map(
    (anchor: ErFieldAnchor): Rect => {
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
  interface RouteOptions {
    /** Plan a path as if no other relationship had routed yet. */
    readonly ignoreOccupancy?: boolean;
    /** Keep one lane from any occupied parallel edge. */
    readonly hardParallel?: boolean;
    /** Strongly prefer a corridor with no close parallel run. */
    readonly quiet?: boolean;
    /** Allow temporary sharing, priced by present and history congestion. */
    readonly soft?: boolean;
    readonly presentPenalty?: number;
    readonly history?: ReadonlyMap<string, number>;
  }

  /*
   * Static search lookups, computed once: which anchors' markers touch each
   * lattice edge, and which parallel edges are closer than one lane. Checking
   * them per move as a short list beats scanning every marker or coordinate.
   */
  const edgeMarkers: Map<string, string[]> = new Map<string, string[]>();
  const addEdgeMarker = (key: string, anchorId: string): void => {
    const list: string[] = edgeMarkers.get(key) ?? [];
    if (!list.includes(anchorId)) {
      list.push(anchorId);
    }
    edgeMarkers.set(key, list);
  };
  for (const keepOut of markerKeepOuts) {
    const rect: Rect = keepOut.rect;
    for (let yi: number = 0; yi < ys.length; yi += 1) {
      if (ys[yi] < rect.y - 1e-9 || ys[yi] > rect.y + rect.height + 1e-9) {
        continue;
      }
      for (let xi: number = 0; xi < xs.length - 1; xi += 1) {
        if (
          xs[xi + 1] < rect.x - 1e-9 ||
          xs[xi] > rect.x + rect.width + 1e-9
        ) {
          continue;
        }
        addEdgeMarker(`H:${yi}:${xi}`, keepOut.anchorId);
      }
    }
    for (let xi: number = 0; xi < xs.length; xi += 1) {
      if (xs[xi] < rect.x - 1e-9 || xs[xi] > rect.x + rect.width + 1e-9) {
        continue;
      }
      for (let yi: number = 0; yi < ys.length - 1; yi += 1) {
        if (
          ys[yi + 1] < rect.y - 1e-9 ||
          ys[yi] > rect.y + rect.height + 1e-9
        ) {
          continue;
        }
        addEdgeMarker(`V:${xi}:${yi}`, keepOut.anchorId);
      }
    }
  }

  const closeColumns: number[][] = xs.map((value: number, xi: number): number[] => {
    const list: number[] = [];
    for (let other: number = 0; other < xs.length; other += 1) {
      if (
        other !== xi &&
        Math.abs(xs[other] - value) < metrics.laneSpacing - 1e-9
      ) {
        list.push(other);
      }
    }
    return list;
  });
  const closeRows: number[][] = ys.map((value: number, yi: number): number[] => {
    const list: number[] = [];
    for (let other: number = 0; other < ys.length; other += 1) {
      if (
        other !== yi &&
        Math.abs(ys[other] - value) < metrics.laneSpacing - 1e-9
      ) {
        list.push(other);
      }
    }
    return list;
  });

  /*
   * Reusable A* buffers. The search runs once per relationship and many times
   * per layout, so the arrays and the binary heap are allocated once and
   * refilled instead of rebuilt per call.
   */
  const searchStateCount: number = xs.length * ys.length * 3;
  const searchDistance: Float64Array = new Float64Array(searchStateCount);
  const searchPrevious: Int32Array = new Int32Array(searchStateCount);
  const searchClosed: Uint8Array = new Uint8Array(searchStateCount);
  const heapEstimate: number[] = [];
  const heapOrder: number[] = [];
  const heapState: number[] = [];

  const heapLess = (a: number, b: number): boolean =>
    heapEstimate[a] < heapEstimate[b] ||
    (heapEstimate[a] === heapEstimate[b] && heapOrder[a] < heapOrder[b]);

  const heapSwap = (a: number, b: number): void => {
    const estimate: number = heapEstimate[a];
    heapEstimate[a] = heapEstimate[b];
    heapEstimate[b] = estimate;
    const order: number = heapOrder[a];
    heapOrder[a] = heapOrder[b];
    heapOrder[b] = order;
    const state: number = heapState[a];
    heapState[a] = heapState[b];
    heapState[b] = state;
  };

  const heapPush = (estimate: number, order: number, state: number): void => {
    let index: number = heapState.length;
    heapEstimate.push(estimate);
    heapOrder.push(order);
    heapState.push(state);
    while (index > 0) {
      const parent: number = (index - 1) >> 1;
      if (!heapLess(index, parent)) {
        break;
      }
      heapSwap(index, parent);
      index = parent;
    }
  };

  const heapPop = (): number => {
    const top: number = heapState[0];
    const last: number = heapState.length - 1;
    if (last > 0) {
      heapSwap(0, last);
    }
    heapEstimate.pop();
    heapOrder.pop();
    heapState.pop();
    let index: number = 0;
    for (;;) {
      const left: number = index * 2 + 1;
      const right: number = left + 1;
      let smallest: number = index;
      if (left < heapState.length && heapLess(left, smallest)) {
        smallest = left;
      }
      if (right < heapState.length && heapLess(right, smallest)) {
        smallest = right;
      }
      if (smallest === index) {
        break;
      }
      heapSwap(index, smallest);
      index = smallest;
    }
    return top;
  };

  const routeOnce = (
    request: RouteRequest,
    options?: RouteOptions,
  ): readonly ErPoint[] | null => {
    const nx: number = xs.length;
    const ny: number = ys.length;
    /*
     * The horizontal stub always ends at the lane nearest the card. Diverge
     * into another lane only after a vertical move, so two endpoints that
     * intentionally share an anchor share exactly the stub, never a lane run.
     */
    const startLane: number = nearestIndex(
      xs,
      request.startChannels[request.startChannels.length - 1] ?? request.start.x,
    );
    const endLane: number = nearestIndex(
      xs,
      request.endChannels[request.endChannels.length - 1] ?? request.end.x,
    );
    const startRowIndex: number = nearestIndex(ys, request.start.y);
    const endRowIndex: number = nearestIndex(ys, request.end.y);

    searchDistance.fill(Number.POSITIVE_INFINITY);
    searchPrevious.fill(-1);
    searchClosed.fill(0);
    heapEstimate.length = 0;
    heapOrder.length = 0;
    heapState.length = 0;
    let order: number = 0;

    const stateOf = (xi: number, yi: number, direction: number): number =>
      (yi * nx + xi) * 3 + direction;
    const xiOf = (state: number): number => Math.floor(state / 3) % nx;
    const yiOf = (state: number): number => Math.floor(state / (3 * nx));
    const directionOf = (state: number): number => state % 3;
    /** Admissible estimate: Manhattan distance to the end anchor. */
    const heuristic = (xi: number, yi: number): number =>
      Math.abs(xs[xi] - request.end.x) + Math.abs(ys[yi] - request.end.y);

    const relax = (state: number, cost: number, parent: number): void => {
      if (cost + 1e-9 < searchDistance[state]) {
        searchDistance[state] = cost;
        searchPrevious[state] = parent;
        heapPush(cost + heuristic(xiOf(state), yiOf(state)), order, state);
        order += 1;
      }
    };

    const ignoreOccupancy: boolean = options?.ignoreOccupancy === true;
    const ownAnchors: ReadonlySet<string> | undefined =
      anchorIdsByRelationship.get(request.relationshipId);

    /*
     * The stub ends at the nearest lane; a route changes lanes only after a
     * vertical move, where the hard/occupancy rules apply.
     */
    if (request.startHorizontal) {
      relax(
        stateOf(startLane, startRowIndex, 1),
        Math.abs(xs[startLane] - request.start.x),
        -1,
      );
    } else {
      for (let xi: number = 0; xi < nx; xi += 1) {
        relax(
          stateOf(xi, startRowIndex, 2),
          Math.abs(xs[xi] - request.start.x),
          -1,
        );
      }
    }

    const consider = (
      entryCost: number,
      entryDirection: number,
      parentState: number,
      nxi: number,
      nyi: number,
      direction: number,
      length: number,
      key: string,
    ): void => {
      const blocked: boolean =
        direction === 1
          ? blockedHorizontal.has(key)
          : blockedVertical.has(key);
      if (blocked) {
        return;
      }
      const owners: readonly string[] = ignoreOccupancy
        ? []
        : (occupancy.get(key) ?? []);
      const nextX: number = xs[nxi];
      const nextY: number = ys[nyi];
      /*
       * The only permitted shared runs are inside the exit stub zone of an
       * anchor this relationship shares with every owner: converged
       * endpoints fan out there, then reserve their edges exclusively
       * (§17.6). The zone is bounded, so a bundle can never run a lane.
       */
      const inStubZone = (anchor: ErPoint): boolean =>
        direction === 1 &&
        Math.abs(nextY - anchor.y) < 1e-9 &&
        Math.abs(ys[nyi] - anchor.y) < 1e-9 &&
        Math.min(nextX, xs[nxi]) >=
          anchor.x - ER_ANCHOR_STUB_DISTANCE - 1e-9 &&
        Math.max(nextX, xs[nxi]) <= anchor.x + 1e-9;
      const stubEdge: boolean =
        owners.length > 0 &&
        owners.every((owner: string): boolean =>
          sharesAnchor(request.relationshipId, owner),
        ) &&
        (inStubZone(request.start) || inStubZone(request.end));
      const soft: boolean = options?.soft === true;
      if (owners.length > 0 && !stubEdge && !soft) {
        return;
      }
      let congestion: number = 0;
      if (soft && !stubEdge && owners.length > 0) {
        const present: number = options?.presentPenalty ?? 0;
        congestion += present * owners.length;
        congestion += (options?.history?.get(key) ?? 0) * present * 2;
      }

      /*
       * Parallel runs of different relationships keep laneSpacing: never ride
       * a coordinate closer than one lane to an occupied parallel edge.
       */
      const edgeX: number = Math.min(xiOf(parentState), nxi);
      const edgeY: number = Math.min(yiOf(parentState), nyi);
      const parallelOccupied: boolean =
        !ignoreOccupancy &&
        (direction === 1
          ? closeRows[nyi].some(
              (row: number): boolean =>
                (occupancy.get(`H:${row}:${edgeX}`) ?? []).length > 0,
            )
          : closeColumns[nxi].some(
              (column: number): boolean =>
                (occupancy.get(`V:${column}:${edgeY}`) ?? []).length > 0,
            ));
      /*
       * A run never crosses another relationship's cardinality marker; the
       * request's own anchor markers are the stub it leaves through.
       */
      const inTrunk: boolean =
        direction === 1 &&
        (inStubZone(request.start) || inStubZone(request.end));
      if (parallelOccupied && !inTrunk && options?.hardParallel === true) {
        return;
      }

      const quietCost: number =
        parallelOccupied && !inTrunk && options?.quiet === true
          ? metrics.laneSpacing * 1000
          : 0;


      for (const reserved of labelReservations) {
        if (
          segmentTouchesRect(
            { x: xs[nxi], y: ys[nyi] },
            { x: nextX, y: nextY },
            reserved,
          )
        ) {
          return;
        }
      }
      const touching: readonly string[] = edgeMarkers.get(key) ?? [];
      if (
        touching.some(
          (anchorId: string): boolean =>
            ownAnchors === undefined || !ownAnchors.has(anchorId),
        )
      ) {
        return;
      }
      relax(
        stateOf(nxi, nyi, direction),
        entryCost +
          length +
          (parallelOccupied && !inTrunk ? metrics.laneSpacing * 8 : 0) +
          congestion +
          quietCost +
          (entryDirection !== 0 && entryDirection !== direction
            ? metrics.bendPenalty
            : 0),
        parentState,
      );
    };

    let bestState: number = -1;
    let bestCost: number = Number.POSITIVE_INFINITY;
    while (heapState.length > 0) {
      const state: number = heapPop();
      if (searchClosed[state] === 1) {
        continue;
      }
      searchClosed[state] = 1;
      const cost: number = searchDistance[state];
      if (cost >= bestCost - 1e-9) {
        break;
      }
      const xi: number = xiOf(state);
      const yi: number = yiOf(state);
      const direction: number = directionOf(state);

      const goalReached: boolean = request.endHorizontal
        ? yi === endRowIndex && xi === endLane
        : xi === nearestIndex(xs, request.end.x) && yi === endRowIndex;
      if (goalReached) {
        const finalMove: number = request.endHorizontal
          ? Math.abs(xs[xi] - request.end.x)
          : Math.abs(ys[yi] - request.end.y);
        const bend: number =
          direction !== 0 &&
          ((request.endHorizontal && direction === 2) ||
            (!request.endHorizontal && direction === 1))
            ? metrics.bendPenalty
            : 0;
        const total: number = cost + finalMove + bend;
        if (total < bestCost - 1e-9) {
          bestCost = total;
          bestState = state;
        }
      }

      if (xi + 1 < nx) {
        consider(cost, direction, state, xi + 1, yi, 1, xs[xi + 1] - xs[xi], `H:${yi}:${xi}`);
      }
      if (xi - 1 >= 0) {
        consider(cost, direction, state, xi - 1, yi, 1, xs[xi] - xs[xi - 1], `H:${yi}:${xi - 1}`);
      }
      if (yi + 1 < ny) {
        consider(cost, direction, state, xi, yi + 1, 2, ys[yi + 1] - ys[yi], `V:${xi}:${yi}`);
      }
      if (yi - 1 >= 0) {
        consider(cost, direction, state, xi, yi - 1, 2, ys[yi] - ys[yi - 1], `V:${xi}:${yi - 1}`);
      }
    }

    if (bestState === -1) {
      return null;
    }

    const chain: number[] = [];
    let cursor: number = bestState;
    while (cursor !== -1) {
      chain.push(cursor);
      cursor = searchPrevious[cursor];
    }
    chain.reverse();

    const points: ErPoint[] = [request.start];
    const first: number = chain[0] ?? bestState;
    if (request.startHorizontal) {
      points.push({ x: xs[xiOf(first)], y: request.start.y });
    } else {
      points.push({ x: request.start.x, y: ys[yiOf(first)] });
    }
    for (const state of chain) {
      points.push({ x: xs[xiOf(state)], y: ys[yiOf(state)] });
    }
    const lastState: number = chain[chain.length - 1] ?? bestState;
    if (request.endHorizontal) {
      points.push({ x: xs[xiOf(lastState)], y: request.end.y });
      points.push(request.end);
    } else {
      points.push({ x: request.end.x, y: ys[yiOf(lastState)] });
      points.push(request.end);
    }
    const simplified: readonly ErPoint[] = simplify(points);

    // A planning pass must not claim lanes for the relationship it plans.
    if (!ignoreOccupancy) {
      recordOccupancy(simplified, xs, ys, occupancy, request.relationshipId);
    }

    return simplified;
  };

  interface RawRelationshipRoute {
    readonly index: number;
    readonly selfLoop: boolean;
    points: readonly ErPoint[];
  }

  const routes: RawRelationshipRoute[] = [];
  /** Lane ownership: each lattice edge records the relationships using it. */
  const occupancy: Map<string, string[]> = new Map<string, string[]>();
  /** Chip rects reserved for labels; later routes keep clear of them. */
  const labelReservations: Rect[] = [];
  document.relationships.forEach((relationship: ErRelationship, index: number): void => {
    const fromAnchor: ErFieldAnchor | null = anchorFor(index, "from");
    const toAnchor: ErFieldAnchor | null = anchorFor(index, "to");
    if (fromAnchor === null || toAnchor === null) {
      routes.push({ index, selfLoop: false, points: [] });
      return;
    }

    if (fastRouting) {
      routes.push({
        index,
        selfLoop: relationship.left === relationship.right,
        points: fastRoute(relationship, index, fromAnchor, toAnchor),
      });
      return;
    }

    /*
     * Non-self relationships are routed by the solver below, and self loops
     * after it so they can step around the reserved runs.
     */
    routes.push({
      index,
      selfLoop: relationship.left === relationship.right,
      points: [],
    });
  });

  /**
   * Label-space reservation hook, installed by the solver: reserve a chip rect,
   * rip up the runs that cross it, and re-route them around it.
   */
  let rerouteAroundLabel: ((rect: Rect) => readonly number[] | null) | null = null;
  /** True when the bounded exact solver produced the drawn routes. */
  let solvedExact: boolean = false;
  /** Move one relationship itself to a quieter route, for a stuck label. */
  let rerouteSelf: ((index: number) => boolean) | null = null;
  /** Detour a stuck relationship through open space so its label fits. */
  let detourForLabel: ((index: number) => boolean) | null = null;

  if (!fastRouting) {
    interface RouteJob {
      readonly index: number;
      readonly relationshipId: string;
      readonly request: RouteRequest;
      readonly distance: number;
    }

    /*
     * Every non-self relationship is a job. One exclusive pass routes them in
     * source order; only a conflict triggers the bounded guided rip-up, and a
     * final planning pass keeps the layout contained if that cannot converge.
     */
    const jobs: RouteJob[] = [];
    document.relationships.forEach(
      (relationship: ErRelationship, index: number): void => {
        if (relationship.left === relationship.right) {
          return;
        }
        const fromAnchor: ErFieldAnchor | null = anchorFor(index, "from");
        const toAnchor: ErFieldAnchor | null = anchorFor(index, "to");
        if (fromAnchor === null || toAnchor === null) {
          return;
        }
        const fromEntity: ErPositionedEntity | undefined = entityById.get(
          relationship.left,
        );
        const toEntity: ErPositionedEntity | undefined = entityById.get(
          relationship.right,
        );
        jobs.push({
          index,
          relationshipId: relationship.id,
          distance:
            Math.abs(fromAnchor.x - toAnchor.x) +
            Math.abs(fromAnchor.y - toAnchor.y),
          request: {
            relationshipId: relationship.id,
            start: { x: fromAnchor.x, y: fromAnchor.y },
            startHorizontal: true,
            startChannels: [
              exitLaneByEndpoint.get(`${index}:from`) ??
                (fromEntity?.x ?? fromAnchor.x) - metrics.routeClearance,
            ],
            end: { x: toAnchor.x, y: toAnchor.y },
            endHorizontal: true,
            endChannels: [
              exitLaneByEndpoint.get(`${index}:to`) ??
                (toEntity?.x ?? toAnchor.x) - metrics.routeClearance,
            ],
          },
        });
      },
    );

    /** Undo one relationship's claims so a rip-up can retry it. */
    const removeOccupancy = (relationshipId: string): void => {
      for (const [key, owners] of occupancy) {
        const kept: string[] = owners.filter(
          (owner: string): boolean => owner !== relationshipId,
        );
        if (kept.length === 0) {
          occupancy.delete(key);
        } else {
          occupancy.set(key, kept);
        }
      }
    };

    const routeExclusive = (
      order: readonly RouteJob[],
    ): Map<number, readonly ErPoint[]> | null => {
      occupancy.clear();
      labelReservations.length = 0;
      const routed: Map<number, readonly ErPoint[]> = new Map<
        number,
        readonly ErPoint[]
      >();
      for (const job of order) {
        const points: readonly ErPoint[] | null = routeOnce(job.request);
        if (points === null) {
          return null;
        }
        routed.set(job.index, points);
      }
      return routed;
    };

    /*
     * Guided rip-up: when a job fails, plan the path it would take with the
     * lanes empty, find the routed relationships that plan conflicts with, and
     * rip them up. Both are retried, so the conflicting group is resolved
     * instead of cycling between unrelated routes.
     */
    const routeGuided = (
      order: readonly RouteJob[],
      budget: number,
    ): Map<number, readonly ErPoint[]> | null => {
      occupancy.clear();
      labelReservations.length = 0;
      const routed: Map<number, readonly ErPoint[]> = new Map<
        number,
        readonly ErPoint[]
      >();
      const queue: RouteJob[] = [...order];
      for (let step: number = 0; step < budget && queue.length > 0; step += 1) {
        const job: RouteJob = queue.shift() as RouteJob;
        const points: readonly ErPoint[] | null = routeOnce(job.request);
        if (points !== null) {
          routed.set(job.index, points);
          continue;
        }
        const dream: readonly ErPoint[] | null = routeOnce(job.request, {
          ignoreOccupancy: true,
        });
        if (dream === null) {
          return null;
        }
        const victims: RouteJob[] = [];
        for (const key of claimedEdges(dream, xs, ys)) {
          for (const edgeKey of [key, ...parallelKeys(key)]) {
            for (const owner of occupancy.get(edgeKey) ?? []) {
              const candidate: RouteJob | undefined = jobs.find(
                (entry: RouteJob): boolean => entry.relationshipId === owner,
              );
              if (
                candidate !== undefined &&
                routed.has(candidate.index) &&
                !victims.includes(candidate)
              ) {
                victims.push(candidate);
              }
            }
          }
        }
        if (victims.length === 0) {
          return null;
        }
        for (const victim of victims) {
          removeOccupancy(victim.relationshipId);
          routed.delete(victim.index);
        }
        queue.unshift(...victims, job);
      }
      return queue.length === 0 ? routed : null;
    };

    const anchorById: Map<string, ErFieldAnchor> = new Map<string, ErFieldAnchor>();
    for (const anchor of fieldAnchors) {
      anchorById.set(anchor.id, anchor);
    }

    /** True when an edge is only the shared exit stub of all its owners. */
    const isStubEdge = (key: string, owners: readonly string[]): boolean => {
      if (owners.length === 0) {
        return false;
      }
      let shared: Set<string> | null = null;
      for (const owner of owners) {
        const ids: ReadonlySet<string> | undefined =
          anchorIdsByRelationship.get(owner);
        if (ids === undefined) {
          return false;
        }
        shared =
          shared === null
            ? new Set<string>(ids)
            : new Set<string>(
                [...shared].filter((id: string): boolean => ids.has(id)),
              );
        if (shared.size === 0) {
          return false;
        }
      }
      if (shared === null) {
        return false;
      }
      const parts: string[] = key.split(":");
      const horizontal: boolean = parts[0] === "H";
      // Keys are `H:${yi}:${xi}` and `V:${xi}:${yi}` (recordOccupancy).
      const xi: number = horizontal ? Number(parts[2]) : Number(parts[1]);
      const yi: number = horizontal ? Number(parts[1]) : Number(parts[2]);
      const x1: number = xs[xi];
      const x2: number = horizontal ? xs[xi + 1] : xs[xi];
      const y1: number = ys[yi];
      const y2: number = horizontal ? ys[yi] : ys[yi + 1];
      for (const id of shared) {
        const anchor: ErFieldAnchor | undefined = anchorById.get(id);
        if (anchor === undefined) {
          continue;
        }
        if (
          !horizontal ||
          Math.abs(y1 - anchor.y) > 1e-9 ||
          Math.abs(y2 - anchor.y) > 1e-9 ||
          Math.min(x1, x2) < anchor.x - ER_ANCHOR_STUB_DISTANCE - 1e-9 ||
          Math.max(x1, x2) > anchor.x + 1e-9
        ) {
          continue;
        }
        return true;
      }
      return false;
    };

    const routeNegotiated = (
      order: readonly RouteJob[],
    ): Map<number, readonly ErPoint[]> | null => {
      const history: Map<string, number> = new Map<string, number>();
      for (let iteration: number = 0; iteration < 8; iteration += 1) {
        occupancy.clear();
        const routed: Map<number, readonly ErPoint[]> = new Map<
          number,
          readonly ErPoint[]
        >();
        let failed: boolean = false;
        for (const job of order) {
          const points: readonly ErPoint[] | null = routeOnce(job.request, {
            soft: true,
            presentPenalty: 240 + iteration * 60,
            history,
          });
          if (points === null) {
            failed = true;
            break;
          }
          routed.set(job.index, points);
        }
        if (failed) {
          continue;
        }
        const congested: string[] = [];
        for (const [key, owners] of occupancy) {
          if (owners.length > 1 && !isStubEdge(key, owners)) {
            congested.push(key);
          }
        }
        if (congested.length === 0) {
          return routed;
        }
        for (const key of congested) {
          history.set(key, (history.get(key) ?? 0) + 1);
        }
      }
      return null;
    };

    const bySource: RouteJob[] = [...jobs];
    const byDistance: RouteJob[] = [...jobs].sort(
      (a: RouteJob, b: RouteJob): number =>
        a.distance - b.distance || a.index - b.index,
    );
    const budget: number = jobs.length * 6 + 24;
    let solved: Map<number, readonly ErPoint[]> | null =
      routeExclusive(byDistance);
    if (solved === null) {
      solved = routeExclusive(bySource);
    }
    if (solved === null) {
      solved = routeGuided(byDistance, budget);
    }
    if (solved === null) {
      solved = routeGuided(bySource, budget);
    }
    if (solved === null) {
      solved = routeNegotiated(byDistance);
    }
    if (solved === null) {
      solved = routeNegotiated(bySource);
    }

    if (solved !== null) {
      solvedExact = true;
      for (const entry of solved) {
        const route: RawRelationshipRoute | undefined = routes.find(
          (candidate: RawRelationshipRoute): boolean =>
            candidate.index === entry[0],
        );
        if (route !== undefined) {
          route.points = entry[1];
        }
      }
    } else {
      /*
       * Last resort: contained, deterministic planning routes. The
       * verification suite rejects residual bundles, so this is only for
       * documents beyond the tested capacity.
       */
      occupancy.clear();
      for (const job of jobs) {
        const points: readonly ErPoint[] =
          routeOnce(job.request, { ignoreOccupancy: true }) ??
          // Orthogonal dogleg: never a diagonal even beyond capacity.
          simplify([
            job.request.start,
            { x: job.request.start.x, y: job.request.end.y },
            job.request.end,
          ]);
        const route: RawRelationshipRoute | undefined = routes.find(
          (candidate: RawRelationshipRoute): boolean =>
            candidate.index === job.index,
        );
        if (route !== undefined) {
          route.points = points;
        }
      }
    }
    if (solved !== null) {
      const current: Map<number, readonly ErPoint[]> = solved;
      rerouteAroundLabel = (rect: Rect): readonly number[] | null => {
        const reserved: Rect = {
          x: rect.x - metrics.labelClearance,
          y: rect.y - metrics.labelClearance,
          width: rect.width + metrics.labelClearance * 2,
          height: rect.height + metrics.labelClearance * 2,
        };
        const blockers: RouteJob[] = [];
        for (const [index, points] of current) {
          let crosses: boolean = false;
          for (let step: number = 0; step < points.length - 1 && !crosses; step += 1) {
            crosses = segmentTouchesRect(points[step], points[step + 1], reserved);
          }
          if (!crosses) {
            continue;
          }
          const job: RouteJob | undefined = jobs.find(
            (entry: RouteJob): boolean => entry.index === index,
          );
          if (job !== undefined) {
            blockers.push(job);
          }
        }
        if (blockers.length === 0 || blockers.length > 16) {
          return null;
        }
        const saved: [RouteJob, readonly ErPoint[]][] = blockers.map(
          (job: RouteJob): [RouteJob, readonly ErPoint[]] => [
            job,
            current.get(job.index) as readonly ErPoint[],
          ],
        );
        labelReservations.push(reserved);
        for (const job of blockers) {
          removeOccupancy(job.relationshipId);
          current.delete(job.index);
        }
        let ok: boolean = true;
        for (const job of blockers) {
          const points: readonly ErPoint[] | null = routeOnce(job.request);
          /*
           * The anchor stub is outside the search, so a route can still end
           * up crossing the reservation through it; that is a failed reroute.
           */
          const crossesStub: boolean =
            points !== null &&
            points.some(
              (point: ErPoint, step: number): boolean =>
                step < points.length - 1 &&
                segmentTouchesRect(point, points[step + 1], reserved),
            );
          if (points === null || crossesStub) {
            ok = false;
            break;
          }
          current.set(job.index, points);
        }
        if (!ok) {
          labelReservations.pop();
          for (const job of blockers) {
            removeOccupancy(job.relationshipId);
          }
          for (const [job, points] of saved) {
            current.set(job.index, points);
            recordOccupancy(points, xs, ys, occupancy, job.relationshipId);
          }
          return null;
        }
        for (const job of blockers) {
          const route: RawRelationshipRoute | undefined = routes.find(
            (candidate: RawRelationshipRoute): boolean =>
              candidate.index === job.index,
          );
          if (route !== undefined) {
            route.points = current.get(job.index) as readonly ErPoint[];
          }
        }
        return blockers.map((job: RouteJob): number => job.index);
      };
      rerouteSelf = (index: number): boolean => {
        const job: RouteJob | undefined = jobs.find(
          (entry: RouteJob): boolean => entry.index === index,
        );
        const previous: readonly ErPoint[] | undefined = current.get(index);
        if (job === undefined || previous === undefined) {
          return false;
        }
        removeOccupancy(job.relationshipId);
        current.delete(index);
        const points: readonly ErPoint[] | null = routeOnce(job.request, {
          quiet: true,
        });
        if (points === null) {
          current.set(index, previous);
          recordOccupancy(previous, xs, ys, occupancy, job.relationshipId);
          return false;
        }
        current.set(index, points);
        const route: RawRelationshipRoute | undefined = routes.find(
          (candidate: RawRelationshipRoute): boolean =>
            candidate.index === index,
        );
        if (route !== undefined) {
          route.points = points;
        }
        return true;
      };
      detourForLabel = (index: number): boolean => {
        const job: RouteJob | undefined = jobs.find(
          (entry: RouteJob): boolean => entry.index === index,
        );
        const previous: readonly ErPoint[] | undefined = current.get(index);
        if (job === undefined || previous === undefined) {
          return false;
        }
        const middleX: number = Math.floor(xs.length / 2);
        const middleY: number = Math.floor(ys.length / 2);
        const waypoints: ErPoint[] = [
          { x: xs[0], y: ys[middleY] },
          { x: xs[xs.length - 1], y: ys[middleY] },
          { x: xs[middleX], y: ys[0] },
          { x: xs[middleX], y: ys[ys.length - 1] },
        ];
        for (const waypoint of waypoints) {
          removeOccupancy(job.relationshipId);
          current.delete(index);
          const first: readonly ErPoint[] | null = routeOnce({
            relationshipId: job.relationshipId,
            start: job.request.start,
            startHorizontal: true,
            startChannels: job.request.startChannels,
            end: waypoint,
            endHorizontal: false,
            endChannels: [waypoint.x],
          });
          if (first === null) {
            continue;
          }
          const second: readonly ErPoint[] | null = routeOnce({
            relationshipId: job.relationshipId,
            start: waypoint,
            startHorizontal: false,
            startChannels: [waypoint.x],
            end: job.request.end,
            endHorizontal: true,
            endChannels: job.request.endChannels,
          });
          if (second === null) {
            removeOccupancy(job.relationshipId);
            continue;
          }
          const combined: readonly ErPoint[] = simplify([
            ...first,
            ...second.slice(1),
          ]);
          current.set(index, combined);
          const route: RawRelationshipRoute | undefined = routes.find(
            (candidate: RawRelationshipRoute): boolean =>
              candidate.index === index,
          );
          if (route !== undefined) {
            route.points = combined;
          }
          return true;
        }
        current.set(index, previous);
        recordOccupancy(previous, xs, ys, occupancy, job.relationshipId);
        return false;
      };
    }
  }

  if (!fastRouting) {
    /*
     * Self loops are routed last: each needs one free vertical lane beside its
     * card, and every other relationship has already reserved its runs.
     */
    const loopCounter: Map<string, number> = new Map<string, number>();
    for (const loop of routes) {
      if (!loop.selfLoop) {
        continue;
      }
      const fromAnchor: ErFieldAnchor | null = anchorFor(loop.index, "from");
      const toAnchor: ErFieldAnchor | null = anchorFor(loop.index, "to");
      if (fromAnchor === null || toAnchor === null) {
        continue;
      }
      const relationship: ErRelationship = document.relationships[loop.index];
      const loopIndex: number = loopCounter.get(relationship.left) ?? 0;
      loopCounter.set(relationship.left, loopIndex + 1);
      const fromColumn: number = placedById.get(relationship.left)?.column ?? 0;
      const lanes: readonly number[] = verticalLanes.byGap[fromColumn] ?? [];
      const spanFree = (lane: number): boolean => {
        const xi: number = xs.findIndex(
          (value: number): boolean => Math.abs(value - lane) < 1e-9,
        );
        if (xi === -1) {
          return false;
        }
        const minY: number = Math.min(fromAnchor.y, toAnchor.y);
        const maxY: number = Math.max(fromAnchor.y, toAnchor.y);
        for (let yi: number = 0; yi < ys.length - 1; yi += 1) {
          if (ys[yi + 1] < minY - 1e-9 || ys[yi] > maxY + 1e-9) {
            continue;
          }
          if ((occupancy.get(`V:${xi}:${yi}`) ?? []).length > 0) {
            return false;
          }
          if (
            labelReservations.some((reserved: Rect): boolean =>
              segmentTouchesRect(
                { x: lane, y: ys[yi] },
                { x: lane, y: ys[yi + 1] },
                reserved,
              ),
            )
          ) {
            return false;
          }
        }
        return true;
      };
      const laneScore = (lane: number): number => {
        const xi: number = xs.findIndex(
          (value: number): boolean => Math.abs(value - lane) < 1e-9,
        );
        if (xi === -1) {
          return 0;
        }
        let score: number = 0;
        for (let yi: number = 0; yi < ys.length - 1; yi += 1) {
          score += (occupancy.get(`V:${xi}:${yi}`) ?? []).length;
        }
        return score;
      };
      const ordered: readonly number[] = [...lanes].sort(
        (a: number, b: number): number =>
          Number(spanFree(b)) - Number(spanFree(a)) ||
          laneScore(a) - laneScore(b) ||
          a - b,
      );
      const lane: number =
        ordered[loopIndex % Math.max(1, ordered.length)] ??
        fromAnchor.x - metrics.selfLoopSize;
      loop.points = simplify([
        { x: fromAnchor.x, y: fromAnchor.y },
        { x: lane, y: fromAnchor.y },
        { x: lane, y: toAnchor.y },
        { x: toAnchor.x, y: toAnchor.y },
      ]);
      recordOccupancy(loop.points, xs, ys, occupancy, relationship.id);
    }
  }

  const segmentsByIndex: Map<number, RouteSegment[]> = new Map<
    number,
    RouteSegment[]
  >();
  for (const route of routes) {
    const segments: RouteSegment[] = [];
    for (let index: number = 0; index < route.points.length - 1; index += 1) {
      segments.push({ a: route.points[index], b: route.points[index + 1] });
    }
    segmentsByIndex.set(route.index, segments);
  }
  const placedLabels: Rect[] = [];
  const placedOwners: number[] = [];
  const labelByIndex: Map<number, ErPositionedLabel> = new Map<number, ErPositionedLabel>();
  const routeOf = (index: number): readonly ErPoint[] =>
    routes.find(
      (candidate: RawRelationshipRoute): boolean => candidate.index === index,
    )?.points ?? [];

  /** Live segments of every relationship except `exclude`. */
  const liveSegments = (exclude: number): RouteSegment[] => {
    const segments: RouteSegment[] = [];
    for (const candidateRoute of routes) {
      if (candidateRoute.index === exclude) {
        continue;
      }
      for (
        let step: number = 0;
        step < candidateRoute.points.length - 1;
        step += 1
      ) {
        segments.push({
          a: candidateRoute.points[step],
          b: candidateRoute.points[step + 1],
        });
      }
    }
    return segments;
  };

  const recordLabel = (index: number, label: ErPositionedLabel): void => {
    const rect: Rect = {
      x: label.x,
      y: label.y,
      width: label.width,
      height: label.height,
    };
    placedLabels.push(rect);
    placedOwners.push(index);
    labelByIndex.set(index, label);
    const reserved: Rect = {
      x: rect.x - metrics.labelClearance,
      y: rect.y - metrics.labelClearance,
      width: rect.width + metrics.labelClearance * 2,
      height: rect.height + metrics.labelClearance * 2,
    };
    if (!labelReservations.some((existing: Rect): boolean => sameRect(existing, reserved))) {
      labelReservations.push(reserved);
    }
  };

  /** Drop a placed chip and its routing reservation after its route moved. */
  const releasePlacedLabel = (index: number): void => {
    const at: number = placedOwners.indexOf(index);
    if (at !== -1) {
      const rect: Rect = placedLabels[at];
      placedOwners.splice(at, 1);
      placedLabels.splice(at, 1);
      const reserved: Rect = {
        x: rect.x - metrics.labelClearance,
        y: rect.y - metrics.labelClearance,
        width: rect.width + metrics.labelClearance * 2,
        height: rect.height + metrics.labelClearance * 2,
      };
      const reservationAt: number = labelReservations.findIndex(
        (existing: Rect): boolean => sameRect(existing, reserved),
      );
      if (reservationAt !== -1) {
        labelReservations.splice(reservationAt, 1);
      }
    }
    labelByIndex.delete(index);
  };

  const ownDistanceOf = (
    points: readonly ErPoint[],
    rect: Rect,
  ): number => {
    let best: number = Number.POSITIVE_INFINITY;
    for (let index: number = 0; index < points.length - 1; index += 1) {
      best = Math.min(
        best,
        segmentRectDistance(points[index], points[index + 1], rect),
      );
    }
    return best;
  };

  const ownHitsOf = (points: readonly ErPoint[], rect: Rect): number => {
    let hits: number = 0;
    for (let index: number = 0; index < points.length - 1; index += 1) {
      if (segmentRectDistance(points[index], points[index + 1], rect) <= 1e-9) {
        hits += 1;
      }
    }
    return hits;
  };

  const elbowInside = (points: readonly ErPoint[], rect: Rect): boolean =>
    points.some(
      (point: ErPoint, index: number): boolean =>
        index > 0 &&
        index < points.length - 1 &&
        point.x > rect.x + 1e-9 &&
        point.x < rect.x + rect.width - 1e-9 &&
        point.y > rect.y + 1e-9 &&
        point.y < rect.y + rect.height - 1e-9,
    );

  /** Chips whose route moved under them, waiting for a new slot. */
  const displaced: PendingLabel[] = [];

  const chipReach = (pending: PendingLabel): number =>
    Math.hypot(pending.chipWidth, pending.chipHeight) / 2 +
    metrics.labelClearance;

  const placePending = (pending: PendingLabel): ErPositionedLabel | null => {
    const targetAnchor: ErFieldAnchor | null = anchorFor(pending.index, "to");
    const targetOf = (): ErPoint => {
      const last: ErPoint | undefined = routeOf(pending.index).at(-1);
      return targetAnchor !== null
        ? { x: targetAnchor.x, y: targetAnchor.y }
        : last ?? { x: 0, y: 0 };
    };
    const candidates: Rect[] = [];
    const attempt = (): ErPositionedLabel | null =>
      placeLabel(
        pending.text,
        pending.lines,
        routeOf(pending.index),
        cardRects,
        placedLabels,
        liveSegments(pending.index),
        anchorKeepOuts,
        targetOf(),
        metrics,
        candidates,
      );
    let label: ErPositionedLabel | null = attempt();
    let attempts: number = 0;
    /*
     * No clear attached slot: reserve the best attached candidate, re-route
     * the runs crossing it, and try again. A relationship that moved loses
     * its chip, which is re-placed after this one settles.
     */
    while (label === null && attempts < 12) {
      attempts += 1;
      if (candidates.length === 0) {
        if (detourForLabel !== null && detourForLabel(pending.index)) {
          candidates.length = 0;
          label = attempt();
          continue;
        }
        if (rerouteSelf !== null && rerouteSelf(pending.index)) {
          candidates.length = 0;
          label = attempt();
          continue;
        }
        /*
         * A placed chip may be the only obstruction: rip up the chips near
         * this route, place this one, and let the displacement queue re-place
         * them afterwards.
         */
        const route: readonly ErPoint[] = routeOf(pending.index);
        const reach: Rect = {
          x: Math.min(...route.map((point: ErPoint): number => point.x)) - chipReach(pending),
          y: Math.min(...route.map((point: ErPoint): number => point.y)) - chipReach(pending),
          width:
            Math.max(...route.map((point: ErPoint): number => point.x)) -
            Math.min(...route.map((point: ErPoint): number => point.x)) +
            chipReach(pending) * 2,
          height:
            Math.max(...route.map((point: ErPoint): number => point.y)) -
            Math.min(...route.map((point: ErPoint): number => point.y)) +
            chipReach(pending) * 2,
        };
        const blocking: number[] = [];
        placedOwners.forEach((owner: number, at: number): void => {
          if (rectDistance(placedLabels[at], reach) <= 0 && blocking.length < 3) {
            blocking.push(owner);
          }
        });
        if (blocking.length === 0) {
          continue;
        }
        for (const owner of blocking) {
          const stale: PendingLabel | undefined = pendingByIndex.get(owner);
          releasePlacedLabel(owner);
          if (stale !== undefined) {
            displaced.push(stale);
          }
        }
        candidates.length = 0;
        label = attempt();
        continue;
      }
      const reserved: Rect = candidates.shift() as Rect;
      const moved: readonly number[] | null =
        rerouteAroundLabel === null ? null : rerouteAroundLabel(reserved);
      if (moved === null) {
        if (rerouteSelf !== null && rerouteSelf(pending.index)) {
          candidates.length = 0;
          label = attempt();
        }
        continue;
      }
      for (const index of moved) {
        if (index !== pending.index && labelByIndex.has(index)) {
          const stale: PendingLabel | undefined = pendingByIndex.get(index);
          releasePlacedLabel(index);
          if (stale !== undefined) {
            displaced.push(stale);
          }
        }
      }
      candidates.length = 0;
      label = attempt();
    }
    return label;
  };

  const displacedTries: Map<number, number> = new Map<number, number>();
  const drainDisplaced = (): void => {
    let guard: number = 0;
    while (displaced.length > 0 && guard < pendingLabels.length * 2) {
      guard += 1;
      const pending: PendingLabel = displaced.shift() as PendingLabel;
      if (labelByIndex.has(pending.index)) {
        continue;
      }
      const label: ErPositionedLabel | null = placePending(pending);
      if (label !== null) {
        recordLabel(pending.index, label);
        continue;
      }
      // Bounded retries: a label that keeps failing stops competing.
      const tries: number = (displacedTries.get(pending.index) ?? 0) + 1;
      displacedTries.set(pending.index, tries);
      if (tries < 2) {
        displaced.push(pending);
      }
    }
  };

  for (const pending of pendingLabels) {
    const label: ErPositionedLabel | null = placePending(pending);
    if (label !== null) {
      recordLabel(pending.index, label);
    }
    drainDisplaced();
  }
  drainDisplaced();

  /*
   * Final validation: a chip must cover exactly one own straight segment, hold
   * no own elbow, stay within labelGap of its own route, and clear every other
   * segment. Anything that fails is released and re-placed.
   */
  for (let pass: number = 0; pass < 4; pass += 1) {
    const position: number = placedOwners.findIndex(
      (owner: number, at: number): boolean => {
        const rect: Rect = placedLabels[at];
        const own: readonly ErPoint[] = routeOf(owner);
        return (
          ownHitsOf(own, rect) !== 1 ||
          elbowInside(own, rect) ||
          ownDistanceOf(own, rect) > metrics.labelGap + 1e-9 ||
          liveSegments(owner).some(
            (segment: RouteSegment): boolean =>
              segmentRectDistance(segment.a, segment.b, rect) <
              metrics.labelClearance - 1e-9,
          )
        );
      },
    );
    if (position === -1) {
      break;
    }
    const owner: number = placedOwners[position];
    const pending: PendingLabel | undefined = pendingByIndex.get(owner);
    releasePlacedLabel(owner);
    if (pending !== undefined) {
      displaced.push(pending);
    }
    drainDisplaced();
  }

  const relationships: readonly ErPositionedRelationship[] = document.relationships.map(
    (relationship, index): ErPositionedRelationship => {
      const route: RawRelationshipRoute | undefined = routes.find(
        (candidate: RawRelationshipRoute): boolean => candidate.index === index,
      );
      const points: readonly ErPoint[] = route?.points ?? [];
      const resolvedRelationship: ErResolvedRelationship = resolved[index];
      const fromAnchor: ErFieldAnchor | null = anchorFor(index, "from");
      const toAnchor: ErFieldAnchor | null = anchorFor(index, "to");
      const leftEntity: ErPositionedEntity | undefined = entityById.get(relationship.left);
      const fromFallback: ErPoint = points[0] ?? {
        x: leftEntity?.x ?? 0,
        y: leftEntity?.y ?? 0,
      };
      const toFallback: ErPoint = points[points.length - 1] ?? fromFallback;
      const endpointOf = (
        role: ErEndpointRole,
        source: ErResolvedEndpoint,
        anchor: ErFieldAnchor | null,
        fallback: ErPoint,
      ): ErRelationshipEndpoint => ({
        role,
        entityId: source.entityId,
        entityName: source.entityName,
        field: source.field,
        display: source.display,
        cardinality: source.cardinality,
        anchorId:
          anchor?.id ??
          `${source.entityId}.${source.field}:${role}:${source.cardinality}`,
        x: anchor?.x ?? fallback.x,
        y: anchor?.y ?? fallback.y,
      });
      const from: ErRelationshipEndpoint = endpointOf(
        "from",
        resolvedRelationship.from,
        fromAnchor,
        fromFallback,
      );
      const to: ErRelationshipEndpoint = endpointOf(
        "to",
        resolvedRelationship.to,
        toAnchor,
        toFallback,
      );
      return {
        id: relationship.id,
        left: relationship.left,
        right: relationship.right,
        leftCardinality: relationship.leftCardinality,
        rightCardinality: relationship.rightCardinality,
        lineStyle: relationship.lineStyle,
        selfLoop: relationship.left === relationship.right,
        points,
        path: roundedPath(points, metrics.edgeCornerRadius),
        from,
        to,
        leftMarker:
          fromAnchor?.marker ??
          markerAt(from.cardinality, from.x, from.y, -1, 0, metrics),
        rightMarker:
          toAnchor?.marker ??
          markerAt(to.cardinality, to.x, to.y, -1, 0, metrics),
        label: labelByIndex.get(index) ?? null,
      };
    },
  );

  let minX: number = Number.POSITIVE_INFINITY;
  let minY: number = Number.POSITIVE_INFINITY;
  let maxX: number = Number.NEGATIVE_INFINITY;
  let maxY: number = Number.NEGATIVE_INFINITY;
  const include = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const entity of entities) {
    include(entity.x, entity.y);
    include(entity.x + entity.width, entity.y + entity.height);
  }
  for (const relationship of relationships) {
    for (const point of relationship.points) {
      include(point.x, point.y);
    }
    for (const marker of [relationship.leftMarker, relationship.rightMarker]) {
      for (const segment of marker.segments) {
        include(segment.x1, segment.y1);
        include(segment.x2, segment.y2);
      }
      if (marker.circle !== null) {
        include(marker.circle.cx - marker.circle.r, marker.circle.cy - marker.circle.r);
        include(marker.circle.cx + marker.circle.r, marker.circle.cy + marker.circle.r);
      }
    }
    if (relationship.label !== null) {
      include(relationship.label.x, relationship.label.y);
      include(
        relationship.label.x + relationship.label.width,
        relationship.label.y + relationship.label.height,
      );
    }
  }
  for (const anchor of fieldAnchors) {
    include(anchor.x, anchor.y);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  const bounds: ErBounds = {
    minX: minX - metrics.margin,
    minY: minY - metrics.margin,
    maxX: maxX + metrics.margin,
    maxY: maxY + metrics.margin,
    width: maxX - minX + metrics.margin * 2,
    height: maxY - minY + metrics.margin * 2,
  };

  const exact: boolean =
    !fastRouting &&
    solvedExact &&
    labelByIndex.size === pendingLabels.length;
  return {
    width: bounds.width,
    height: bounds.height,
    bounds,
    entities,
    relationships,
    fieldAnchors,
    routing: exact ? "exact" : "degraded",
  };
}

/**
 * Lay out a parsed ER diagram. All visual numbers come from `metrics`; the
 * result is deterministic for the same document and metrics.
 *
 * A label stays attached to its own relationship and clear of everything
 * else; when the compact gaps leave no such slot, the label's space is
 * reserved and the conflicting runs are re-routed around it.
 */
export function layoutEr(document: ErDocument, metrics: ErMetrics): ErLayout {
  return layoutErOnce(document, metrics, []);
}



/**
 * True when a layout has nothing to draw. The reader shows its designed empty
 * state (Tone Empty) instead of an empty canvas for such a diagram.
 */
export function isErEmpty(layout: ErLayout): boolean {
  return layout.entities.length === 0 && layout.relationships.length === 0;
}

function cardinalityPhrase(cardinality: ErCardinality): string {
  switch (cardinality) {
    case "exactly-one":
      return "has exactly one";
    case "zero-or-one":
      return "has zero or one";
    case "one-or-more":
      return "has one or more";
    case "zero-or-more":
      return "has zero or more";
  }
}

/** Accessible summary of a layout: counts, key legend, relationship sentences. */
export function describeErLayout(layout: ErLayout, title: string): string {
  const names: Map<string, string> = new Map<string, string>();
  for (const entity of layout.entities) {
    names.set(entity.id, entity.name);
  }
  const parts: string[] = [];
  if (title.trim() !== "") {
    parts.push(`${title}.`);
  }
  parts.push(
    `ER diagram with ${layout.entities.length} ${layout.entities.length === 1 ? "entity" : "entities"} and ${layout.relationships.length} ${layout.relationships.length === 1 ? "relationship" : "relationships"}.`,
  );
  parts.push("Key badges: PK is primary key, FK is foreign key, UK is unique.");
  parts.push("Relationships read left to right.");
  const limit: number = Math.min(
    layout.relationships.length,
    ER_LIMITS.maxDescriptionRelationships,
  );
  for (let index: number = 0; index < limit; index += 1) {
    const relationship = layout.relationships[index];
    const left: string = names.get(relationship.left) ?? relationship.left;
    const right: string = names.get(relationship.right) ?? relationship.right;
    const label: string =
      relationship.label === null ? "" : ` (${relationship.label.text})`;
    parts.push(
      `${left} ${cardinalityPhrase(relationship.rightCardinality)} ${right}${label}.`,
    );
  }
  if (layout.relationships.length > limit) {
    parts.push(
      `And ${layout.relationships.length - limit} more relationships.`,
    );
  }
  return parts.join(" ");
}
