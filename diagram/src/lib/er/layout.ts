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
  ErRelationshipEndpoint,
  ErSegment,
} from "./types";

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

interface QueueEntry {
  readonly cost: number;
  readonly order: number;
  readonly state: number;
}

interface RouteRequest {
  readonly start: ErPoint;
  readonly startHorizontal: boolean;
  readonly startChannel: number;
  readonly end: ErPoint;
  readonly endHorizontal: boolean;
  readonly endChannel: number;
}

/** Binary min-heap with a stable insertion-order tie-break. */
class MinQueue {
  private readonly entries: QueueEntry[] = [];

  public get size(): number {
    return this.entries.length;
  }

  public push(entry: QueueEntry): void {
    this.entries.push(entry);
    let index: number = this.entries.length - 1;
    while (index > 0) {
      const parent: number = (index - 1) >> 1;
      if (!lessEntry(this.entries[index], this.entries[parent])) {
        break;
      }
      const swap: QueueEntry = this.entries[parent];
      this.entries[parent] = this.entries[index];
      this.entries[index] = swap;
      index = parent;
    }
  }

  public pop(): QueueEntry | undefined {
    const top: QueueEntry | undefined = this.entries[0];
    const last: QueueEntry | undefined = this.entries.pop();
    if (top === undefined || last === undefined) {
      return top;
    }
    if (this.entries.length > 0) {
      this.entries[0] = last;
      let index: number = 0;
      for (;;) {
        const left: number = index * 2 + 1;
        const right: number = left + 1;
        let smallest: number = index;
        if (
          left < this.entries.length &&
          lessEntry(this.entries[left], this.entries[smallest])
        ) {
          smallest = left;
        }
        if (
          right < this.entries.length &&
          lessEntry(this.entries[right], this.entries[smallest])
        ) {
          smallest = right;
        }
        if (smallest === index) {
          break;
        }
        const swap: QueueEntry = this.entries[smallest];
        this.entries[smallest] = this.entries[index];
        this.entries[index] = swap;
        index = smallest;
      }
    }
    return top;
  }
}

function lessEntry(a: QueueEntry, b: QueueEntry): boolean {
  return a.cost < b.cost || (a.cost === b.cost && a.order < b.order);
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

function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function intersectionArea(a: Rect, b: Rect): number {
  const width: number = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height: number = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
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
  return clamp(Math.round(ideal), 1, count);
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
      ring(a) - ring(b) || a.row - b.row || a.column - b.column,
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
    cursorX += columnWidths[column] + metrics.gridGapX;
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

function channelList(
  offsets: readonly number[],
  sizes: readonly number[],
  gap: number,
  margin: number,
): readonly number[] {
  const channels: number[] = [margin / 2];
  for (let index: number = 0; index < offsets.length - 1; index += 1) {
    channels.push(offsets[index] + sizes[index] + gap / 2);
  }
  const last: number = offsets.length === 0 ? margin : offsets[offsets.length - 1] + sizes[sizes.length - 1];
  channels.push(last + margin / 2);
  return channels;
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

function chipOf(
  text: string,
  lines: readonly string[],
  metrics: ErMetrics,
): { readonly lines: readonly string[]; readonly width: number; readonly height: number } {
  const wrapped: readonly string[] = wrapLines(lines.length > 0 ? lines : [text], {
    maxWidth: metrics.maxLabelWidth,
    fontSize: metrics.labelFontSize,
    charWidth: metrics.labelCharWidth,
  });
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

function placeLabel(
  text: string,
  lines: readonly string[],
  points: readonly ErPoint[],
  endpointKeepOuts: readonly Rect[],
  cards: readonly Rect[],
  placed: readonly Rect[],
  rowChannels: readonly number[],
  target: ErPoint,
  metrics: ErMetrics,
): ErPositionedLabel {
  const chip = chipOf(text, lines, metrics);
  interface Candidate {
    readonly x: number;
    readonly y: number;
    readonly score: number;
    readonly order: number;
  }
  const candidates: Candidate[] = [];
  let order: number = 0;

  const addCandidate = (centreX: number, centreY: number, baseScore: number): void => {
    const rect: Rect = {
      x: centreX - chip.width / 2,
      y: centreY - chip.height / 2,
      width: chip.width,
      height: chip.height,
    };
    let score: number = baseScore;
    for (const card of cards) {
      if (rectsIntersect(rect, card)) {
        score += 1e6 + intersectionArea(rect, card);
      }
    }
    for (const other of placed) {
      if (rectsIntersect(rect, other)) {
        score += 1e6 + intersectionArea(rect, other);
      }
    }
    for (const keepOut of endpointKeepOuts) {
      if (rectsIntersect(rect, keepOut)) {
        score += 1e5 + intersectionArea(rect, keepOut);
      }
    }
    candidates.push({ x: rect.x, y: rect.y, score, order });
    order += 1;
  };

  for (let index: number = 0; index < points.length - 1; index += 1) {
    const a: ErPoint = points[index];
    const b: ErPoint = points[index + 1];
    const horizontal: boolean = Math.abs(a.y - b.y) < 1e-9;
    const length: number = horizontal ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
    if (length < 1) {
      continue;
    }
    const alongExtent: number = horizontal ? chip.width : chip.height;
    const direction: number = horizontal ? Math.sign(b.x - a.x) : Math.sign(b.y - a.y);
    const rankPenalty: number = horizontal ? 0 : 150;
    const anchors: readonly { readonly rank: number; readonly position: number }[] = [
      {
        rank: 0,
        position:
          (horizontal ? b.x : b.y) -
          direction * (metrics.markerZone + metrics.labelGap + alongExtent / 2),
      },
      {
        rank: 1,
        position:
          (horizontal ? a.x : a.y) +
          direction * (metrics.markerZone + metrics.labelGap + alongExtent / 2),
      },
      { rank: 2, position: (horizontal ? (a.x + b.x) / 2 : (a.y + b.y) / 2) },
    ];
    for (const anchor of anchors) {
      const overflow: number =
        anchor.rank === 2
          ? Math.max(0, alongExtent - length)
          : Math.max(
              0,
              metrics.markerZone +
                metrics.labelGap +
                alongExtent -
                length,
            );
      if (overflow > 0 && anchor.rank !== 2) {
        continue;
      }
      const baseScore: number =
        anchor.rank * 400 + rankPenalty + overflow * 10 - Math.min(length, 500) * 0.1;
      if (horizontal) {
        addCandidate(anchor.position, a.y, baseScore);
      } else {
        addCandidate(a.x, anchor.position, baseScore);
      }
    }
  }

  for (const channel of rowChannels) {
    const distance: number = Math.abs(channel - target.y);
    addCandidate(target.x, channel, 5000 + distance);
  }

  if (candidates.length === 0) {
    return {
      text,
      lines: chip.lines,
      x: target.x,
      y: target.y,
      width: chip.width,
      height: chip.height,
    };
  }

  let best: Candidate = candidates[0];
  for (const candidate of candidates) {
    if (
      candidate.score < best.score - 1e-9 ||
      (Math.abs(candidate.score - best.score) < 1e-9 && candidate.order < best.order)
    ) {
      best = candidate;
    }
  }

  /*
   * When every scored candidate touches a card, label, or marker, sweep the
   * row channels for a fully clear slot. Row bands are card-free for a chip
   * that fits the grid gap, so this converges on the real sources instead of
   * accepting the least-bad overlap.
   */
  if (best.score >= 1e6) {
    const clear = (rect: Rect): boolean =>
      !cards.some((card: Rect): boolean => rectsIntersect(rect, card)) &&
      !placed.some((other: Rect): boolean => rectsIntersect(rect, other)) &&
      !endpointKeepOuts.some((keepOut: Rect): boolean => rectsIntersect(rect, keepOut));
    const channels: readonly number[] = [...rowChannels].sort(
      (a: number, b: number): number =>
        Math.abs(a - target.y) - Math.abs(b - target.y) || a - b,
    );
    const step: number = Math.max(16, Math.round(chip.width / 4));
    for (const channel of channels) {
      for (let ring: number = 0; ring < 48; ring += 1) {
        const offsets: readonly number[] =
          ring === 0 ? [0] : [ring * step, -ring * step];
        for (const offset of offsets) {
          const rect: Rect = {
            x: target.x + offset - chip.width / 2,
            y: channel - chip.height / 2,
            width: chip.width,
            height: chip.height,
          };
          if (clear(rect)) {
            return {
              text,
              lines: chip.lines,
              x: rect.x,
              y: rect.y,
              width: chip.width,
              height: chip.height,
            };
          }
        }
      }
    }
  }

  return {
    text,
    lines: chip.lines,
    x: best.x,
    y: best.y,
    width: chip.width,
    height: chip.height,
  };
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
export function layoutEr(document: ErDocument, metrics: ErMetrics): ErLayout {
  if (document.entities.length === 0) {
    return {
      width: 0,
      height: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      entities: [],
      relationships: [],
      fieldAnchors: [],
    };
  }

  const resolved: readonly ErResolvedRelationship[] = resolveErFields(document);
  const plan: AnchorPlan = planFieldAnchors(document, resolved);

  const sizes: Map<string, SizedEntity> = new Map<string, SizedEntity>();
  for (const entity of document.entities) {
    sizes.set(entity.id, measureEntity(entity, metrics, plan.counts));
  }

  const placed: readonly PlacedEntity[] = placeEntities(document, sizes, metrics);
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
    cursorX += columnWidths[column] + metrics.gridGapX;
  }
  const rowY: number[] = [];
  let cursorY: number = metrics.margin;
  for (let row: number = 0; row < rows; row += 1) {
    rowY.push(cursorY);
    cursorY += rowHeights[row] + metrics.gridGapY;
  }

  const verticalChannels: readonly number[] = channelList(
    columnX,
    columnWidths,
    metrics.gridGapX,
    metrics.margin,
  );
  const horizontalChannels: readonly number[] = channelList(
    rowY,
    rowHeights,
    metrics.gridGapY,
    metrics.margin,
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

  const xs: readonly number[] = verticalChannels;
  const ys: readonly number[] = horizontalChannels;

  const occupancy: Map<string, number> = new Map<string, number>();

  const route = (request: RouteRequest): readonly ErPoint[] => {
    const nx: number = xs.length;
    const ny: number = ys.length;
    const startXi: number = nearestIndex(xs, request.startChannel);
    const startYi: number = nearestIndex(ys, request.startChannel);
    const endXi: number = nearestIndex(xs, request.endChannel);
    const endYi: number = nearestIndex(ys, request.endChannel);

    const stateCount: number = nx * ny * 3;
    const dist: number[] = Array.from(
      { length: stateCount },
      (): number => Number.POSITIVE_INFINITY,
    );
    const previous: number[] = Array.from(
      { length: stateCount },
      (): number => -1,
    );
    const queue: MinQueue = new MinQueue();
    let order: number = 0;

    const stateOf = (xi: number, yi: number, direction: number): number =>
      (yi * nx + xi) * 3 + direction;
    const xiOf = (state: number): number => Math.floor(state / 3) % nx;
    const yiOf = (state: number): number => Math.floor(state / (3 * nx));
    const directionOf = (state: number): number => state % 3;

    const relax = (state: number, cost: number, parent: number): void => {
      if (cost + 1e-9 < dist[state]) {
        dist[state] = cost;
        previous[state] = parent;
        queue.push({ cost, order, state });
        order += 1;
      }
    };

    if (request.startHorizontal) {
      for (let yi: number = 0; yi < ny; yi += 1) {
        relax(
          stateOf(startXi, yi, 2),
          Math.abs(ys[yi] - request.start.y),
          -1,
        );
      }
    } else {
      for (let xi: number = 0; xi < nx; xi += 1) {
        relax(
          stateOf(xi, startYi, 1),
          Math.abs(xs[xi] - request.start.x),
          -1,
        );
      }
    }

    let bestState: number = -1;
    let bestCost: number = Number.POSITIVE_INFINITY;
    while (queue.size > 0) {
      const entry: QueueEntry | undefined = queue.pop();
      if (entry === undefined) {
        break;
      }
      if (entry.cost > dist[entry.state] + 1e-9) {
        continue;
      }
      if (entry.cost >= bestCost - 1e-9) {
        break;
      }
      const xi: number = xiOf(entry.state);
      const yi: number = yiOf(entry.state);
      const direction: number = directionOf(entry.state);

      if (
        request.endHorizontal ? xi === endXi : yi === endYi
      ) {
        const finalMove: number = request.endHorizontal
          ? Math.abs(request.end.y - ys[yi])
          : Math.abs(request.end.x - xs[xi]);
        const bend: number =
          direction !== 0 &&
          ((request.endHorizontal && direction === 1) ||
            (!request.endHorizontal && direction === 2))
            ? metrics.bendPenalty
            : 0;
        const total: number = entry.cost + finalMove + bend;
        if (total < bestCost - 1e-9) {
          bestCost = total;
          bestState = entry.state;
        }
      }

      const moves: {
        xi: number;
        yi: number;
        direction: number;
        length: number;
        key: string;
      }[] = [];
      if (xi + 1 < nx) {
        moves.push({
          xi: xi + 1,
          yi,
          direction: 1,
          length: xs[xi + 1] - xs[xi],
          key: `H:${yi}:${xi}`,
        });
      }
      if (xi - 1 >= 0) {
        moves.push({
          xi: xi - 1,
          yi,
          direction: 1,
          length: xs[xi] - xs[xi - 1],
          key: `H:${yi}:${xi - 1}`,
        });
      }
      if (yi + 1 < ny) {
        moves.push({
          xi,
          yi: yi + 1,
          direction: 2,
          length: ys[yi + 1] - ys[yi],
          key: `V:${xi}:${yi}`,
        });
      }
      if (yi - 1 >= 0) {
        moves.push({
          xi,
          yi: yi - 1,
          direction: 2,
          length: ys[yi] - ys[yi - 1],
          key: `V:${xi}:${yi - 1}`,
        });
      }
      for (const move of moves) {
        const shared: number = occupancy.get(move.key) ?? 0;
        const cost: number =
          entry.cost +
          move.length +
          shared * metrics.occupancyPenalty +
          (direction !== 0 && direction !== move.direction ? metrics.bendPenalty : 0);
        relax(stateOf(move.xi, move.yi, move.direction), cost, entry.state);
      }
    }

    if (bestState === -1) {
      return simplify([request.start, request.end]);
    }

    const chain: number[] = [];
    let cursor: number = bestState;
    while (cursor !== -1) {
      chain.push(cursor);
      cursor = previous[cursor];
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

    for (let index: number = 0; index < simplified.length - 1; index += 1) {
      const a: ErPoint = simplified[index];
      const b: ErPoint = simplified[index + 1];
      if (Math.abs(a.y - b.y) < 1e-9) {
        const yi: number = ys.indexOf(a.y);
        if (yi === -1) {
          continue;
        }
        const from: number = xs.indexOf(Math.min(a.x, b.x));
        const to: number = xs.indexOf(Math.max(a.x, b.x));
        if (from === -1 || to === -1) {
          continue;
        }
        for (let xi: number = from; xi < to; xi += 1) {
          const key: string = `H:${yi}:${xi}`;
          occupancy.set(key, (occupancy.get(key) ?? 0) + 1);
        }
      } else {
        const xi: number = xs.indexOf(a.x);
        if (xi === -1) {
          continue;
        }
        const from: number = ys.indexOf(Math.min(a.y, b.y));
        const to: number = ys.indexOf(Math.max(a.y, b.y));
        if (from === -1 || to === -1) {
          continue;
        }
        for (let yi: number = from; yi < to; yi += 1) {
          const key: string = `V:${xi}:${yi}`;
          occupancy.set(key, (occupancy.get(key) ?? 0) + 1);
        }
      }
    }

    return simplified;
  };

  interface RawRelationshipRoute {
    readonly index: number;
    readonly points: readonly ErPoint[];
    readonly selfLoop: boolean;
  }

  const routes: RawRelationshipRoute[] = [];
  const selfLoopCounter: Map<string, number> = new Map<string, number>();

  document.relationships.forEach((relationship, index: number): void => {
    const fromAnchor: ErFieldAnchor | null = anchorFor(index, "from");
    const toAnchor: ErFieldAnchor | null = anchorFor(index, "to");
    if (fromAnchor === null || toAnchor === null) {
      routes.push({ index, selfLoop: false, points: [] });
      return;
    }

    if (relationship.left === relationship.right) {
      const loopIndex: number = selfLoopCounter.get(relationship.left) ?? 0;
      selfLoopCounter.set(relationship.left, loopIndex + 1);
      const reach: number =
        metrics.selfLoopSize + loopIndex * metrics.selfLoopOffset;
      routes.push({
        index,
        selfLoop: true,
        points: simplify([
          { x: fromAnchor.x, y: fromAnchor.y },
          { x: fromAnchor.x - reach, y: fromAnchor.y },
          { x: toAnchor.x - reach, y: toAnchor.y },
          { x: toAnchor.x, y: toAnchor.y },
        ]),
      });
      return;
    }

    const fromColumn: number = placedById.get(relationship.left)?.column ?? 0;
    const toColumn: number = placedById.get(relationship.right)?.column ?? 0;
    const points: readonly ErPoint[] = route({
      start: { x: fromAnchor.x, y: fromAnchor.y },
      startHorizontal: true,
      startChannel: verticalChannels[fromColumn],
      end: { x: toAnchor.x, y: toAnchor.y },
      endHorizontal: true,
      endChannel: verticalChannels[toColumn],
    });
    routes.push({ index, selfLoop: false, points });
  });

  const cardRects: readonly Rect[] = entities.map(
    (entity: ErPositionedEntity): Rect => ({
      x: entity.x,
      y: entity.y,
      width: entity.width,
      height: entity.height,
    }),
  );

  interface PendingLabel {
    readonly index: number;
    readonly text: string;
    readonly lines: readonly string[];
    readonly chipWidth: number;
    readonly chipHeight: number;
  }
  const pendingLabels: PendingLabel[] = [];
  document.relationships.forEach((relationship, index: number): void => {
    if (relationship.label === null || relationship.label.trim() === "") {
      return;
    }
    const chip = chipOf(relationship.label, relationship.labelLines, metrics);
    pendingLabels.push({
      index,
      text: relationship.label,
      lines: chip.lines,
      chipWidth: chip.width,
      chipHeight: chip.height,
    });
  });
  pendingLabels.sort(
    (a: PendingLabel, b: PendingLabel): number =>
      b.chipWidth * b.chipHeight - a.chipWidth * a.chipHeight || a.index - b.index,
  );

  const placedLabels: Rect[] = [];
  const labelByIndex: Map<number, ErPositionedLabel> = new Map<number, ErPositionedLabel>();
  for (const pending of pendingLabels) {
    const routePoints: readonly ErPoint[] = routes.find(
      (candidate: RawRelationshipRoute): boolean => candidate.index === pending.index,
    )?.points ?? [];
    const targetAnchor: ErFieldAnchor | null = anchorFor(pending.index, "to");
    const lastRoutePoint: ErPoint | undefined = routePoints[routePoints.length - 1];
    const target: ErPoint =
      targetAnchor !== null
        ? { x: targetAnchor.x, y: targetAnchor.y }
        : lastRoutePoint ?? { x: 0, y: 0 };
    const keepOuts: Rect[] = [];
    for (const anchor of [routePoints[0], lastRoutePoint]) {
      if (anchor === undefined) {
        continue;
      }
      keepOuts.push({
        x: anchor.x - metrics.markerZone,
        y: anchor.y - metrics.markerZone,
        width: metrics.markerZone * 2,
        height: metrics.markerZone * 2,
      });
    }
    const label: ErPositionedLabel = placeLabel(
      pending.text,
      pending.lines,
      routePoints,
      keepOuts,
      cardRects,
      placedLabels,
      horizontalChannels,
      target,
      metrics,
    );
    placedLabels.push({
      x: label.x,
      y: label.y,
      width: label.width,
      height: label.height,
    });
    labelByIndex.set(pending.index, label);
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

  return {
    width: bounds.width,
    height: bounds.height,
    bounds,
    entities,
    relationships,
    fieldAnchors,
  };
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
