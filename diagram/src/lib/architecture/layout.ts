/**
 * Deterministic architecture layout.
 *
 * Pipeline: build the group tree -> measure services and groups bottom-up ->
 * order each container's children from edge port relations and `align` hints
 * (stable topological sort) -> place children on a grid (or a stack at the
 * root) -> assign absolute boxes -> route orthogonal edges between declared
 * ports -> normalize to a finite canvas.
 *
 * The whole algorithm is pure and deterministic: no DOM, no randomness, no
 * time. Coordinates are always finite. Every child is contained by its group
 * and siblings never overlap because the grid allocates disjoint cells.
 */
import type {
  ArchitectureBounds,
  ArchitectureDocument,
  ArchitectureEdge,
  ArchitectureEndpoint,
  ArchitectureEndpointKind,
  ArchitectureGroup,
  ArchitectureHop,
  ArchitectureIconKind,
  ArchitectureJunction,
  ArchitectureLayout,
  ArchitectureMetrics,
  ArchitecturePoint,
  ArchitecturePositionedEdge,
  ArchitecturePositionedGroup,
  ArchitecturePositionedJunction,
  ArchitecturePositionedService,
  ArchitectureService,
  ArchitectureSide,
} from "./types";
import { DEFAULT_ARCHITECTURE_METRICS } from "./metrics";
import { resolveArchitectureIcon } from "./icons";
import {
  layoutArchitectureLabel,
  measureArchitectureText,
  normalizeArchitectureTitle,
} from "./text";

const ROOT: string = "";
const MAX_LABEL_LINES: number = 20;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

type ArchitectureItemKind = "group" | "service" | "junction";

interface ChildEntry {
  readonly id: string;
  readonly kind: ArchitectureItemKind;
  readonly line: number;
  readonly size: Size;
  x: number;
  y: number;
}

interface GridResult {
  readonly entries: readonly ChildEntry[];
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
}

interface Arrangement {
  readonly order: readonly string[];
  readonly rowHints: readonly (readonly string[])[];
  readonly columnHints: readonly (readonly string[])[];
  /** Every ordering constraint used, kept for the root row decision. */
  readonly constraints: readonly Constraint[];
  /** True when a constraint or hint orders items horizontally. */
  readonly horizontal: boolean;
}

interface Constraint {
  readonly from: string;
  readonly to: string;
}

interface MeasuredService {
  readonly size: Size;
  readonly lines: readonly string[];
}

interface PlacedGroup {
  readonly id: string;
  readonly title: string;
  readonly icon: ArchitectureIconKind | null;
  readonly parentId: string | null;
  readonly depth: number;
  readonly box: Box;
}

interface PlacedService {
  readonly service: ArchitectureService;
  readonly icon: ArchitectureIconKind | null;
  readonly lines: readonly string[];
  readonly box: Box;
}

interface PlacedJunction {
  readonly junction: ArchitectureJunction;
  readonly box: Box;
}

interface NodeBox {
  readonly kind: ArchitectureItemKind;
  readonly box: Box;
  readonly parentGroup: string | null;
}

interface PortUse {
  readonly edgeIndex: number;
  readonly end: "from" | "to";
}

interface RoutedEdge {
  readonly edge: ArchitectureEdge;
  readonly fromKind: ArchitectureEndpointKind;
  readonly toKind: ArchitectureEndpointKind;
  readonly fromSide: ArchitectureSide;
  readonly toSide: ArchitectureSide;
  readonly points: readonly ArchitecturePoint[];
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return (min + max) / 2;
  }
  return Math.min(max, Math.max(min, value));
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function opposite(side: ArchitectureSide): ArchitectureSide {
  switch (side) {
    case "T":
      return "B";
    case "B":
      return "T";
    case "L":
      return "R";
    case "R":
      return "L";
  }
}

function outward(side: ArchitectureSide): ArchitecturePoint {
  switch (side) {
    case "T":
      return { x: 0, y: -1 };
    case "B":
      return { x: 0, y: 1 };
    case "L":
      return { x: -1, y: 0 };
    case "R":
      return { x: 1, y: 0 };
  }
}

/** Smallest bridge radius worth drawing; below it the hop is skipped. */
const HOP_MIN_RADIUS: number = 2.5;

interface HopSegment {
  readonly edgeIndex: number;
  readonly segmentIndex: number;
  readonly axis: "horizontal" | "vertical";
  /** Range on the segment's axis. */
  readonly start: number;
  readonly end: number;
  /** Constant coordinate on the other axis. */
  readonly fixed: number;
}

interface HopCrossing {
  readonly x: number;
  readonly y: number;
  readonly horizontal: HopSegment;
  readonly vertical: HopSegment;
}

interface PendingHop {
  readonly segment: HopSegment;
  readonly position: number;
  readonly radius: number;
}

function hopSegmentsOf(
  points: readonly ArchitecturePoint[],
  edgeIndex: number,
): readonly HopSegment[] {
  const segments: HopSegment[] = [];
  for (let i: number = 0; i + 1 < points.length; i += 1) {
    const a: ArchitecturePoint = points[i];
    const b: ArchitecturePoint = points[i + 1];
    if (
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y)
    ) {
      continue;
    }
    if (Math.abs(a.y - b.y) < 0.001 && Math.abs(a.x - b.x) >= 0.001) {
      segments.push({
        edgeIndex,
        segmentIndex: i,
        axis: "horizontal",
        start: Math.min(a.x, b.x),
        end: Math.max(a.x, b.x),
        fixed: a.y,
      });
    } else if (Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) >= 0.001) {
      segments.push({
        edgeIndex,
        segmentIndex: i,
        axis: "vertical",
        start: Math.min(a.y, b.y),
        end: Math.max(a.y, b.y),
        fixed: a.x,
      });
    }
  }
  return segments;
}

function firstAtOrAfter(segments: readonly HopSegment[], value: number): number {
  let low: number = 0;
  let high: number = segments.length;
  while (low < high) {
    const middle: number = Math.floor((low + high) / 2);
    if (segments[middle].fixed < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * Crossing bridges for routed orthogonal edges.
 *
 * At each strict-interior perpendicular crossing of two different edges one
 * line is bridged by a small arc: the horizontal segment is preferred, and
 * the vertical one is used only when the horizontal segment has no room. Hops
 * near segment ends, corners, and other hops are merged or dropped, and each
 * radius shrinks to the available room. The result is pure and deterministic.
 * The path builder draws horizontal hops bulging up and vertical hops bulging
 * right, whichever way the line travels.
 */
export function computeArchitectureHops(
  polylines: readonly (readonly ArchitecturePoint[])[],
  metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS,
): readonly (readonly ArchitectureHop[])[] {
  const result: ArchitectureHop[][] = polylines.map(
    (): ArchitectureHop[] => [],
  );
  const margin: number = metrics.edgeHopRadius + 2;
  const segments: HopSegment[] = [];
  polylines.forEach((points: readonly ArchitecturePoint[], edgeIndex: number): void => {
    segments.push(...hopSegmentsOf(points, edgeIndex));
  });

  const verticals: HopSegment[] = segments
    .filter((segment: HopSegment): boolean => segment.axis === "vertical")
    .sort(
      (a: HopSegment, b: HopSegment): number =>
        a.fixed - b.fixed ||
        a.start - b.start ||
        a.edgeIndex - b.edgeIndex ||
        a.segmentIndex - b.segmentIndex,
    );
  const horizontals: HopSegment[] = segments
    .filter((segment: HopSegment): boolean => segment.axis === "horizontal")
    .sort(
      (a: HopSegment, b: HopSegment): number =>
        a.edgeIndex - b.edgeIndex || a.segmentIndex - b.segmentIndex,
    );

  const crossings: HopCrossing[] = [];
  for (const horizontal of horizontals) {
    const low: number = horizontal.start + margin;
    const high: number = horizontal.end - margin;
    if (high <= low) {
      continue;
    }
    for (let i: number = firstAtOrAfter(verticals, low); i < verticals.length; i += 1) {
      const vertical: HopSegment = verticals[i];
      if (vertical.fixed > high) {
        break;
      }
      if (vertical.edgeIndex === horizontal.edgeIndex) {
        continue;
      }
      if (vertical.fixed <= low || vertical.fixed >= high) {
        continue;
      }
      if (
        horizontal.fixed <= vertical.start + margin ||
        horizontal.fixed >= vertical.end - margin
      ) {
        continue;
      }
      crossings.push({
        x: vertical.fixed,
        y: horizontal.fixed,
        horizontal,
        vertical,
      });
    }
  }

  /** True when the arc fits between the segment's trimmed ends. */
  const hasRoom = (segment: HopSegment, coordinate: number): boolean =>
    coordinate - (segment.start + margin) >= HOP_MIN_RADIUS &&
    segment.end - margin - coordinate >= HOP_MIN_RADIUS;

  // One bridge per crossing point: several edges meeting at one point hop once.
  const points: Map<string, HopCrossing[]> = new Map<string, HopCrossing[]>();
  for (const crossing of crossings) {
    const key: string = `${Math.round(crossing.x * 1000)}:${Math.round(crossing.y * 1000)}`;
    const list: HopCrossing[] | undefined = points.get(key);
    if (list === undefined) {
      points.set(key, [crossing]);
    } else {
      list.push(crossing);
    }
  }

  const pending: Map<string, PendingHop[]> = new Map<string, PendingHop[]>();
  for (const group of points.values()) {
    const horizontal = group
      .filter((crossing: HopCrossing): boolean =>
        hasRoom(crossing.horizontal, crossing.x),
      )
      .sort(
        (a: HopCrossing, b: HopCrossing): number =>
          a.horizontal.edgeIndex - b.horizontal.edgeIndex ||
          a.horizontal.segmentIndex - b.horizontal.segmentIndex,
      );
    const vertical = group
      .filter((crossing: HopCrossing): boolean =>
        hasRoom(crossing.vertical, crossing.y),
      )
      .sort(
        (a: HopCrossing, b: HopCrossing): number =>
          a.vertical.edgeIndex - b.vertical.edgeIndex ||
          a.vertical.segmentIndex - b.vertical.segmentIndex,
      );
    const chosen: PendingHop | null =
      horizontal.length > 0
        ? {
            segment: horizontal[0].horizontal,
            position: horizontal[0].x,
            radius: metrics.edgeHopRadius,
          }
        : vertical.length > 0
          ? {
              segment: vertical[0].vertical,
              position: vertical[0].y,
              radius: metrics.edgeHopRadius,
            }
          : null;
    if (chosen === null) {
      continue;
    }
    const key: string = `${chosen.segment.edgeIndex}:${chosen.segment.segmentIndex}`;
    const list: PendingHop[] | undefined = pending.get(key);
    if (list === undefined) {
      pending.set(key, [chosen]);
    } else {
      list.push(chosen);
    }
  }

  for (const list of pending.values()) {
    const segment: HopSegment = list[0].segment;
    list.sort((a: PendingHop, b: PendingHop): number => a.position - b.position);

    const merged: PendingHop[] = [];
    for (const hop of list) {
      const last: PendingHop | undefined =
        merged.length > 0 ? merged[merged.length - 1] : undefined;
      if (
        last !== undefined &&
        hop.position - last.position < last.radius + hop.radius + 2
      ) {
        merged[merged.length - 1] = {
          segment,
          position: (last.position + hop.position) / 2,
          radius: Math.max(last.radius, hop.radius),
        };
      } else {
        merged.push(hop);
      }
    }

    merged.forEach((hop: PendingHop, index: number): void => {
      const previous: PendingHop | undefined =
        index > 0 ? merged[index - 1] : undefined;
      const next: PendingHop | undefined =
        index + 1 < merged.length ? merged[index + 1] : undefined;
      const leftLimit: number =
        previous === undefined
          ? segment.start + margin
          : previous.position + previous.radius;
      const rightLimit: number =
        next === undefined
          ? segment.end - margin
          : next.position - next.radius;
      const radius: number = Math.min(
        hop.radius,
        hop.position - leftLimit,
        rightLimit - hop.position,
      );
      if (radius < HOP_MIN_RADIUS) {
        return;
      }
      result[segment.edgeIndex].push(
        segment.axis === "horizontal"
          ? {
              x: hop.position,
              y: segment.fixed,
              radius,
              axis: "horizontal",
              segment: segment.segmentIndex,
            }
          : {
              x: segment.fixed,
              y: hop.position,
              radius,
              axis: "vertical",
              segment: segment.segmentIndex,
            },
      );
    });
  }

  for (const hops of result) {
    hops.sort(
      (a: ArchitectureHop, b: ArchitectureHop): number =>
        a.segment - b.segment ||
        (a.axis === "horizontal" ? a.x - b.x : a.y - b.y),
    );
  }
  return result;
}

interface AttemptResult {
  readonly layout: ArchitectureLayout;
  /** Residual lane conflicts after negotiation; 0 means a clean assignment. */
  readonly residualConflicts: number;
}

/** Routing health of one architecture layout; used by regression tests. */
export interface ArchitectureRoutingAudit {
  /** Lane conflicts left in the returned layout. */
  readonly residualConflicts: number;
  /** Pairwise rip-up rounds that ran. */
  readonly pairRepairRounds: number;
  /** Candidate orders inside those rounds that failed to route. */
  readonly failedPairOrders: number;
  /** Occupancy cells that went below zero (must stay 0). */
  readonly negativeOccupancy: number;
  /** Occupancy cells that disagree with the routed edges (must stay 0). */
  readonly occupancyMismatch: number;
}

interface MutableRoutingAudit {
  residualConflicts: number;
  pairRepairRounds: number;
  failedPairOrders: number;
  negativeOccupancy: number;
  occupancyMismatch: number;
}

/** Extra corridor space reserved inside one group by the capacity rounds. */
interface CapacityBoosts {
  readonly columns: ReadonlyMap<string, number>;
  readonly rows: ReadonlyMap<string, number>;
  readonly title: ReadonlyMap<string, number>;
}

const NO_BOOSTS: CapacityBoosts = {
  columns: new Map<string, number>(),
  rows: new Map<string, number>(),
  title: new Map<string, number>(),
};

/**
 * A deterministic greedy grid/stack layout for one architecture document.
 * `metrics` defaults to the designed architecture metrics.
 * `boosts` adds extra cell or title gap inside named groups when a corridor
 * needs more parallel lanes; it never changes the supplied metrics.
 */
function attemptArchitectureLayout(
  document: ArchitectureDocument,
  metrics: ArchitectureMetrics,
  boosts: CapacityBoosts = NO_BOOSTS,
  audit?: MutableRoutingAudit,
): AttemptResult {
  const groupsById: Map<string, ArchitectureGroup> = new Map<string, ArchitectureGroup>();
  const servicesById: Map<string, ArchitectureService> = new Map<string, ArchitectureService>();
  const junctionsById: Map<string, ArchitectureJunction> = new Map<string, ArchitectureJunction>();
  const kindOf: Map<string, ArchitectureItemKind> = new Map<string, ArchitectureItemKind>();
  const lineOf: Map<string, number> = new Map<string, number>();
  const parentOf: Map<string, string | null> = new Map<string, string | null>();

  for (const group of document.groups) {
    groupsById.set(group.id, group);
    kindOf.set(group.id, "group");
    lineOf.set(group.id, group.line);
  }
  for (const service of document.services) {
    servicesById.set(service.id, service);
    kindOf.set(service.id, "service");
    lineOf.set(service.id, service.line);
  }
  for (const junction of document.junctions) {
    junctionsById.set(junction.id, junction);
    kindOf.set(junction.id, "junction");
    lineOf.set(junction.id, junction.line);
  }

  /** Break any parent cycle so the walk below always terminates. */
  const safeGroupParent = (id: string, parent: string | null): string | null => {
    if (parent === null || !groupsById.has(parent)) {
      return null;
    }
    const seen: Set<string> = new Set<string>([id]);
    let cursor: string | null = parent;
    while (cursor !== null) {
      if (seen.has(cursor)) {
        return null;
      }
      seen.add(cursor);
      const group: ArchitectureGroup | undefined = groupsById.get(cursor);
      cursor =
        group !== undefined && group.parentId !== null && groupsById.has(group.parentId)
          ? group.parentId
          : null;
    }
    return parent;
  };

  for (const group of document.groups) {
    parentOf.set(group.id, safeGroupParent(group.id, group.parentId));
  }
  for (const service of document.services) {
    parentOf.set(
      service.id,
      service.groupId !== null && groupsById.has(service.groupId)
        ? service.groupId
        : null,
    );
  }
  for (const junction of document.junctions) {
    parentOf.set(
      junction.id,
      junction.groupId !== null && groupsById.has(junction.groupId)
        ? junction.groupId
        : null,
    );
  }

  const childrenOf: Map<string, string[]> = new Map<string, string[]>();
  childrenOf.set(ROOT, []);
  for (const id of groupsById.keys()) {
    childrenOf.set(id, []);
  }
  const declarationOrder: readonly string[] = [...kindOf.keys()].sort(
    (a: string, b: string): number => (lineOf.get(a) ?? 0) - (lineOf.get(b) ?? 0),
  );
  for (const id of declarationOrder) {
    const parent: string | null = parentOf.get(id) ?? null;
    const key: string = parent ?? ROOT;
    const list: string[] | undefined = childrenOf.get(key);
    if (list === undefined) {
      childrenOf.set(key, [id]);
    } else {
      list.push(id);
    }
  }

  // ---- Sizing -------------------------------------------------------------

  const measuredServices: Map<string, MeasuredService> = new Map<string, MeasuredService>();

  const measureService = (service: ArchitectureService): MeasuredService => {
    const cached: MeasuredService | undefined = measuredServices.get(service.id);
    if (cached !== undefined) {
      return cached;
    }
    const icon: ArchitectureIconKind | null = resolveArchitectureIcon(service.icon);
    const iconSpace: number = icon === null ? 0 : metrics.iconSize + metrics.iconGap;
    const rawWidth: number = measureArchitectureText(
      normalizeArchitectureTitle(service.title),
      metrics.serviceFontSize,
      metrics.serviceCharWidth,
    );
    const width: number = clamp(
      rawWidth + iconSpace + 2 * metrics.servicePaddingX,
      metrics.minServiceWidth,
      metrics.maxServiceWidth,
    );
    const wrapWidth: number = Math.max(
      1,
      width - 2 * metrics.servicePaddingX - iconSpace,
    );
    const block = layoutArchitectureLabel(
      service.title,
      wrapWidth,
      metrics.serviceFontSize,
      metrics.serviceLineHeight,
      metrics.serviceCharWidth,
      MAX_LABEL_LINES,
    );
    const height: number = Math.max(
      metrics.minServiceHeight,
      block.height + 2 * metrics.servicePaddingY,
    );
    const result: MeasuredService = { size: { width, height }, lines: block.lines };
    measuredServices.set(service.id, result);
    return result;
  };

  const groupSizes: Map<string, Size> = new Map<string, Size>();
  const grids: Map<string, GridResult> = new Map<string, GridResult>();
  const busyGroups: Set<string> = new Set<string>();

  const entrySize = (id: string): Size => {
    const kind: ArchitectureItemKind = kindOf.get(id) ?? "service";
    if (kind === "group") {
      return measureGroup(id);
    }
    if (kind === "service") {
      const service: ArchitectureService | undefined = servicesById.get(id);
      return service === undefined
        ? { width: metrics.minServiceWidth, height: metrics.minServiceHeight }
        : measureService(service).size;
    }
    return { width: metrics.junctionSize, height: metrics.junctionSize };
  };

  /** The direct child of `container` that contains `id` (id itself if direct). */
  const childInContainer = (id: string, container: string): string | null => {
    let cursor: string | null = id;
    const seen: Set<string> = new Set<string>();
    while (cursor !== null && !seen.has(cursor)) {
      seen.add(cursor);
      const parent: string | null = parentOf.get(cursor) ?? null;
      if (parent === container) {
        return cursor;
      }
      if (parent === null) {
        return container === ROOT ? cursor : null;
      }
      cursor = parent;
    }
    return null;
  };

  const stableTopo = (
    ids: readonly string[],
    constraints: readonly Constraint[],
  ): readonly string[] => {
    const adjacency: Map<string, string[]> = new Map<string, string[]>();
    const indegree: Map<string, number> = new Map<string, number>();
    for (const id of ids) {
      adjacency.set(id, []);
      indegree.set(id, 0);
    }
    const seen: Set<string> = new Set<string>();
    for (const constraint of constraints) {
      if (constraint.from === constraint.to) {
        continue;
      }
      if (!indegree.has(constraint.from) || !indegree.has(constraint.to)) {
        continue;
      }
      const key: string = `${constraint.from}\u0000${constraint.to}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      adjacency.get(constraint.from)?.push(constraint.to);
      indegree.set(constraint.to, (indegree.get(constraint.to) ?? 0) + 1);
    }
    const result: string[] = [];
    const remaining: Set<string> = new Set<string>(ids);
    while (remaining.size > 0) {
      let pick: string | null = null;
      for (const id of ids) {
        if (remaining.has(id) && (indegree.get(id) ?? 0) === 0) {
          pick = id;
          break;
        }
      }
      if (pick === null) {
        // A constraint cycle: keep declaration order and break it here.
        for (const id of ids) {
          if (remaining.has(id)) {
            pick = id;
            break;
          }
        }
      }
      if (pick === null) {
        break;
      }
      remaining.delete(pick);
      result.push(pick);
      for (const next of adjacency.get(pick) ?? []) {
        indegree.set(next, (indegree.get(next) ?? 1) - 1);
      }
    }
    return result;
  };

  /** Order children by port relations and align hints, and collect hints. */
  const orderChildren = (container: string, entries: readonly ChildEntry[]): Arrangement => {
    const ids: readonly string[] = entries.map((entry: ChildEntry): string => entry.id);
    const index: Map<string, number> = new Map<string, number>(
      ids.map((id: string, position: number): [string, number] => [id, position]),
    );
    const constraints: Constraint[] = [];
    const rowHints: string[][] = [];
    const columnHints: string[][] = [];
    let horizontal: boolean = false;

    for (const align of document.aligns) {
      const members: string[] = align.members.filter((member: string): boolean =>
        index.has(member),
      );
      if (members.length < 2) {
        continue;
      }
      for (let i: number = 0; i + 1 < members.length; i += 1) {
        constraints.push({ from: members[i], to: members[i + 1] });
      }
      if (align.direction === "row") {
        rowHints.push(members);
        horizontal = true;
      } else {
        columnHints.push(members);
      }
    }

    for (const edge of document.edges) {
      const fromChild: string | null = childInContainer(edge.from.id, container);
      const toChild: string | null = childInContainer(edge.to.id, container);
      if (fromChild === null || toChild === null || fromChild === toChild) {
        continue;
      }
      if (!index.has(fromChild) || !index.has(toChild)) {
        continue;
      }
      const fromSide: ArchitectureSide | null = edge.from.side;
      const toSide: ArchitectureSide | null = edge.to.side;
      if (
        fromSide === "L" ||
        fromSide === "R" ||
        toSide === "L" ||
        toSide === "R"
      ) {
        horizontal = true;
      }
      let before: string;
      let after: string;
      if (fromSide !== null) {
        if (fromSide === "R" || fromSide === "B") {
          before = fromChild;
          after = toChild;
        } else {
          before = toChild;
          after = fromChild;
        }
      } else if (toSide !== null) {
        if (toSide === "L" || toSide === "T") {
          before = fromChild;
          after = toChild;
        } else {
          before = toChild;
          after = fromChild;
        }
      } else {
        const fromIndex: number = index.get(fromChild) ?? 0;
        const toIndex: number = index.get(toChild) ?? 0;
        before = fromIndex <= toIndex ? fromChild : toChild;
        after = fromIndex <= toIndex ? toChild : fromChild;
      }
      constraints.push({ from: before, to: after });
    }

    return {
      order: stableTopo(ids, constraints),
      rowHints,
      columnHints,
      constraints,
      horizontal,
    };
  };

  /** Swap members of a column hint into one column, without moving row hints. */
  const alignColumns = (
    order: readonly string[],
    hints: readonly (readonly string[])[],
    columns: number,
    locked: ReadonlySet<string>,
  ): string[] => {
    const current: string[] = [...order];
    for (const hint of hints) {
      const members: string[] = hint.filter(
        (member: string): boolean => current.includes(member) && !locked.has(member),
      );
      if (members.length < 2) {
        continue;
      }
      const start: number = current.indexOf(members[0]);
      for (let j: number = 1; j < members.length; j += 1) {
        const target: number = start + j * columns;
        if (target >= current.length) {
          break;
        }
        const from: number = current.indexOf(members[j]);
        if (from === -1 || from === target) {
          continue;
        }
        if (locked.has(current[target])) {
          continue;
        }
        const swapped: string = current[target];
        current[target] = current[from];
        current[from] = swapped;
      }
    }
    return current;
  };

  /** Reinsert row-hint members as one contiguous block inside one row. */
  const alignRows = (
    order: readonly string[],
    hints: readonly (readonly string[])[],
    columns: number,
  ): string[] => {
    let current: string[] = [...order];
    for (let pass: number = 0; pass < 3; pass += 1) {
      let changed: boolean = false;
      for (const hint of hints) {
        if (hint.length < 2 || hint.length > columns) {
          continue;
        }
        const positions: number[] = hint
          .map((member: string): number => current.indexOf(member))
          .filter((position: number): boolean => position >= 0);
        if (positions.length < 2) {
          continue;
        }
        const targetRow: number = Math.floor(Math.min(...positions) / columns);
        if (
          positions.every(
            (position: number): boolean =>
              Math.floor(position / columns) === targetRow,
          )
        ) {
          continue;
        }
        const block: string[] = hint.filter((member: string): boolean =>
          current.includes(member),
        );
        const rest: string[] = current.filter(
          (member: string): boolean => !block.includes(member),
        );
        const start: number = Math.min(targetRow * columns, rest.length);
        current = [...rest.slice(0, start), ...block, ...rest.slice(start)];
        changed = true;
      }
      if (!changed) {
        break;
      }
    }
    return current;
  };

  const buildGrid = (
    container: string,
    entries: readonly ChildEntry[],
    arrangement: Arrangement,
  ): GridResult => {
    const count: number = entries.length;
    if (count === 0) {
      return { entries: [], columns: 0, rows: 0, width: 0, height: 0 };
    }
    const byId: Map<string, ChildEntry> = new Map<string, ChildEntry>(
      entries.map((entry: ChildEntry): [string, ChildEntry] => [entry.id, entry]),
    );

    let rowMax: number = 1;
    for (const hint of arrangement.rowHints) {
      rowMax = Math.max(rowMax, Math.min(hint.length, count));
    }
    let columns: number = Math.max(1, Math.ceil(Math.sqrt(count)), rowMax);
    let columnCap: number = count;
    for (const hint of arrangement.columnHints) {
      if (hint.length > 1) {
        columnCap = Math.min(columnCap, Math.max(1, Math.ceil(count / hint.length)));
      }
    }
    columns = Math.max(rowMax, Math.min(columns, columnCap));
    columns = Math.max(
      Math.min(rowMax, count),
      Math.min(columns, count, metrics.maxColumns),
    );

    /*
     * Portrait groups: a group reads as a tall block, so never keep more
     * columns than rows. The rotation is an exact transpose of the initial
     * grid (including its hints): old rows become the columns. Row hints are
     * best effort; a hint longer than the transposed column count is dropped
     * by alignRows below.
     */
    let rows: number = Math.ceil(count / columns);
    if (columns > rows) {
      const transposedColumns: number = rows;
      columns = transposedColumns;
      rows = Math.ceil(count / columns);
    }

    const locked: Set<string> = new Set<string>();
    for (const hint of arrangement.rowHints) {
      for (const member of hint) {
        locked.add(member);
      }
    }

    let order: string[] = alignColumns(
      arrangement.order,
      arrangement.columnHints,
      columns,
      locked,
    );
    order = alignRows(order, arrangement.rowHints, columns);

    const zeroes = (length: number): number[] => {
      const values: number[] = [];
      for (let i: number = 0; i < length; i += 1) {
        values.push(0);
      }
      return values;
    };
    const columnWidths: number[] = zeroes(columns);
    const rowHeights: number[] = zeroes(rows);
    order.forEach((id: string, position: number): void => {
      const entry: ChildEntry | undefined = byId.get(id);
      if (entry === undefined) {
        return;
      }
      const column: number = position % columns;
      const row: number = Math.floor(position / columns);
      columnWidths[column] = Math.max(columnWidths[column], entry.size.width);
      rowHeights[row] = Math.max(rowHeights[row], entry.size.height);
    });
    const columnOffsets: number[] = [];
    const columnGap: number =
      metrics.gridGap + (boosts.columns.get(container) ?? 0);
    const rowGap: number = metrics.gridGap + (boosts.rows.get(container) ?? 0);
    let cursorX: number = 0;
    for (const width of columnWidths) {
      columnOffsets.push(cursorX);
      cursorX += width + columnGap;
    }
    const rowOffsets: number[] = [];
    let cursorY: number = 0;
    for (const height of rowHeights) {
      rowOffsets.push(cursorY);
      cursorY += height + rowGap;
    }

    const placed: ChildEntry[] = [];
    order.forEach((id: string, position: number): void => {
      const entry: ChildEntry | undefined = byId.get(id);
      if (entry === undefined) {
        return;
      }
      const column: number = position % columns;
      const row: number = Math.floor(position / columns);
      placed.push({ ...entry, x: columnOffsets[column], y: rowOffsets[row] });
    });

    return {
      entries: placed,
      columns,
      rows,
      width: Math.max(0, cursorX - metrics.gridGap),
      height: Math.max(0, cursorY - metrics.gridGap),
    };
  };

  const measureGroup = (id: string): Size => {
    const cached: Size | undefined = groupSizes.get(id);
    if (cached !== undefined) {
      return cached;
    }
    if (busyGroups.has(id)) {
      return {
        width: metrics.minGroupWidth,
        height: metrics.groupTitleHeight + 2 * metrics.groupPadding,
      };
    }
    busyGroups.add(id);
    const childIds: readonly string[] = childrenOf.get(id) ?? [];
    const entries: ChildEntry[] = childIds.map(
      (childId: string): ChildEntry => ({
        id: childId,
        kind: kindOf.get(childId) ?? "service",
        line: lineOf.get(childId) ?? 0,
        size: entrySize(childId),
        x: 0,
        y: 0,
      }),
    );
    const arrangement: Arrangement = orderChildren(id, entries);
    const grid: GridResult = buildGrid(id, entries, arrangement);
    grids.set(id, grid);
    busyGroups.delete(id);
    const size: Size = {
      width: Math.max(
        metrics.minGroupWidth,
        grid.width + 2 * metrics.groupPadding,
      ),
      height:
        metrics.groupTitleHeight +
        metrics.groupTitleGap +
        (boosts.title.get(id) ?? 0) +
        grid.height +
        metrics.groupPadding,
    };
    groupSizes.set(id, size);
    return size;
  };

  // ---- Root row ----------------------------------------------------------

  /*
   * Root items read as one horizontal band: the browser on the left, then the
   * groups, then deployment notes. Horizontal port relations keep their
   * left-to-right topological order; with only vertical relations the row is
   * ordered by role (sources, middle, sinks) and declaration order. Very wide
   * diagrams wrap at a fixed width so the row never grows without bound.
   */
  const MAX_ROOT_ROW_WIDTH: number = 4096;

  const layerOrder = (
    ids: readonly string[],
    constraints: readonly Constraint[],
  ): string[] => {
    const indegree: Map<string, number> = new Map<string, number>();
    const outdegree: Map<string, number> = new Map<string, number>();
    const index: Map<string, number> = new Map<string, number>();
    ids.forEach((id: string, position: number): void => {
      indegree.set(id, 0);
      outdegree.set(id, 0);
      index.set(id, position);
    });
    for (const constraint of constraints) {
      if (
        constraint.from === constraint.to ||
        !indegree.has(constraint.from) ||
        !indegree.has(constraint.to)
      ) {
        continue;
      }
      indegree.set(constraint.to, (indegree.get(constraint.to) ?? 0) + 1);
      outdegree.set(constraint.from, (outdegree.get(constraint.from) ?? 0) + 1);
    }
    const rank = (id: string): number => {
      const incoming: number = indegree.get(id) ?? 0;
      const outgoing: number = outdegree.get(id) ?? 0;
      if (incoming === 0 && outgoing > 0) {
        return 0;
      }
      if (outgoing === 0 && incoming > 0) {
        return 2;
      }
      return 1;
    };
    return [...ids].sort(
      (a: string, b: string): number =>
        rank(a) - rank(b) ||
        (index.get(a) ?? 0) - (index.get(b) ?? 0),
    );
  };

  const rootChildIds: readonly string[] = childrenOf.get(ROOT) ?? [];
  const rootEntries: ChildEntry[] = rootChildIds.map(
    (id: string): ChildEntry => ({
      id,
      kind: kindOf.get(id) ?? "service",
      line: lineOf.get(id) ?? 0,
      size: entrySize(id),
      x: 0,
      y: 0,
    }),
  );
  const rootArrangement: Arrangement = orderChildren(ROOT, rootEntries);
  const rootById: Map<string, ChildEntry> = new Map<string, ChildEntry>(
    rootEntries.map((entry: ChildEntry): [string, ChildEntry] => [entry.id, entry]),
  );
  const rootOrder: readonly string[] = rootArrangement.horizontal
    ? rootArrangement.order
    : layerOrder(rootChildIds, rootArrangement.constraints);
  const orderedRoot: ChildEntry[] = [];
  let rowX: number = 0;
  let rowY: number = 0;
  let rowHeight: number = 0;
  for (const id of rootOrder) {
    const entry: ChildEntry | undefined = rootById.get(id);
    if (entry === undefined) {
      continue;
    }
    if (rowX > 0 && rowX + entry.size.width > MAX_ROOT_ROW_WIDTH) {
      rowY += rowHeight + metrics.groupGap;
      rowX = 0;
      rowHeight = 0;
    }
    entry.x = rowX;
    entry.y = rowY;
    rowX += entry.size.width + metrics.groupGap;
    rowHeight = Math.max(rowHeight, entry.size.height);
    orderedRoot.push(entry);
  }

  // ---- Absolute placement ------------------------------------------------

  const placedGroups: PlacedGroup[] = [];
  const placedServices: PlacedService[] = [];
  const placedJunctions: PlacedJunction[] = [];

  const placeContainer = (
    entries: readonly ChildEntry[],
    originX: number,
    originY: number,
    depth: number,
  ): void => {
    for (const entry of entries) {
      const box: Box = {
        x: finite(originX + entry.x),
        y: finite(originY + entry.y),
        width: finite(entry.size.width),
        height: finite(entry.size.height),
      };
      if (entry.kind === "group") {
        const group: ArchitectureGroup | undefined = groupsById.get(entry.id);
        if (group === undefined) {
          continue;
        }
        placedGroups.push({
          id: group.id,
          title: group.title,
          icon: resolveArchitectureIcon(group.icon),
          parentId: parentOf.get(group.id) ?? null,
          depth,
          box,
        });
        const grid: GridResult | undefined = grids.get(entry.id);
        if (grid !== undefined) {
          placeContainer(
            grid.entries,
            box.x + metrics.groupPadding,
            box.y +
              metrics.groupTitleHeight +
              metrics.groupTitleGap +
              (boosts.title.get(entry.id) ?? 0),
            depth + 1,
          );
        }
      } else if (entry.kind === "service") {
        const service: ArchitectureService | undefined = servicesById.get(entry.id);
        if (service === undefined) {
          continue;
        }
        const measured: MeasuredService = measureService(service);
        placedServices.push({
          service,
          icon: resolveArchitectureIcon(service.icon),
          lines: measured.lines,
          box,
        });
      } else {
        const junction: ArchitectureJunction | undefined = junctionsById.get(entry.id);
        if (junction === undefined) {
          continue;
        }
        placedJunctions.push({ junction, box });
      }
    }
  };
  placeContainer(orderedRoot, 0, 0, 0);

  const boxes: Map<string, NodeBox> = new Map<string, NodeBox>();
  for (const group of placedGroups) {
    boxes.set(group.id, { kind: "group", box: group.box, parentGroup: group.parentId });
  }
  for (const service of placedServices) {
    boxes.set(service.service.id, {
      kind: "service",
      box: service.box,
      parentGroup: service.service.groupId,
    });
  }
  for (const junction of placedJunctions) {
    boxes.set(junction.junction.id, {
      kind: "junction",
      box: junction.box,
      parentGroup: junction.junction.groupId,
    });
  }

  // ---- Edge routing ------------------------------------------------------

  const inferSides = (from: Box, to: Box): readonly [ArchitectureSide, ArchitectureSide] => {
    const fromX: number = from.x + from.width / 2;
    const fromY: number = from.y + from.height / 2;
    const toX: number = to.x + to.width / 2;
    const toY: number = to.y + to.height / 2;
    const dx: number = toX - fromX;
    const dy: number = toY - fromY;
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? ["R", "L"] : ["L", "R"];
    }
    return dy >= 0 ? ["B", "T"] : ["T", "B"];
  };

  interface AnchorBase {
    readonly kind: ArchitectureEndpointKind;
    readonly box: Box;
    readonly side: ArchitectureSide;
    readonly anchorId: string;
  }

  const anchorBase = (
    endpoint: ArchitectureEndpoint,
    side: ArchitectureSide,
  ): AnchorBase | null => {
    const node: NodeBox | undefined = boxes.get(endpoint.id);
    if (node === undefined) {
      return null;
    }
    if (node.kind === "group") {
      return { kind: "group", box: node.box, side, anchorId: endpoint.id };
    }
    if (endpoint.group && node.parentGroup !== null) {
      const parent: NodeBox | undefined = boxes.get(node.parentGroup);
      if (parent !== undefined) {
        return { kind: "group", box: parent.box, side, anchorId: node.parentGroup };
      }
    }
    return { kind: node.kind, box: node.box, side, anchorId: endpoint.id };
  };

  const portUses: Map<string, PortUse[]> = new Map<string, PortUse[]>();
  const edgeMeta: {
    readonly index: number;
    readonly edge: ArchitectureEdge;
    readonly from: AnchorBase;
    readonly to: AnchorBase;
  }[] = [];

  document.edges.forEach((edge: ArchitectureEdge, edgeIndex: number): void => {
    const fromNode: NodeBox | undefined = boxes.get(edge.from.id);
    const toNode: NodeBox | undefined = boxes.get(edge.to.id);
    if (fromNode === undefined || toNode === undefined) {
      return;
    }
    let fromSide: ArchitectureSide | null = edge.from.side;
    let toSide: ArchitectureSide | null = edge.to.side;
    if (fromSide === null && toSide === null) {
      const inferred: readonly [ArchitectureSide, ArchitectureSide] = inferSides(
        fromNode.box,
        toNode.box,
      );
      fromSide = inferred[0];
      toSide = inferred[1];
    } else if (fromSide === null) {
      fromSide = opposite(toSide ?? "L");
    } else if (toSide === null) {
      toSide = opposite(fromSide);
    }
    const from: AnchorBase | null = anchorBase(edge.from, fromSide ?? "R");
    const to: AnchorBase | null = anchorBase(edge.to, toSide ?? "L");
    if (from === null || to === null) {
      return;
    }
    if (from.kind !== "group") {
      const key: string = `${from.anchorId}:${from.side}`;
      const uses: PortUse[] | undefined = portUses.get(key);
      const use: PortUse = { edgeIndex, end: "from" };
      if (uses === undefined) {
        portUses.set(key, [use]);
      } else {
        uses.push(use);
      }
    }
    if (to.kind !== "group") {
      const key: string = `${to.anchorId}:${to.side}`;
      const uses: PortUse[] | undefined = portUses.get(key);
      const use: PortUse = { edgeIndex, end: "to" };
      if (uses === undefined) {
        portUses.set(key, [use]);
      } else {
        uses.push(use);
      }
    }
    edgeMeta.push({ index: edgeIndex, edge, from, to });
  });

  const portOffset: Map<string, number> = new Map<string, number>();
  for (const uses of portUses.values()) {
    uses.forEach((use: PortUse, position: number): void => {
      portOffset.set(
        `${use.edgeIndex}:${use.end}`,
        (position - (uses.length - 1) / 2) * metrics.portSpacing,
      );
    });
  }

  const nodeAnchor = (
    anchor: AnchorBase,
    offset: number,
    otherCenter: ArchitecturePoint,
  ): ArchitecturePoint => {
    const box: Box = anchor.box;
    const centerX: number = box.x + box.width / 2;
    const centerY: number = box.y + box.height / 2;

    if (boxes.get(anchor.anchorId)?.kind === "junction" && anchor.kind !== "group") {
      const reach: number = metrics.junctionSize / 2 + metrics.junctionClearance;
      switch (anchor.side) {
        case "T":
          return { x: centerX, y: centerY - reach };
        case "B":
          return { x: centerX, y: centerY + reach };
        case "L":
          return { x: centerX - reach, y: centerY };
        case "R":
          return { x: centerX + reach, y: centerY };
      }
    }

    if (anchor.kind === "group") {
      const minX: number = box.x + metrics.groupPadding;
      const maxX: number = box.x + box.width - metrics.groupPadding;
      const minY: number = box.y + metrics.groupTitleHeight;
      const maxY: number = box.y + box.height - metrics.groupPadding;
      switch (anchor.side) {
        case "T":
          return { x: clamp(otherCenter.x, minX, maxX), y: box.y };
        case "B":
          return { x: clamp(otherCenter.x, minX, maxX), y: box.y + box.height };
        case "L":
          return { x: box.x, y: clamp(otherCenter.y, minY, maxY) };
        case "R":
          return { x: box.x + box.width, y: clamp(otherCenter.y, minY, maxY) };
      }
    }

    const limitX: number = Math.max(0, box.width / 2 - metrics.portInset);
    const limitY: number = Math.max(0, box.height / 2 - metrics.portInset);
    switch (anchor.side) {
      case "T":
        return { x: centerX + clamp(offset, -limitX, limitX), y: box.y };
      case "B":
        return {
          x: centerX + clamp(offset, -limitX, limitX),
          y: box.y + box.height,
        };
      case "L":
        return { x: box.x, y: centerY + clamp(offset, -limitY, limitY) };
      case "R":
        return {
          x: box.x + box.width,
          y: centerY + clamp(offset, -limitY, limitY),
        };
    }
  };

  /**
   * Route two stubs whose directions share one axis: a channel on the
   * perpendicular side, or a two-channel detour when the ports point away
   * from each other and one channel cannot satisfy both.
   */
  const routeParallel = (
    p: ArchitecturePoint,
    q: ArchitecturePoint,
    directionA: ArchitecturePoint,
    approach: number,
    axis: "x" | "y",
    channelOffset: number,
  ): ArchitecturePoint[] => {
    const along: "x" | "y" = axis === "x" ? "y" : "x";
    const dA: number = directionA[axis];
    let lower: number = -Infinity;
    let upper: number = Infinity;
    if (dA > 0) {
      lower = Math.max(lower, p[axis]);
    } else {
      upper = Math.min(upper, p[axis]);
    }
    if (approach > 0) {
      upper = Math.min(upper, q[axis]);
    } else {
      lower = Math.max(lower, q[axis]);
    }
    const onAxis = (base: ArchitecturePoint, coordinate: number): ArchitecturePoint =>
      axis === "x" ? { x: coordinate, y: base.y } : { x: base.x, y: coordinate };
    const corner = (alongValue: number, axisValue: number): ArchitecturePoint =>
      axis === "x" ? { x: axisValue, y: alongValue } : { x: alongValue, y: axisValue };

    if (lower <= upper) {
      const desired: number = (p[axis] + q[axis]) / 2 + channelOffset;
      const channel: number = clamp(desired, lower, upper);
      return [p, onAxis(p, channel), onAxis(q, channel), q];
    }
    const first: number = dA > 0 ? p[axis] + 16 : p[axis] - 16;
    const second: number = approach > 0 ? q[axis] - 16 : q[axis] + 16;
    const cross: number = (p[along] + q[along]) / 2 + channelOffset;
    return [
      p,
      onAxis(p, first),
      corner(cross, first),
      corner(cross, second),
      onAxis(q, second),
      q,
    ];
  };

  const routeOrthogonal = (
    p1: ArchitecturePoint,
    directionA: ArchitecturePoint,
    q1: ArchitecturePoint,
    directionB: ArchitecturePoint,
    channelOffset: number,
  ): ArchitecturePoint[] => {
    if (Math.abs(p1.x - q1.x) < 0.5 && Math.abs(p1.y - q1.y) < 0.5) {
      const perpendicular: ArchitecturePoint = { x: -directionA.y, y: directionA.x };
      return [
        p1,
        { x: p1.x + directionA.x * 24, y: p1.y + directionA.y * 24 },
        {
          x: p1.x + directionA.x * 24 + perpendicular.x * 24,
          y: p1.y + directionA.y * 24 + perpendicular.y * 24,
        },
        { x: p1.x + perpendicular.x * 24, y: p1.y + perpendicular.y * 24 },
        p1,
      ];
    }

    const horizontalA: boolean = directionA.x !== 0;
    const horizontalB: boolean = directionB.x !== 0;

    if (horizontalA && horizontalB) {
      return routeParallel(p1, q1, directionA, -directionB.x, "x", channelOffset);
    }
    if (!horizontalA && !horizontalB) {
      return routeParallel(p1, q1, directionA, -directionB.y, "y", channelOffset);
    }

    if (horizontalA) {
      const approachY: number = -directionB.y;
      if (
        (q1.x - p1.x) * directionA.x >= 0 &&
        (q1.y - p1.y) * approachY >= 0
      ) {
        return [p1, { x: q1.x, y: p1.y }, q1];
      }
      const channel: number = p1.x + directionA.x * 16;
      const beforeB: ArchitecturePoint = {
        x: q1.x,
        y: q1.y + directionB.y * 16,
      };
      return [p1, { x: channel, y: p1.y }, { x: channel, y: beforeB.y }, beforeB, q1];
    }

    const approachX: number = -directionB.x;
    if ((q1.y - p1.y) * directionA.y >= 0 && (q1.x - p1.x) * approachX >= 0) {
      return [p1, { x: p1.x, y: q1.y }, q1];
    }
    const channel: number = p1.y + directionA.y * 16;
    const beforeB: ArchitecturePoint = {
      x: q1.x + directionB.x * 16,
      y: q1.y,
    };
    return [p1, { x: p1.x, y: channel }, { x: beforeB.x, y: channel }, beforeB, q1];
  };

  const simplify = (points: readonly ArchitecturePoint[]): ArchitecturePoint[] => {
    const deduped: ArchitecturePoint[] = [];
    for (const point of points) {
      const last: ArchitecturePoint | undefined = deduped[deduped.length - 1];
      if (
        last === undefined ||
        Math.abs(last.x - point.x) > 0.001 ||
        Math.abs(last.y - point.y) > 0.001
      ) {
        deduped.push(point);
      }
    }
    const result: ArchitecturePoint[] = [];
    for (let i: number = 0; i < deduped.length; i += 1) {
      const prev: ArchitecturePoint | undefined = result[result.length - 1];
      const current: ArchitecturePoint = deduped[i];
      const next: ArchitecturePoint | undefined = deduped[i + 1];
      if (prev !== undefined && next !== undefined) {
        const inX: number = current.x - prev.x;
        const inY: number = current.y - prev.y;
        const outX: number = next.x - current.x;
        const outY: number = next.y - current.y;
        const sameDirection: boolean = inX * outX + inY * outY > 0;
        const straightX: boolean =
          Math.abs(inX) < 0.001 && Math.abs(outX) < 0.001;
        const straightY: boolean =
          Math.abs(inY) < 0.001 && Math.abs(outY) < 0.001;
        if (sameDirection && (straightX || straightY)) {
          continue;
        }
      }
      result.push(current);
    }
    return result;
  };

  interface PreparedEdge {
    readonly meta: {
      readonly index: number;
      readonly edge: ArchitectureEdge;
      readonly from: AnchorBase;
      readonly to: AnchorBase;
    };
    readonly fromAnchor: ArchitecturePoint;
    readonly toAnchor: ArchitecturePoint;
    readonly p1: ArchitecturePoint;
    readonly q1: ArchitecturePoint;
    readonly directionA: ArchitecturePoint;
    readonly directionB: ArchitecturePoint;
  }

  const preparedEdges: PreparedEdge[] = [];
  edgeMeta.forEach((meta): void => {
    const from: AnchorBase = meta.from;
    const to: AnchorBase = meta.to;
    const fromCenter: ArchitecturePoint = {
      x: from.box.x + from.box.width / 2,
      y: from.box.y + from.box.height / 2,
    };
    const toCenter: ArchitecturePoint = {
      x: to.box.x + to.box.width / 2,
      y: to.box.y + to.box.height / 2,
    };
    const fromAnchor: ArchitecturePoint = nodeAnchor(
      from,
      portOffset.get(`${meta.index}:from`) ?? 0,
      toCenter,
    );
    const toAnchor: ArchitecturePoint = nodeAnchor(
      to,
      portOffset.get(`${meta.index}:to`) ?? 0,
      fromCenter,
    );
    const directionA: ArchitecturePoint = outward(from.side);
    const directionB: ArchitecturePoint = outward(to.side);
    let p1: ArchitecturePoint = {
      x: fromAnchor.x + directionA.x * metrics.stubLength,
      y: fromAnchor.y + directionA.y * metrics.stubLength,
    };
    let q1: ArchitecturePoint = {
      x: toAnchor.x + directionB.x * metrics.stubLength,
      y: toAnchor.y + directionB.y * metrics.stubLength,
    };
    /*
     * Two facing ports can be closer than two stubs (adjacent boxes). Clamp
     * both stubs to half the gap so they never cross and the route has no
     * hairpin; with no gap the route starts at the anchors.
     */
    const sameAxis: boolean =
      (directionA.x !== 0 && directionB.x !== 0) ||
      (directionA.y !== 0 && directionB.y !== 0);
    if (sameAxis) {
      const axis: "x" | "y" = directionA.x !== 0 ? "x" : "y";
      if (directionA[axis] * directionB[axis] < 0) {
        const gap: number =
          (toAnchor[axis] - fromAnchor[axis]) * directionA[axis];
        if (gap < 2 * metrics.stubLength) {
          // The start point must still clear the card's routing clearance.
          const reach: number = Math.max(metrics.edgeClearance, gap / 2);
          p1 = {
            x: fromAnchor.x + directionA.x * reach,
            y: fromAnchor.y + directionA.y * reach,
          };
          q1 = {
            x: toAnchor.x + directionB.x * reach,
            y: toAnchor.y + directionB.y * reach,
          };
        }
      }
    }
    preparedEdges.push({
      meta,
      fromAnchor,
      toAnchor,
      p1,
      q1,
      directionA,
      directionB,
    });
  });

  // ---- Routing lattice ---------------------------------------------------

  /*
   * Orthogonal visibility lattice. Candidate lines are the ports and stubs,
   * every box boundary plus a clearance, and each group's padding corridors.
   * A move along a lattice line is allowed unless its open segment enters a
   * service/junction card or a group title band (each inflated by the
   * clearance). Group side and bottom borders are not obstacles: edges may
   * enter there and use the internal corridors.
   */
  const TITLE_CLEARANCE: number = 4;
  const CARD_CLEARANCE: number = metrics.edgeClearance;
  const TURN_PENALTY: number = 24;
  const MAX_LATTICE_CELLS: number = 250000;
  const MAX_ASTAR_EXPANSIONS: number = 120000;
  const MAX_TOTAL_EXPANSIONS: number = 3000000;

  const roundCoordinate = (value: number): number =>
    Math.round(value * 1000) / 1000;

  const titleBands: readonly Box[] = placedGroups.map(
    (group: PlacedGroup): Box => ({
      x: group.box.x,
      y: group.box.y,
      width: group.box.width,
      height: metrics.groupTitleHeight,
    }),
  );

  /*
   * Group frame borders. Edges may cross them perpendicularly, but may not run
   * alongside one inside the clearance, and may not cross one near a corner.
   */
  interface BorderWall {
    readonly axis: "horizontal" | "vertical";
    readonly fixed: number;
    readonly start: number;
    readonly end: number;
  }

  const borderWalls: BorderWall[] = [];
  for (const group of placedGroups) {
    const box: Box = group.box;
    borderWalls.push(
      { axis: "horizontal", fixed: box.y, start: box.x, end: box.x + box.width },
      {
        axis: "horizontal",
        fixed: box.y + box.height,
        start: box.x,
        end: box.x + box.width,
      },
      { axis: "vertical", fixed: box.x, start: box.y, end: box.y + box.height },
      {
        axis: "vertical",
        fixed: box.x + box.width,
        start: box.y,
        end: box.y + box.height,
      },
    );
  }

  const inflate = (box: Box, amount: number): Box => ({
    x: box.x - amount,
    y: box.y - amount,
    width: box.width + amount * 2,
    height: box.height + amount * 2,
  });

  const xValues: number[] = [];
  const yValues: number[] = [];
  const pushValue = (list: number[], value: number): void => {
    if (Number.isFinite(value)) {
      list.push(roundCoordinate(value));
    }
  };

  let contentMinX: number = Infinity;
  let contentMinY: number = Infinity;
  let contentMaxX: number = -Infinity;
  let contentMaxY: number = -Infinity;
  for (const node of boxes.values()) {
    contentMinX = Math.min(contentMinX, node.box.x);
    contentMinY = Math.min(contentMinY, node.box.y);
    contentMaxX = Math.max(contentMaxX, node.box.x + node.box.width);
    contentMaxY = Math.max(contentMaxY, node.box.y + node.box.height);
  }
  if (Number.isFinite(contentMinX)) {
    pushValue(xValues, contentMinX - metrics.margin);
    pushValue(xValues, contentMaxX + metrics.margin);
    pushValue(yValues, contentMinY - metrics.margin);
    pushValue(yValues, contentMaxY + metrics.margin);
  }

  const pushBoxBoundaries = (box: Box, clearance: number): void => {
    const horizontal: readonly number[] = [
      box.x - clearance,
      box.x,
      box.x + box.width,
      box.x + box.width + clearance,
    ];
    const vertical: readonly number[] = [
      box.y - clearance,
      box.y,
      box.y + box.height,
      box.y + box.height + clearance,
    ];
    for (const value of horizontal) {
      pushValue(xValues, value);
    }
    for (const value of vertical) {
      pushValue(yValues, value);
    }
  };
  for (const group of placedGroups) {
    // A line this far out is the nearest an edge may run alongside a border.
    pushBoxBoundaries(group.box, CARD_CLEARANCE);
  }
  for (const service of placedServices) {
    pushBoxBoundaries(service.box, CARD_CLEARANCE);
  }
  for (const junction of placedJunctions) {
    pushBoxBoundaries(junction.box, CARD_CLEARANCE);
  }
  for (const band of titleBands) {
    pushBoxBoundaries(band, TITLE_CLEARANCE);
  }

  /*
   * Padding corridors: the lane just under a title band is exactly where a
   * service's top stub ends (title 32 + padding 20 - stub 12 = 40), so an edge
   * can travel there without touching the band or the first card row.
   */
  for (const group of placedGroups) {
    const box: Box = group.box;
    pushValue(xValues, box.x + metrics.groupPadding);
    pushValue(xValues, box.x + box.width - metrics.groupPadding);
  }

  for (const prepared of preparedEdges) {
    pushValue(xValues, prepared.fromAnchor.x);
    pushValue(yValues, prepared.fromAnchor.y);
    pushValue(xValues, prepared.toAnchor.x);
    pushValue(yValues, prepared.toAnchor.y);
    pushValue(xValues, prepared.p1.x);
    pushValue(yValues, prepared.p1.y);
    pushValue(xValues, prepared.q1.x);
    pushValue(yValues, prepared.q1.y);
  }

  /*
   * Fill every band wide enough with lane lines one track apart, each at
   * least one track from the band's own boundaries. This is what gives the
   * title corridor, the group side/bottom corridors, the root gaps, and the
   * outer margins several parallel lanes instead of one shared line.
   */
  const fillLanes = (values: number[]): void => {
    const sorted: number[] = [...new Set<number>(values)].sort(
      (a: number, b: number): number => a - b,
    );
    for (let i: number = 0; i + 1 < sorted.length; i += 1) {
      const lower: number = sorted[i];
      const upper: number = sorted[i + 1];
      for (
        let lane: number = lower + metrics.edgeTrackGap;
        lane <= upper - metrics.edgeTrackGap + 0.001;
        lane += metrics.edgeTrackGap
      ) {
        values.push(roundCoordinate(lane));
      }
    }
  };
  fillLanes(xValues);
  fillLanes(yValues);

  const uniqueSorted = (values: readonly number[]): number[] =>
    [...new Set<number>(values)].sort(
      (a: number, b: number): number => a - b,
    );
  const latticeXs: readonly number[] = uniqueSorted(xValues);
  const latticeYs: readonly number[] = uniqueSorted(yValues);

  interface Lattice {
    readonly xs: readonly number[];
    readonly ys: readonly number[];
    readonly xIndex: ReadonlyMap<number, number>;
    readonly yIndex: ReadonlyMap<number, number>;
    /** `blockedH[row][column]`: the move from column to column + 1. */
    readonly blockedH: readonly (readonly boolean[])[];
    /** `blockedV[row][column]`: the move from row to row + 1. */
    readonly blockedV: readonly (readonly boolean[])[];
  }

  const buildLattice = (): Lattice | null => {
    if (
      latticeXs.length < 2 ||
      latticeYs.length < 2 ||
      latticeXs.length * latticeYs.length > MAX_LATTICE_CELLS
    ) {
      return null;
    }
    const xIndex: Map<number, number> = new Map<number, number>();
    latticeXs.forEach((value: number, index: number): void => {
      xIndex.set(value, index);
    });
    const yIndex: Map<number, number> = new Map<number, number>();
    latticeYs.forEach((value: number, index: number): void => {
      yIndex.set(value, index);
    });
    const flags = (length: number): boolean[] => {
      const list: boolean[] = [];
      for (let i: number = 0; i < length; i += 1) {
        list.push(false);
      }
      return list;
    };
    const blockedH: boolean[][] = latticeYs.map(
      (): boolean[] => flags(latticeXs.length - 1),
    );
    const blockedV: boolean[][] = [];
    for (let row: number = 0; row + 1 < latticeYs.length; row += 1) {
      blockedV.push(flags(latticeXs.length));
    }

    const obstacles: readonly Box[] = [
      ...placedServices.map(
        (service: PlacedService): Box => inflate(service.box, CARD_CLEARANCE),
      ),
      ...placedJunctions.map(
        (junction: PlacedJunction): Box => inflate(junction.box, CARD_CLEARANCE),
      ),
      ...titleBands.map((band: Box): Box => inflate(band, TITLE_CLEARANCE)),
    ];
    for (const obstacle of obstacles) {
      const left: number | undefined = xIndex.get(roundCoordinate(obstacle.x));
      const right: number | undefined = xIndex.get(
        roundCoordinate(obstacle.x + obstacle.width),
      );
      const top: number | undefined = yIndex.get(roundCoordinate(obstacle.y));
      const bottom: number | undefined = yIndex.get(
        roundCoordinate(obstacle.y + obstacle.height),
      );
      if (
        left === undefined ||
        right === undefined ||
        top === undefined ||
        bottom === undefined
      ) {
        continue;
      }
      for (let row: number = top + 1; row < bottom; row += 1) {
        for (let column: number = left; column < right; column += 1) {
          blockedH[row][column] = true;
        }
      }
      for (let column: number = left + 1; column < right; column += 1) {
        for (let row: number = top; row < bottom; row += 1) {
          blockedV[row][column] = true;
        }
      }
    }
    return { xs: latticeXs, ys: latticeYs, xIndex, yIndex, blockedH, blockedV };
  };

  const lattice: Lattice | null = buildLattice();

  /*
   * A binary heap over parallel typed arrays, reused across searches: no
   * per-entry object allocation in the hottest loop. Entries are ordered by
   * f, then by larger g, then by insertion order, matching a stable A*.
   */
  let heapCapacity: number = 1024;
  let heapF: Float64Array = new Float64Array(heapCapacity);
  let heapG: Float64Array = new Float64Array(heapCapacity);
  let heapKey: Int32Array = new Int32Array(heapCapacity);
  let heapOrder: Int32Array = new Int32Array(heapCapacity);
  const heapEnsure = (needed: number): void => {
    if (needed <= heapCapacity) {
      return;
    }
    while (heapCapacity < needed) {
      heapCapacity *= 2;
    }
    const grownF: Float64Array = new Float64Array(heapCapacity);
    grownF.set(heapF);
    heapF = grownF;
    const grownG: Float64Array = new Float64Array(heapCapacity);
    grownG.set(heapG);
    heapG = grownG;
    const grownKey: Int32Array = new Int32Array(heapCapacity);
    grownKey.set(heapKey);
    heapKey = grownKey;
    const grownOrder: Int32Array = new Int32Array(heapCapacity);
    grownOrder.set(heapOrder);
    heapOrder = grownOrder;
  };

  /*
   * Lane ownership. Each routed edge reserves its straight segments; a later
   * edge may not share a collinear run and pays a large penalty for running
   * within one track of it. Perpendicular crossings stay free and are later
   * bridged by hop arcs. Occupancy is counted per unit lattice cell, so the
   * cost of a move is one lookup per nearby line instead of a scan over every
   * reserved interval.
   */
  type LaneMode = "hard" | "soft" | "ignore";

  const laneColumns: number = lattice === null ? 0 : lattice.xs.length;
  const laneRows: number = lattice === null ? 0 : lattice.ys.length;
  const occupiedH: Int32Array = new Int32Array(
    laneRows * Math.max(0, laneColumns - 1),
  );
  const occupiedV: Int32Array = new Int32Array(
    Math.max(0, laneRows - 1) * laneColumns,
  );
  const historyH: Float64Array = new Float64Array(laneRows);
  const historyV: Float64Array = new Float64Array(laneColumns);
  const COLLINEAR_COST: number = 1000000;
  const PARALLEL_COST: number = 50000;
  const HISTORY_COST: number = 10000;

  /** Lattice line indices within one track of each line, itself included. */
  const nearLines = (values: readonly number[]): number[][] => {
    const result: number[][] = [];
    for (let i: number = 0; i < values.length; i += 1) {
      const near: number[] = [];
      for (let j: number = 0; j < values.length; j += 1) {
        if (Math.abs(values[j] - values[i]) < metrics.edgeTrackGap - 0.5) {
          near.push(j);
        }
      }
      result.push(near);
    }
    return result;
  };
  const nearH: readonly (readonly number[])[] =
    lattice === null ? [] : nearLines(lattice.ys);
  const nearV: readonly (readonly number[])[] =
    lattice === null ? [] : nearLines(lattice.xs);

  /**
   * Apply one occupancy change. A release never goes below zero: negative
   * counts would turn lane penalties negative and attract routes onto busy
   * lines, so a bookkeeping slip is clamped instead of corrupting costs.
   */
  const applyOccupancy = (
    array: Int32Array,
    index: number,
    delta: number,
  ): void => {
    const next: number = array[index] + delta;
    array[index] = next < 0 ? 0 : next;
  };

  /**
   * Apply one straight run to an occupancy pair. Kept separate from the live
   * arrays so the routing audit can recompute the expected occupancy.
   */
  const applySegment = (
    horizontal: Int32Array,
    vertical: Int32Array,
    axis: "horizontal" | "vertical",
    fixed: number,
    start: number,
    end: number,
    delta: number,
  ): void => {
    if (lattice === null) {
      return;
    }
    const low: number = Math.min(start, end);
    const high: number = Math.max(start, end);
    if (high - low < 0.5) {
      return;
    }
    if (axis === "horizontal") {
      const row: number | undefined = lattice.yIndex.get(roundCoordinate(fixed));
      const from: number | undefined = lattice.xIndex.get(roundCoordinate(low));
      const to: number | undefined = lattice.xIndex.get(roundCoordinate(high));
      if (row === undefined || from === undefined || to === undefined) {
        return;
      }
      const span: number = laneColumns - 1;
      for (let column: number = from; column < to; column += 1) {
        applyOccupancy(horizontal, row * span + column, delta);
      }
      return;
    }
    const column: number | undefined = lattice.xIndex.get(roundCoordinate(fixed));
    const from: number | undefined = lattice.yIndex.get(roundCoordinate(low));
    const to: number | undefined = lattice.yIndex.get(roundCoordinate(high));
    if (column === undefined || from === undefined || to === undefined) {
      return;
    }
    for (let row: number = from; row < to; row += 1) {
      applyOccupancy(vertical, row * laneColumns + column, delta);
    }
  };

  const markSegment = (
    axis: "horizontal" | "vertical",
    fixed: number,
    start: number,
    end: number,
    delta: number,
  ): void => {
    applySegment(occupiedH, occupiedV, axis, fixed, start, end, delta);
  };

  /**
   * True when a move hugs or cuts a group border: parallel runs stay a
   * clearance away, and a perpendicular crossing must be away from a corner.
   */
  const wallBlocks = (
    moveAxis: "horizontal" | "vertical",
    fixed: number,
    start: number,
    end: number,
  ): boolean => {
    const low: number = Math.min(start, end);
    const high: number = Math.max(start, end);
    for (const wall of borderWalls) {
      if (wall.axis === moveAxis) {
        if (
          Math.abs(wall.fixed - fixed) < metrics.edgeClearance - 0.5 &&
          Math.min(high, wall.end) - Math.max(low, wall.start) > 0.5
        ) {
          return true;
        }
        continue;
      }
      if (low < wall.fixed && high > wall.fixed) {
        if (
          fixed < wall.start + metrics.edgeClearance - 0.5 ||
          fixed > wall.end - metrics.edgeClearance + 0.5
        ) {
          return true;
        }
      }
    }
    return false;
  };

  /**
   * Group-border blocking per lattice move, precomputed once: parallel runs
   * keep the clearance from a border, perpendicular crossings stay clear of
   * corners. The check is then one array lookup per move.
   */
  const wallBlockedH: readonly (readonly boolean[])[] =
    lattice === null
      ? []
      : lattice.ys.map((line: number): boolean[] => {
          const blocked: boolean[] = [];
          for (let column: number = 0; column + 1 < lattice.xs.length; column += 1) {
            blocked.push(
              wallBlocks("horizontal", line, lattice.xs[column], lattice.xs[column + 1]),
            );
          }
          return blocked;
        });
  const wallBlockedV: readonly (readonly boolean[])[] =
    lattice === null
      ? []
      : lattice.ys.slice(0, -1).map((_line: number, row: number): boolean[] => {
          const blocked: boolean[] = [];
          for (let column: number = 0; column < lattice.xs.length; column += 1) {
            blocked.push(
              wallBlocks(
                "vertical",
                lattice.xs[column],
                lattice.ys[row],
                lattice.ys[row + 1],
              ),
            );
          }
          return blocked;
        });

  /*
   * Flat, precomputed search tables. Indexing typed arrays instead of nested
   * arrays keeps the inner A* loop tight: one lookup per candidate move for
   * card and border blocking, one for coordinates, one for lane occupancy.
   */
  const latticeColumns: number = lattice === null ? 0 : lattice.xs.length;
  const latticeRows: number = lattice === null ? 0 : lattice.ys.length;
  const horizontalStride: number = Math.max(0, latticeColumns - 1);
  const cellCount: number = latticeColumns * latticeRows;
  const xsArray: Float64Array = new Float64Array(latticeColumns);
  const ysArray: Float64Array = new Float64Array(latticeRows);
  for (let i: number = 0; i < latticeColumns; i += 1) {
    xsArray[i] = lattice?.xs[i] ?? 0;
  }
  for (let i: number = 0; i < latticeRows; i += 1) {
    ysArray[i] = lattice?.ys[i] ?? 0;
  }
  const stepX: Float64Array = new Float64Array(Math.max(0, latticeColumns - 1));
  for (let i: number = 0; i + 1 < latticeColumns; i += 1) {
    stepX[i] = xsArray[i + 1] - xsArray[i];
  }
  const stepY: Float64Array = new Float64Array(Math.max(0, latticeRows - 1));
  for (let i: number = 0; i + 1 < latticeRows; i += 1) {
    stepY[i] = ysArray[i + 1] - ysArray[i];
  }
  const cellColumn: Int32Array = new Int32Array(cellCount);
  const cellRow: Int32Array = new Int32Array(cellCount);
  for (let row: number = 0; row < latticeRows; row += 1) {
    for (let column: number = 0; column < latticeColumns; column += 1) {
      cellColumn[row * latticeColumns + column] = column;
      cellRow[row * latticeColumns + column] = row;
    }
  }
  const moveBlockedH: Uint8Array = new Uint8Array(
    latticeRows * horizontalStride,
  );
  const moveBlockedV: Uint8Array = new Uint8Array(
    Math.max(0, latticeRows - 1) * latticeColumns,
  );
  for (let row: number = 0; row < latticeRows; row += 1) {
    for (let column: number = 0; column < horizontalStride; column += 1) {
      moveBlockedH[row * horizontalStride + column] =
        lattice?.blockedH[row][column] === true ||
        wallBlockedH[row][column] === true
          ? 1
          : 0;
    }
  }
  for (let row: number = 0; row + 1 < latticeRows; row += 1) {
    for (let column: number = 0; column < latticeColumns; column += 1) {
      moveBlockedV[row * latticeColumns + column] =
        lattice?.blockedV[row][column] === true ||
        wallBlockedV[row][column] === true
          ? 1
          : 0;
    }
  }
  const bestBuffer: Float64Array = new Float64Array(cellCount * 3);
  const parentBuffer: Int32Array = new Int32Array(cellCount * 3);

  /**
   * Shortest orthogonal route on the lattice with a turn penalty.
   * Returns the polyline from the start stub to the goal stub, or null when
   * no route exists within the expansion budget.
   */
  const routeLattice = (
    start: ArchitecturePoint,
    directionA: ArchitecturePoint,
    goal: ArchitecturePoint,
    budget: { remaining: number },
    mode: LaneMode = "hard",
    expansionCap: number = MAX_ASTAR_EXPANSIONS,
  ): ArchitecturePoint[] | null => {
    if (lattice === null || budget.remaining <= 0) {
      return null;
    }
    const startX: number | undefined = lattice.xIndex.get(
      roundCoordinate(start.x),
    );
    const startY: number | undefined = lattice.yIndex.get(
      roundCoordinate(start.y),
    );
    const goalX: number | undefined = lattice.xIndex.get(
      roundCoordinate(goal.x),
    );
    const goalY: number | undefined = lattice.yIndex.get(
      roundCoordinate(goal.y),
    );
    if (
      startX === undefined ||
      startY === undefined ||
      goalX === undefined ||
      goalY === undefined
    ) {
      return null;
    }

    const less = (i: number, j: number): boolean => {
      if (heapF[i] < heapF[j] - 0.0001) {
        return true;
      }
      if (heapF[j] < heapF[i] - 0.0001) {
        return false;
      }
      if (heapG[i] > heapG[j] + 0.0001) {
        return true;
      }
      if (heapG[j] > heapG[i] + 0.0001) {
        return false;
      }
      return heapOrder[i] < heapOrder[j];
    };
    const swapEntries = (i: number, j: number): void => {
      const f: number = heapF[i];
      heapF[i] = heapF[j];
      heapF[j] = f;
      const g: number = heapG[i];
      heapG[i] = heapG[j];
      heapG[j] = g;
      const key: number = heapKey[i];
      heapKey[i] = heapKey[j];
      heapKey[j] = key;
      const orderValue: number = heapOrder[i];
      heapOrder[i] = heapOrder[j];
      heapOrder[j] = orderValue;
    };
    let heapSize: number = 0;
    const pushEntry = (
      f: number,
      g: number,
      key: number,
      entryOrder: number,
    ): void => {
      heapEnsure(heapSize + 1);
      heapF[heapSize] = f;
      heapG[heapSize] = g;
      heapKey[heapSize] = key;
      heapOrder[heapSize] = entryOrder;
      let index: number = heapSize;
      heapSize += 1;
      while (index > 0) {
        const parent: number = (index - 1) >> 1;
        if (!less(index, parent)) {
          break;
        }
        swapEntries(index, parent);
        index = parent;
      }
    };
    let poppedKey: number = -1;
    let poppedG: number = 0;
    const popEntry = (): boolean => {
      if (heapSize === 0) {
        return false;
      }
      poppedKey = heapKey[0];
      poppedG = heapG[0];
      heapSize -= 1;
      if (heapSize > 0) {
        heapF[0] = heapF[heapSize];
        heapG[0] = heapG[heapSize];
        heapKey[0] = heapKey[heapSize];
        heapOrder[0] = heapOrder[heapSize];
        let index: number = 0;
        for (;;) {
          const left: number = index * 2 + 1;
          const right: number = left + 1;
          let smallest: number = index;
          if (left < heapSize && less(left, smallest)) {
            smallest = left;
          }
          if (right < heapSize && less(right, smallest)) {
            smallest = right;
          }
          if (smallest === index) {
            break;
          }
          swapEntries(index, smallest);
          index = smallest;
        }
      }
      return true;
    };

    const columns: number = latticeColumns;
    const rows: number = latticeRows;
    const goalXCoordinate: number = xsArray[goalX];
    const goalYCoordinate: number = ysArray[goalY];
    const stateOf = (x: number, y: number, direction: number): number =>
      (y * columns + x) * 3 + direction;
    const heuristic = (x: number, y: number, direction: number): number =>
      Math.abs(xsArray[x] - goalXCoordinate) +
      Math.abs(ysArray[y] - goalYCoordinate) +
      (direction === 1 && y !== goalY
        ? TURN_PENALTY
        : direction === 2 && x !== goalX
          ? TURN_PENALTY
          : 0);

    const best: Float64Array = bestBuffer;
    best.fill(Infinity);
    const parent: Int32Array = parentBuffer;
    parent.fill(-1);
    let order: number = 0;
    let expansions: number = 0;
    const expansionLimit: number = Math.min(expansionCap, budget.remaining);
    const startKey: number = stateOf(startX, startY, 0);
    best[startKey] = 0;
    pushEntry(heuristic(startX, startY, 0), 0, startKey, order);
    order += 1;

    const moves: readonly (readonly [number, number])[] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];
    let endKey: number | null = null;
    while (endKey === null) {
      if (!popEntry()) {
        break;
      }
      const entryKey: number = poppedKey;
      const entryG: number = poppedG;
      const known: number = best[entryKey];
      if (entryG > known + 0.0001) {
        continue;
      }
      const cell: number = Math.floor(entryKey / 3);
      const x: number = cellColumn[cell];
      const y: number = cellRow[cell];
      const direction: number = entryKey % 3;
      if (x === goalX && y === goalY) {
        endKey = entryKey;
        break;
      }
      expansions += 1;
      if (expansions > expansionLimit) {
        break;
      }
      const nearRow: readonly number[] = nearH[y];
      const nearColumn: readonly number[] = nearV[x];
      for (const move of moves) {
        const dx: number = move[0];
        const dy: number = move[1];
        const nx: number = x + dx;
        const ny: number = y + dy;
        if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) {
          continue;
        }
        // The first step leaves the stub; it never reverses into the node.
        if (direction === 0 && dx * directionA.x + dy * directionA.y < 0) {
          continue;
        }
        const moveDirection: number = dx !== 0 ? 1 : 2;
        const step: number =
          dx !== 0 ? stepX[Math.min(x, nx)] : stepY[Math.min(y, ny)];
        let lane: number = 0;
        if (mode !== "ignore") {
          if (dx !== 0) {
            for (const other of nearRow) {
              const count: number = occupiedH[other * horizontalStride + Math.min(x, nx)];
              if (count === 0) {
                continue;
              }
              if (mode === "hard") {
                lane = Infinity;
                break;
              }
              lane +=
                (other === y ? COLLINEAR_COST : PARALLEL_COST) +
                historyH[other] * HISTORY_COST * count;
            }
          } else {
            const row: number = Math.min(y, ny);
            for (const other of nearColumn) {
              const count: number = occupiedV[row * columns + other];
              if (count === 0) {
                continue;
              }
              if (mode === "hard") {
                lane = Infinity;
                break;
              }
              lane +=
                (other === x ? COLLINEAR_COST : PARALLEL_COST) +
                historyV[other] * HISTORY_COST * count;
            }
          }
        }
        if (lane === Infinity) {
          continue;
        }
        if (
          dx !== 0
            ? moveBlockedH[y * horizontalStride + Math.min(x, nx)]
            : moveBlockedV[Math.min(y, ny) * columns + x]
        ) {
          continue;
        }
        const turn: number =
          direction !== 0 && direction !== moveDirection ? TURN_PENALTY : 0;
        const nextG: number = entryG + step + turn + lane;
        const nextKey: number = (ny * columns + nx) * 3 + moveDirection;
        const previousBest: number = best[nextKey];
        if (previousBest <= nextG + 0.0001) {
          continue;
        }
        best[nextKey] = nextG;
        parent[nextKey] = entryKey;
        const turnBound: number =
          moveDirection === 1 && ny !== goalY
            ? TURN_PENALTY
            : moveDirection === 2 && nx !== goalX
              ? TURN_PENALTY
              : 0;
        pushEntry(
          nextG +
            Math.abs(xsArray[nx] - goalXCoordinate) +
            Math.abs(ysArray[ny] - goalYCoordinate) +
            turnBound,
          nextG,
          nextKey,
          order,
        );
        order += 1;
      }
    }
    budget.remaining = Math.max(0, budget.remaining - Math.max(1, expansions));
    if (endKey === null) {
      return null;
    }
    const points: ArchitecturePoint[] = [];
    let key: number = endKey;
    for (;;) {
      const cell: number = Math.floor(key / 3);
      points.push({
        x: xsArray[cellColumn[cell]],
        y: ysArray[cellRow[cell]],
      });
      const previous: number = parent[key];
      if (previous < 0) {
        break;
      }
      key = previous;
    }
    points.reverse();
    return points;
  };

  const expansionBudget: { remaining: number } = {
    remaining: MAX_TOTAL_EXPANSIONS,
  };
  const routedByPrepared: (RoutedEdge | null)[] = preparedEdges.map(
    (): RoutedEdge | null => null,
  );
  /*
   * Route in port-sweep order: edges leaving nearby ports on the same side are
   * routed consecutively, so their runs settle as an ordered bundle instead of
   * interleaving. Ties keep document order, so the result is deterministic.
   */
  const routeOrder: number[] = preparedEdges.map(
    (_: PreparedEdge, index: number): number => index,
  );
  routeOrder.sort(
    (a: number, b: number): number =>
      preparedEdges[a].fromAnchor.y - preparedEdges[b].fromAnchor.y ||
      preparedEdges[a].fromAnchor.x - preparedEdges[b].fromAnchor.x ||
      preparedEdges[a].toAnchor.y - preparedEdges[b].toAnchor.y ||
      preparedEdges[a].toAnchor.x - preparedEdges[b].toAnchor.x ||
      a - b,
  );

  /*
   * Lane ownership is tracked per edge. An edge's occupancy is either fully
   * reserved or fully released, so release is idempotent: a repair path that
   * releases the same edge twice cannot decrement the counts twice.
   */
  const laneReserved: boolean[] = preparedEdges.map((): boolean => false);

  const reserveRoute = (points: readonly ArchitecturePoint[]): void => {
    for (let i: number = 0; i + 1 < points.length; i += 1) {
      const a: ArchitecturePoint = points[i];
      const b: ArchitecturePoint = points[i + 1];
      if (Math.abs(a.y - b.y) < 0.001) {
        markSegment("horizontal", a.y, a.x, b.x, 1);
      } else if (Math.abs(a.x - b.x) < 0.001) {
        markSegment("vertical", a.x, a.y, b.y, 1);
      }
    }
  };

  /** Drop every lane reservation owned by one edge, so it can be rerouted. */
  const releaseLanes = (edgeIndex: number): void => {
    if (!laneReserved[edgeIndex]) {
      return;
    }
    laneReserved[edgeIndex] = false;
    const routed: RoutedEdge | null = routedByPrepared[edgeIndex];
    if (routed === null) {
      return;
    }
    const points: readonly ArchitecturePoint[] = routed.points;
    for (let i: number = 0; i + 1 < points.length; i += 1) {
      const a: ArchitecturePoint = points[i];
      const b: ArchitecturePoint = points[i + 1];
      if (Math.abs(a.y - b.y) < 0.001) {
        markSegment("horizontal", a.y, a.x, b.x, -1);
      } else if (Math.abs(a.x - b.x) < 0.001) {
        markSegment("vertical", a.x, a.y, b.y, -1);
      }
    }
  };

  /**
   * The only way to change an edge's route: release the old reservation,
   * reserve the new one, and record both the flag and the points together.
   */
  const assignRoute = (
    edgeIndex: number,
    points: readonly ArchitecturePoint[],
  ): void => {
    releaseLanes(edgeIndex);
    reserveRoute(points);
    laneReserved[edgeIndex] = true;
    const prepared: PreparedEdge = preparedEdges[edgeIndex];
    routedByPrepared[edgeIndex] = {
      edge: prepared.meta.edge,
      fromKind: prepared.meta.from.kind,
      toKind: prepared.meta.to.kind,
      fromSide: prepared.meta.from.side,
      toSide: prepared.meta.to.side,
      points,
    };
  };

  /** Recompute occupancy from the recorded routes after a rollback. */
  const rebuildOccupancy = (): void => {
    occupiedH.fill(0);
    occupiedV.fill(0);
    laneReserved.fill(false);
    routedByPrepared.forEach(
      (routed: RoutedEdge | null, edgeIndex: number): void => {
        if (routed !== null) {
          reserveRoute(routed.points);
          laneReserved[edgeIndex] = true;
        }
      },
    );
  };

  const routePrepared = (
    prepared: PreparedEdge,
    mode: LaneMode,
    expansionCap: number = MAX_ASTAR_EXPANSIONS,
  ): ArchitecturePoint[] | null => {
    const coincident: boolean =
      Math.abs(prepared.p1.x - prepared.q1.x) < 0.5 &&
      Math.abs(prepared.p1.y - prepared.q1.y) < 0.5;
    if (coincident) {
      const sameAnchor: boolean =
        Math.abs(prepared.fromAnchor.x - prepared.toAnchor.x) < 0.5 &&
        Math.abs(prepared.fromAnchor.y - prepared.toAnchor.y) < 0.5;
      const channelOffset: number =
        ((prepared.meta.index % 5) - 2) * (metrics.edgeTrackGap / 2);
      return sameAnchor
        ? routeOrthogonal(
            prepared.p1,
            prepared.directionA,
            prepared.q1,
            prepared.directionB,
            channelOffset,
          )
        : [prepared.p1];
    }
    return routeLattice(
      prepared.p1,
      prepared.directionA,
      prepared.q1,
      expansionBudget,
      mode,
      expansionCap,
    );
  };

  interface ConflictRun {
    readonly edgeIndex: number;
    readonly axis: "horizontal" | "vertical";
    readonly fixed: number;
    readonly start: number;
    readonly end: number;
  }

  const runsOfPoints = (
    points: readonly ArchitecturePoint[],
    edgeIndex: number,
  ): ConflictRun[] => {
    const runs: ConflictRun[] = [];
    for (let i: number = 0; i + 1 < points.length; i += 1) {
      const a: ArchitecturePoint = points[i];
      const b: ArchitecturePoint = points[i + 1];
      if (Math.abs(a.y - b.y) < 0.001 && Math.abs(a.x - b.x) >= 0.5) {
        runs.push({
          edgeIndex,
          axis: "horizontal",
          fixed: a.y,
          start: Math.min(a.x, b.x),
          end: Math.max(a.x, b.x),
        });
      } else if (Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) >= 0.5) {
        runs.push({
          edgeIndex,
          axis: "vertical",
          fixed: a.x,
          start: Math.min(a.y, b.y),
          end: Math.max(a.y, b.y),
        });
      }
    }
    return runs;
  };

  interface RouteConflict {
    readonly edgeA: number;
    readonly edgeB: number;
    readonly axis: "horizontal" | "vertical";
    readonly lineA: number;
    readonly lineB: number;
  }

  /** Every pair of runs from different edges that is collinear or under one track. */
  const routeConflicts = (
    routes: readonly (RoutedEdge | null)[],
  ): RouteConflict[] => {
    const runs: ConflictRun[] = [];
    routes.forEach((routed: RoutedEdge | null, edgeIndex: number): void => {
      if (routed !== null) {
        runs.push(...runsOfPoints(routed.points, edgeIndex));
      }
    });
    const spacing: number = metrics.edgeTrackGap;
    const conflicts: RouteConflict[] = [];
    for (let i: number = 0; i < runs.length; i += 1) {
      for (let j: number = i + 1; j < runs.length; j += 1) {
        const first: ConflictRun = runs[i];
        const second: ConflictRun = runs[j];
        if (first.edgeIndex === second.edgeIndex || first.axis !== second.axis) {
          continue;
        }
        if (Math.abs(first.fixed - second.fixed) >= spacing - 0.5) {
          continue;
        }
        const overlap: number =
          Math.min(first.end, second.end) - Math.max(first.start, second.start);
        if (overlap <= 0.5) {
          continue;
        }
        conflicts.push({
          edgeA: first.edgeIndex,
          edgeB: second.edgeIndex,
          axis: first.axis,
          lineA: first.fixed,
          lineB: second.fixed,
        });
      }
    }
    return conflicts;
  };

  const bumpHistory = (conflict: RouteConflict): void => {
    /*
     * Bump every lattice line within one track of the conflicted line, not
     * just the exact line: a reroute that lands 8px away conflicts just the
     * same, so the cost has to cover the whole band.
     */
    if (lattice === null) {
      return;
    }
    const bump = (axis: "horizontal" | "vertical", line: number): void => {
      const history: Float64Array = axis === "horizontal" ? historyH : historyV;
      const index: number | undefined =
        axis === "horizontal"
          ? lattice.yIndex.get(roundCoordinate(line))
          : lattice.xIndex.get(roundCoordinate(line));
      if (index === undefined) {
        return;
      }
      const near: readonly number[] =
        axis === "horizontal" ? nearH[index] : nearV[index];
      for (const other of near) {
        history[other] += 1;
      }
    };
    bump(conflict.axis, conflict.lineA);
    bump(conflict.axis, conflict.lineB);
  };

  const routeOne = (
    preparedIndex: number,
    mode: LaneMode,
    expansionCap: number = MAX_ASTAR_EXPANSIONS,
  ): void => {
    const prepared: PreparedEdge = preparedEdges[preparedIndex];
    const meta = prepared.meta;
    let route: ArchitecturePoint[] | null = routePrepared(prepared, mode, expansionCap);
    if (route === null) {
      /*
       * No route even with soft lanes: take the least-bad route. Ignoring
       * lanes still respects cards and title bands, and the overlap repair
       * below separates what it can.
       */
      route =
        routeLattice(
          prepared.p1,
          prepared.directionA,
          prepared.q1,
          expansionBudget,
          "ignore",
        ) ??
        routeOrthogonal(
          prepared.p1,
          prepared.directionA,
          prepared.q1,
          prepared.directionB,
          ((meta.index % 5) - 2) * (metrics.edgeTrackGap / 2),
        );
    }
    const points: ArchitecturePoint[] = simplify([
      prepared.fromAnchor,
      ...route,
      prepared.toAnchor,
    ]);
    assignRoute(preparedIndex, points);
  };

  /*
   * Negotiated congestion: route everything, then repeatedly rip up the most
   * conflicted edge and reroute it while conflicted lines get more expensive.
   * The best assignment wins, so the result never gets worse.
   */
  const MAX_NEGOTIATION_STEPS: number = 60;
  const PLATEAU_STEPS: number = 15;
  let lastImprovement: number = 0;
  const lastRerouted: Map<number, number> = new Map<number, number>();
  let bestRoutes: (RoutedEdge | null)[] = [];
  let bestConflictCount: number = Infinity;
  for (let pass: number = 0; pass <= MAX_NEGOTIATION_STEPS; pass += 1) {
    let toRoute: number[] = [];
    if (pass === 0) {
      toRoute = [...routeOrder];
    } else {
      const conflicts: RouteConflict[] = routeConflicts(routedByPrepared);
      if (conflicts.length === 0) {
        break;
      }
      for (const conflict of conflicts) {
        bumpHistory(conflict);
      }
      const counts: Map<number, number> = new Map<number, number>();
      for (const conflict of conflicts) {
        counts.set(conflict.edgeA, (counts.get(conflict.edgeA) ?? 0) + 1);
        counts.set(conflict.edgeB, (counts.get(conflict.edgeB) ?? 0) + 1);
      }
      let pick: number | null = null;
      let pickCount: number = -1;
      for (const [edgeIndex, count] of counts) {
        const last: number = lastRerouted.get(edgeIndex) ?? -1;
        const pickLast: number = pick === null ? -1 : (lastRerouted.get(pick) ?? -1);
        if (count > pickCount || (count === pickCount && last < pickLast)) {
          pick = edgeIndex;
          pickCount = count;
        }
      }
      if (pick !== null) {
        lastRerouted.set(pick, pass);
        releaseLanes(pick);
        routedByPrepared[pick] = null;
        toRoute = [pick];
      }
    }
    for (const preparedIndex of toRoute) {
      routeOne(preparedIndex, pass === 0 ? "hard" : "soft", pass === 0 ? 1500 : MAX_ASTAR_EXPANSIONS);
    }
    const conflictCount: number = routeConflicts(routedByPrepared).length;
    if (conflictCount < bestConflictCount) {
      bestConflictCount = conflictCount;
      lastImprovement = pass;
      bestRoutes = routedByPrepared.map(
        (routed: RoutedEdge | null): RoutedEdge | null => routed,
      );
    }
    if (conflictCount === 0 || pass - lastImprovement > PLATEAU_STEPS) {
      break;
    }
  }
  for (let i: number = 0; i < routedByPrepared.length; i += 1) {
    routedByPrepared[i] = bestRoutes[i] ?? routedByPrepared[i];
  }
  // The rollback changed the routes: occupancy must follow them again.
  rebuildOccupancy();

  /*
   * Pairwise repair for the last residual conflicts: rip up BOTH edges of a
   * conflicting pair at once and reroute them in both orders, keeping the
   * assignment with fewer conflicts. A one-at-a-time reroute can deadlock when
   * each edge blocks the other, while two freed lanes may fit together.
   */
  for (let round: number = 0; round < 8; round += 1) {
    const conflicts: RouteConflict[] = routeConflicts(routedByPrepared);
    if (conflicts.length === 0) {
      break;
    }
    let improved: boolean = false;
    for (const conflict of conflicts) {
      if (audit !== undefined) {
        audit.pairRepairRounds += 1;
      }
      const pair: readonly [number, number] = [conflict.edgeA, conflict.edgeB];
      const saved: readonly (readonly ArchitecturePoint[])[] = pair.map(
        (edgeIndex: number): readonly ArchitecturePoint[] =>
          routedByPrepared[edgeIndex]?.points ?? [],
      );
      let bestCount: number = routeConflicts(routedByPrepared).length;
      let bestAssignment: readonly (readonly ArchitecturePoint[])[] | null =
        null;
      const orders: readonly (readonly [number, number])[] = [
        pair,
        [pair[1], pair[0]],
      ];
      for (const order of orders) {
        for (const edgeIndex of pair) {
          releaseLanes(edgeIndex);
        }
        const candidate: Map<number, readonly ArchitecturePoint[]> =
          new Map<number, readonly ArchitecturePoint[]>();
        let complete: boolean = true;
        for (const edgeIndex of order) {
          const prepared: PreparedEdge = preparedEdges[edgeIndex];
          const route: ArchitecturePoint[] | null = routePrepared(
            prepared,
            "hard",
          );
          if (route === null) {
            complete = false;
            if (audit !== undefined) {
              audit.failedPairOrders += 1;
            }
            break;
          }
          const points: ArchitecturePoint[] = simplify([
            prepared.fromAnchor,
            ...route,
            prepared.toAnchor,
          ]);
          assignRoute(edgeIndex, points);
          candidate.set(edgeIndex, points);
        }
        if (complete) {
          const count: number = routeConflicts(routedByPrepared).length;
          if (count < bestCount) {
            bestCount = count;
            bestAssignment = pair.map(
              (edgeIndex: number): readonly ArchitecturePoint[] =>
                candidate.get(edgeIndex) ?? [],
            );
          }
        }
      }
      for (const edgeIndex of pair) {
        releaseLanes(edgeIndex);
      }
      pair.forEach((edgeIndex: number, position: number): void => {
        assignRoute(
          edgeIndex,
          bestAssignment?.[position] ?? saved[position],
        );
      });
      if (bestAssignment !== null) {
        improved = true;
      }
    }
    if (!improved) {
      break;
    }
  }
  const routedEdges: RoutedEdge[] = routedByPrepared.filter(
    (routed: RoutedEdge | null): routed is RoutedEdge => routed !== null,
  );
  const residualConflicts: number = routeConflicts(routedEdges).length;
  if (audit !== undefined) {
    auditAttempt(
      routedByPrepared,
      occupiedH,
      occupiedV,
      applySegment,
      audit,
    );
    audit.residualConflicts = residualConflicts;
  }

  // ---- Overlap separation ------------------------------------------------

  /*
   * The lane reservation normally keeps edges apart, but a saturated corridor
   * can still leave a collinear overlap or a parallel run under one track.
   * Each residual is repaired by jogging one edge's run sideways when the
   * shifted run is free of cards, title bands, and other edges. Either edge of
   * the pair may move.
   */
  interface EdgeRun {
    readonly edgeIndex: number;
    readonly segmentIndex: number;
    readonly axis: "horizontal" | "vertical";
    readonly fixed: number;
    readonly start: number;
    readonly end: number;
  }

  interface OverlapSide {
    readonly edge: number;
    readonly segmentIndex: number;
    readonly fixed: number;
  }

  interface RunOverlap {
    readonly axis: "horizontal" | "vertical";
    readonly start: number;
    readonly end: number;
    readonly sides: readonly [OverlapSide, OverlapSide];
  }

  const runsOf = (points: readonly ArchitecturePoint[], edgeIndex: number): EdgeRun[] => {
    const runs: EdgeRun[] = [];
    for (let i: number = 0; i + 1 < points.length; i += 1) {
      const a: ArchitecturePoint = points[i];
      const b: ArchitecturePoint = points[i + 1];
      if (Math.abs(a.y - b.y) < 0.001 && Math.abs(a.x - b.x) >= 0.5) {
        runs.push({ edgeIndex, segmentIndex: i, axis: "horizontal", fixed: a.y, start: Math.min(a.x, b.x), end: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) >= 0.5) {
        runs.push({ edgeIndex, segmentIndex: i, axis: "vertical", fixed: a.x, start: Math.min(a.y, b.y), end: Math.max(a.y, b.y) });
      }
    }
    return runs;
  };

  const allRuns = (working: readonly (readonly ArchitecturePoint[])[]): EdgeRun[] => {
    const runs: EdgeRun[] = [];
    working.forEach((points: readonly ArchitecturePoint[], edgeIndex: number): void => {
      runs.push(...runsOf(points, edgeIndex));
    });
    return runs;
  };

  const findOverlaps = (working: readonly (readonly ArchitecturePoint[])[]): RunOverlap[] => {
    const runs: readonly EdgeRun[] = allRuns(working);
    const overlaps: RunOverlap[] = [];
    for (let i: number = 0; i < runs.length; i += 1) {
      for (let j: number = i + 1; j < runs.length; j += 1) {
        const first: EdgeRun = runs[i];
        const second: EdgeRun = runs[j];
        if (first.edgeIndex === second.edgeIndex || first.axis !== second.axis) {
          continue;
        }
        if (Math.abs(first.fixed - second.fixed) >= metrics.edgeTrackGap - 0.5) {
          continue;
        }
        const start: number = Math.max(first.start, second.start);
        const end: number = Math.min(first.end, second.end);
        if (end - start <= 0.5) {
          continue;
        }
        overlaps.push({
          axis: first.axis,
          start,
          end,
          sides: [
            {
              edge: first.edgeIndex,
              segmentIndex: first.segmentIndex,
              fixed: first.fixed,
            },
            {
              edge: second.edgeIndex,
              segmentIndex: second.segmentIndex,
              fixed: second.fixed,
            },
          ],
        });
      }
    }
    return overlaps.sort(
      (a: RunOverlap, b: RunOverlap): number =>
        Math.min(a.sides[0].edge, a.sides[1].edge) -
          Math.min(b.sides[0].edge, b.sides[1].edge) ||
        a.sides[0].segmentIndex - b.sides[0].segmentIndex ||
        a.start - b.start,
    );
  };

  const runBlocks = (
    axis: "horizontal" | "vertical",
    fixed: number,
    start: number,
    end: number,
    rect: Box,
  ): boolean => {
    const low: number = Math.min(start, end);
    const high: number = Math.max(start, end);
    if (axis === "horizontal") {
      return (
        fixed > rect.y + 0.01 &&
        fixed < rect.y + rect.height - 0.01 &&
        high > rect.x + 0.01 &&
        low < rect.x + rect.width - 0.01
      );
    }
    return (
      fixed > rect.x + 0.01 &&
      fixed < rect.x + rect.width - 0.01 &&
      high > rect.y + 0.01 &&
      low < rect.y + rect.height - 0.01
    );
  };

  const obstacles: readonly Box[] = [
    ...placedServices.map(
      (service: PlacedService): Box => inflate(service.box, metrics.edgeClearance),
    ),
    ...placedJunctions.map(
      (junction: PlacedJunction): Box => inflate(junction.box, metrics.edgeClearance),
    ),
    ...titleBands.map((band: Box): Box => inflate(band, TITLE_CLEARANCE)),
  ];

  const runFree = (
    runs: readonly EdgeRun[],
    axis: "horizontal" | "vertical",
    fixed: number,
    start: number,
    end: number,
    ownEdge: number,
  ): boolean => {
    for (const obstacle of obstacles) {
      if (runBlocks(axis, fixed, start, end, obstacle)) {
        return false;
      }
    }
    for (const run of runs) {
      if (run.edgeIndex === ownEdge || run.axis !== axis) {
        continue;
      }
      if (Math.abs(run.fixed - fixed) >= metrics.edgeTrackGap - 0.5) {
        continue;
      }
      if (Math.min(end, run.end) - Math.max(start, run.start) > 0.5) {
        return false;
      }
    }
    return true;
  };

  const shiftOverlap = (
    working: readonly (readonly ArchitecturePoint[])[],
    overlap: RunOverlap,
    side: OverlapSide,
  ): ArchitecturePoint[] | null => {
    const points: readonly ArchitecturePoint[] = working[side.edge];
    const index: number = side.segmentIndex;
    const a: ArchitecturePoint = points[index];
    const b: ArchitecturePoint = points[index + 1];
    if (a === undefined || b === undefined) {
      return null;
    }
    const horizontal: boolean = overlap.axis === "horizontal";
    const low: number = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
    const high: number = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
    const ascending: boolean = horizontal ? a.x <= b.x : a.y <= b.y;
    const runs: readonly EdgeRun[] = allRuns(working);
    const lane: number = metrics.edgeTrackGap;
    const other: OverlapSide | undefined = overlap.sides.find(
      (entry: OverlapSide): boolean =>
        entry.edge !== side.edge || entry.fixed !== side.fixed,
    );
    const offsets: number[] = [lane, -lane, lane * 2, -lane * 2, lane * 3, -lane * 3];
    if (other !== undefined) {
      // Land exactly one track from the conflicting run, from either side.
      offsets.push(other.fixed + lane - side.fixed, other.fixed - lane - side.fixed);
    }

    for (const offset of offsets) {
      const fixed: number = side.fixed + offset;
      if (!runFree(runs, overlap.axis, fixed, overlap.start, overlap.end, side.edge)) {
        continue;
      }
      // The two jog connectors must be free as well.
      const jogAxis: "horizontal" | "vertical" =
        overlap.axis === "horizontal" ? "vertical" : "horizontal";
      if (
        !runFree(runs, jogAxis, overlap.start, side.fixed, fixed, side.edge) ||
        !runFree(runs, jogAxis, overlap.end, side.fixed, fixed, side.edge)
      ) {
        continue;
      }
      const axisPoint = (coordinate: number, line: number): ArchitecturePoint =>
        horizontal ? { x: coordinate, y: line } : { x: line, y: coordinate };
      const lowPoint: ArchitecturePoint = ascending ? a : b;
      const highPoint: ArchitecturePoint = ascending ? b : a;
      const ascendingRun: ArchitecturePoint[] = [lowPoint];
      if (overlap.start > low + 0.01) {
        ascendingRun.push(axisPoint(overlap.start, side.fixed));
      }
      ascendingRun.push(
        axisPoint(overlap.start, fixed),
        axisPoint(overlap.end, fixed),
        axisPoint(overlap.end, side.fixed),
      );
      if (overlap.end < high - 0.01) {
        ascendingRun.push(highPoint);
      }
      const replacement: ArchitecturePoint[] = ascending
        ? ascendingRun
        : [...ascendingRun].reverse();
      const next: ArchitecturePoint[] = [
        ...points.slice(0, index),
        ...replacement,
        ...points.slice(index + 2),
      ];
      return simplify(next);
    }
    return null;
  };

  const workingPoints: ArchitecturePoint[][] = routedEdges.map(
    (routed: RoutedEdge): ArchitecturePoint[] => [...routed.points],
  );
  for (let repair: number = 0; repair < 80; repair += 1) {
    const overlaps: readonly RunOverlap[] = findOverlaps(workingPoints);
    if (overlaps.length === 0) {
      break;
    }
    let shifted: boolean = false;
    for (const overlap of overlaps) {
      // Prefer moving the later edge, but either side is allowed.
      const order: readonly OverlapSide[] =
        overlap.sides[0].edge >= overlap.sides[1].edge
          ? [overlap.sides[0], overlap.sides[1]]
          : [overlap.sides[1], overlap.sides[0]];
      for (const side of order) {
        const next: ArchitecturePoint[] | null = shiftOverlap(
          workingPoints,
          overlap,
          side,
        );
        if (next !== null) {
          workingPoints[side.edge] = next;
          shifted = true;
          break;
        }
      }
      if (shifted) {
        break;
      }
    }
    if (!shifted) {
      break;
    }
  }
  for (let i: number = 0; i < routedEdges.length; i += 1) {
    const original: RoutedEdge = routedEdges[i];
    routedEdges[i] = { ...original, points: workingPoints[i] };
  }

  // ---- Normalization -----------------------------------------------------

  let minX: number = Infinity;
  let minY: number = Infinity;
  let maxX: number = -Infinity;
  let maxY: number = -Infinity;

  const includeBox = (box: Box): void => {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  };
  for (const group of placedGroups) {
    includeBox(group.box);
  }
  for (const service of placedServices) {
    includeBox(service.box);
  }
  for (const junction of placedJunctions) {
    includeBox(junction.box);
  }
  for (const routed of routedEdges) {
    for (const point of routed.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }

  const hasContent: boolean =
    Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY);
  const contentWidth: number = hasContent ? Math.max(0, maxX - minX) : 0;
  const contentHeight: number = hasContent ? Math.max(0, maxY - minY) : 0;
  const shiftX: number = hasContent ? metrics.margin - minX : 0;
  const shiftY: number = hasContent ? metrics.margin - minY : 0;
  const width: number = Math.max(
    metrics.minCanvasWidth,
    contentWidth + 2 * metrics.margin,
  );
  const height: number = Math.max(
    metrics.minCanvasHeight,
    contentHeight + 2 * metrics.margin,
  );

  const translateBox = (box: Box): Box => ({
    x: finite(box.x + shiftX),
    y: finite(box.y + shiftY),
    width: finite(box.width),
    height: finite(box.height),
  });
  const translatePoint = (point: ArchitecturePoint): ArchitecturePoint => ({
    x: finite(point.x + shiftX),
    y: finite(point.y + shiftY),
  });

  const roundedPath = (
    points: readonly ArchitecturePoint[],
    hops: readonly ArchitectureHop[],
  ): string => {
    if (points.length === 0) {
      return "";
    }
    if (points.length === 1) {
      return `M ${points[0].x.toFixed(3)} ${points[0].y.toFixed(3)}`;
    }
    const parts: string[] = [
      `M ${points[0].x.toFixed(3)} ${points[0].y.toFixed(3)}`,
    ];
    let lastX: number = points[0].x;
    let lastY: number = points[0].y;
    const pushLine = (x: number, y: number): void => {
      if (Math.abs(x - lastX) < 0.001 && Math.abs(y - lastY) < 0.001) {
        return;
      }
      parts.push(`L ${x.toFixed(3)} ${y.toFixed(3)}`);
      lastX = x;
      lastY = y;
    };

    for (let i: number = 0; i + 1 < points.length; i += 1) {
      const a: ArchitecturePoint = points[i];
      const b: ArchitecturePoint = points[i + 1];
      const inX: number = b.x - a.x;
      const inY: number = b.y - a.y;
      const length: number = Math.hypot(inX, inY);
      if (length < 0.001) {
        continue;
      }
      const dirX: number = inX / length;
      const dirY: number = inY / length;
      const horizontal: boolean = Math.abs(dirX) > 0.5;
      const travel: number = horizontal ? Math.sign(dirX) : Math.sign(dirY);

      // Corner trim at b, shared with the next segment's start.
      let endX: number = b.x;
      let endY: number = b.y;
      let cornerRadius: number = 0;
      let nextDirX: number = 0;
      let nextDirY: number = 0;
      if (i + 2 < points.length) {
        const after: ArchitecturePoint = points[i + 2];
        const outX: number = after.x - b.x;
        const outY: number = after.y - b.y;
        const outLength: number = Math.hypot(outX, outY);
        if (outLength >= 0.001) {
          const candidate: number = Math.min(
            metrics.edgeCornerRadius,
            length / 2,
            outLength / 2,
          );
          const dot: number =
            dirX * (outX / outLength) + dirY * (outY / outLength);
          if (candidate >= 0.5 && dot >= 0) {
            cornerRadius = candidate;
            nextDirX = outX / outLength;
            nextDirY = outY / outLength;
            endX = b.x - dirX * cornerRadius;
            endY = b.y - dirY * cornerRadius;
          }
        }
      }

      const segmentHops: ArchitectureHop[] = hops
        .filter((hop: ArchitectureHop): boolean => hop.segment === i)
        .sort((hopA: ArchitectureHop, hopB: ArchitectureHop): number => {
          const positionA: number = horizontal ? hopA.x : hopA.y;
          const positionB: number = horizontal ? hopB.x : hopB.y;
          return (positionA - positionB) * travel;
        });

      for (const hop of segmentHops) {
        const position: number = horizontal ? hop.x : hop.y;
        const arcFrom: number = position - hop.radius * travel;
        const arcTo: number = position + hop.radius * travel;
        const cursor: number = horizontal ? lastX : lastY;
        const limit: number = horizontal ? endX : endY;
        const ahead = (value: number): boolean =>
          (value - cursor) * travel >= -0.001 &&
          (limit - value) * travel >= -0.001;
        if (!ahead(arcFrom) || !ahead(arcTo)) {
          continue;
        }
        /*
         * Both travel directions bulge to the same visual side (up for a
         * horizontal hop, right for a vertical one), so the crossing always
         * reads as "over": clockwise when travelling with the axis.
         */
        const sweep: number = travel > 0 ? 1 : 0;
        const radius: string = hop.radius.toFixed(3);
        if (horizontal) {
          pushLine(arcFrom, a.y);
          parts.push(`A ${radius} ${radius} 0 0 ${sweep} ${arcTo.toFixed(3)} ${a.y.toFixed(3)}`);
          lastX = arcTo;
          lastY = a.y;
        } else {
          pushLine(a.x, arcFrom);
          parts.push(`A ${radius} ${radius} 0 0 ${sweep} ${a.x.toFixed(3)} ${arcTo.toFixed(3)}`);
          lastX = a.x;
          lastY = arcTo;
        }
      }

      pushLine(endX, endY);
      if (cornerRadius > 0) {
        const exitX: number = b.x + nextDirX * cornerRadius;
        const exitY: number = b.y + nextDirY * cornerRadius;
        parts.push(
          `Q ${b.x.toFixed(3)} ${b.y.toFixed(3)} ${exitX.toFixed(3)} ${exitY.toFixed(3)}`,
        );
        lastX = exitX;
        lastY = exitY;
      }
    }
    return parts.join(" ");
  };

  const groups: ArchitecturePositionedGroup[] = placedGroups.map(
    (group: PlacedGroup): ArchitecturePositionedGroup => {
      const box: Box = translateBox(group.box);
      return {
        id: group.id,
        title: group.title,
        icon: group.icon,
        parentId: group.parentId,
        depth: group.depth,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      };
    },
  );

  const services: ArchitecturePositionedService[] = placedServices.map(
    (service: PlacedService): ArchitecturePositionedService => {
      const box: Box = translateBox(service.box);
      return {
        id: service.service.id,
        title: service.service.title,
        icon: service.icon,
        groupId: service.service.groupId,
        lines: service.lines,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      };
    },
  );

  const junctions: ArchitecturePositionedJunction[] = placedJunctions.map(
    (junction: PlacedJunction): ArchitecturePositionedJunction => {
      const box: Box = translateBox(junction.box);
      return {
        id: junction.junction.id,
        groupId: junction.junction.groupId,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      };
    },
  );

  const translatedPoints: readonly (readonly ArchitecturePoint[])[] =
    routedEdges.map(
      (routed: RoutedEdge): readonly ArchitecturePoint[] =>
        routed.points.map(translatePoint),
    );
  const hopsByEdge: readonly (readonly ArchitectureHop[])[] =
    computeArchitectureHops(translatedPoints, metrics);

  /** A hop must never sit inside a group title band, even if a route slips in. */
  const hopInTitleBand = (hop: ArchitectureHop): boolean =>
    placedGroups.some((group: PlacedGroup): boolean => {
      const box: Box = translateBox(group.box);
      return (
        hop.x > box.x &&
        hop.x < box.x + box.width &&
        hop.y > box.y &&
        hop.y < box.y + metrics.groupTitleHeight
      );
    });

  const edges: ArchitecturePositionedEdge[] = routedEdges.map(
    (routed: RoutedEdge, index: number): ArchitecturePositionedEdge => {
      const points: readonly ArchitecturePoint[] =
        translatedPoints[index] ?? [];
      const hops: readonly ArchitectureHop[] = (
        hopsByEdge[index] ?? []
      ).filter((hop: ArchitectureHop): boolean => !hopInTitleBand(hop));
      return {
        id: routed.edge.id,
        from: routed.edge.from.id,
        to: routed.edge.to.id,
        fromKind: routed.fromKind,
        toKind: routed.toKind,
        fromSide: routed.fromSide,
        toSide: routed.toSide,
        startArrow: routed.edge.startArrow,
        endArrow: routed.edge.endArrow,
        label: routed.edge.label,
        points,
        path: roundedPath(points, hops),
        hops: hops.length > 0 ? hops : undefined,
      };
    },
  );

  const bounds: ArchitectureBounds = hasContent
    ? {
        minX: finite(minX + shiftX),
        minY: finite(minY + shiftY),
        maxX: finite(maxX + shiftX),
        maxY: finite(maxY + shiftY),
        width: finite(contentWidth),
        height: finite(contentHeight),
      }
    : {
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
        width: 0,
        height: 0,
      };

  return {
    layout: {
      width: finite(width),
      height: finite(height),
      bounds,
      groups,
      services,
      junctions,
      edges,
    },
    residualConflicts,
  };
}

/** Fill the routing audit: residual conflicts and lane-bookkeeping health. */
function auditAttempt(
  routedByPrepared: readonly (RoutedEdge | null)[],
  occupiedH: Int32Array,
  occupiedV: Int32Array,
  apply: (
    horizontal: Int32Array,
    vertical: Int32Array,
    axis: "horizontal" | "vertical",
    fixed: number,
    start: number,
    end: number,
    delta: number,
  ) => void,
  audit: MutableRoutingAudit,
): void {
  const expectedH: Int32Array = new Int32Array(occupiedH.length);
  const expectedV: Int32Array = new Int32Array(occupiedV.length);
  for (const routed of routedByPrepared) {
    if (routed === null) {
      continue;
    }
    const points: readonly ArchitecturePoint[] = routed.points;
    for (let i: number = 0; i + 1 < points.length; i += 1) {
      const a: ArchitecturePoint = points[i];
      const b: ArchitecturePoint = points[i + 1];
      if (Math.abs(a.y - b.y) < 0.001) {
        apply(expectedH, expectedV, "horizontal", a.y, a.x, b.x, 1);
      } else if (Math.abs(a.x - b.x) < 0.001) {
        apply(expectedH, expectedV, "vertical", a.x, a.y, b.y, 1);
      }
    }
  }
  for (let i: number = 0; i < occupiedH.length; i += 1) {
    if (occupiedH[i] < 0) {
      audit.negativeOccupancy += 1;
    }
    if (occupiedH[i] !== expectedH[i]) {
      audit.occupancyMismatch += 1;
    }
  }
  for (let i: number = 0; i < occupiedV.length; i += 1) {
    if (occupiedV[i] < 0) {
      audit.negativeOccupancy += 1;
    }
    if (occupiedV[i] !== expectedV[i]) {
      audit.occupancyMismatch += 1;
    }
  }
}

/**
 * One residual lane conflict between two edges, in final coordinates.
 * `start`/`end` are the shared extent along the run's axis.
 */
interface LayoutConflict {
  readonly axis: "horizontal" | "vertical";
  readonly fixed: number;
  readonly start: number;
  readonly end: number;
}

/**
 * Collinear overlaps and parallel runs closer than one track between
 * different edges. Perpendicular crossings are not conflicts.
 */
function positionedConflicts(
  layout: ArchitectureLayout,
  spacing: number,
): LayoutConflict[] {
  interface Run {
    readonly edge: number;
    readonly axis: "horizontal" | "vertical";
    readonly fixed: number;
    readonly start: number;
    readonly end: number;
  }
  const runs: Run[] = [];
  layout.edges.forEach((edge: ArchitecturePositionedEdge, edgeIndex: number): void => {
    for (let i: number = 0; i + 1 < edge.points.length; i += 1) {
      const a: ArchitecturePoint = edge.points[i];
      const b: ArchitecturePoint = edge.points[i + 1];
      if (Math.abs(a.y - b.y) < 0.001 && Math.abs(a.x - b.x) >= 0.5) {
        runs.push({
          edge: edgeIndex,
          axis: "horizontal",
          fixed: a.y,
          start: Math.min(a.x, b.x),
          end: Math.max(a.x, b.x),
        });
      } else if (Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) >= 0.5) {
        runs.push({
          edge: edgeIndex,
          axis: "vertical",
          fixed: a.x,
          start: Math.min(a.y, b.y),
          end: Math.max(a.y, b.y),
        });
      }
    }
  });
  const conflicts: LayoutConflict[] = [];
  for (let i: number = 0; i < runs.length; i += 1) {
    for (let j: number = i + 1; j < runs.length; j += 1) {
      const first: Run = runs[i];
      const second: Run = runs[j];
      if (first.edge === second.edge || first.axis !== second.axis) {
        continue;
      }
      if (Math.abs(first.fixed - second.fixed) >= spacing - 0.5) {
        continue;
      }
      const start: number = Math.max(first.start, second.start);
      const end: number = Math.min(first.end, second.end);
      if (end - start <= 0.5) {
        continue;
      }
      conflicts.push({
        axis: first.axis,
        fixed: first.fixed,
        start,
        end,
      });
    }
  }
  return conflicts;
}

/** Innermost group containing the middle of each conflicting run. */
function conflictedAxes(
  layout: ArchitectureLayout,
  spacing: number,
): {
  readonly columns: readonly string[];
  readonly rows: readonly string[];
  readonly title: readonly string[];
} {
  const contentTop = (group: ArchitecturePositionedGroup): number => {
    let top: number = group.y + group.height;
    for (const child of layout.groups) {
      if (child.parentId === group.id) {
        top = Math.min(top, child.y);
      }
    }
    for (const service of layout.services) {
      if (service.groupId === group.id) {
        top = Math.min(top, service.y);
      }
    }
    for (const junction of layout.junctions) {
      if (junction.groupId === group.id) {
        top = Math.min(top, junction.y);
      }
    }
    return top;
  };
  const columns: Set<string> = new Set<string>();
  const rows: Set<string> = new Set<string>();
  const title: Set<string> = new Set<string>();
  for (const conflict of positionedConflicts(layout, spacing)) {
    const middle: number = (conflict.start + conflict.end) / 2;
    const x: number = conflict.axis === "horizontal" ? middle : conflict.fixed;
    const y: number = conflict.axis === "horizontal" ? conflict.fixed : middle;
    let best: ArchitecturePositionedGroup | null = null;
    for (const group of layout.groups) {
      if (
        x > group.x + 0.01 &&
        x < group.x + group.width - 0.01 &&
        y > group.y + 0.01 &&
        y < group.y + group.height - 0.01
      ) {
        if (best === null || group.depth > best.depth) {
          best = group;
        }
      }
    }
    if (best === null) {
      continue;
    }
    /*
     * Parallel horizontal runs are separated vertically, so they need more
     * row gap; vertical runs need more column gap. A horizontal run above the
     * group's first content row sits in the title corridor, which only a
     * larger title gap can widen.
     */
    if (conflict.axis === "horizontal") {
      if (conflict.fixed < contentTop(best) - 0.01) {
        title.add(best.id);
      } else {
        rows.add(best.id);
      }
    } else {
      columns.add(best.id);
    }
  }
  return {
    columns: [...columns].sort(),
    rows: [...rows].sort(),
    title: [...title].sort(),
  };
}

function buildArchitectureLayout(
  document: ArchitectureDocument,
  metrics: ArchitectureMetrics,
  audit?: MutableRoutingAudit,
): ArchitectureLayout {
  const columns: Map<string, number> = new Map<string, number>();
  const rows: Map<string, number> = new Map<string, number>();
  const title: Map<string, number> = new Map<string, number>();
  let attempt: AttemptResult = attemptArchitectureLayout(
    document,
    metrics,
    { columns, rows, title },
    audit,
  );
  const MAX_CAPACITY_ROUNDS: number = 5;
  /*
   * Only severe conflicts (closer than half a track) drive corridor growth:
   * boosting every group with any near-parallel run overshoots and creates new
   * conflicts elsewhere. Growth itself is half a track per round so a corridor
   * can land on the offset that actually fits.
   */
  const CAPACITY_CONFLICT_SPACING: number = metrics.edgeTrackGap / 2;
  const CAPACITY_STEP: number = metrics.edgeTrackGap / 2;
  let previousResidual: number = attempt.residualConflicts;
  let stalled: number = 0;
  for (
    let round: number = 0;
    round < MAX_CAPACITY_ROUNDS && attempt.residualConflicts > 0;
    round += 1
  ) {
    const axes = conflictedAxes(attempt.layout, CAPACITY_CONFLICT_SPACING);
    if (
      axes.columns.length === 0 &&
      axes.rows.length === 0 &&
      axes.title.length === 0
    ) {
      break;
    }
    for (const id of axes.columns) {
      columns.set(id, (columns.get(id) ?? 0) + CAPACITY_STEP);
    }
    for (const id of axes.rows) {
      rows.set(id, (rows.get(id) ?? 0) + CAPACITY_STEP);
    }
    for (const id of axes.title) {
      title.set(id, (title.get(id) ?? 0) + CAPACITY_STEP);
    }
    attempt = attemptArchitectureLayout(
      document,
      metrics,
      { columns, rows, title },
      audit,
    );
    // Stop once extra corridors no longer pay off; the work stays bounded.
    if (attempt.residualConflicts >= previousResidual) {
      stalled += 1;
      if (stalled >= 2) {
        break;
      }
    } else {
      stalled = 0;
    }
    previousResidual = attempt.residualConflicts;
  }
  return attempt.layout;
}

/**
 * Deterministic architecture layout. The supplied metrics are used as-is for
 * padding, group gap and margin: separation comes from reserving distinct edge
 * lanes. When the fixed corridor of a group cannot carry the lanes the router
 * needs, that corridor grows by one track on the needed axis and the layout is
 * retried; the growth is local and bounded, never a global scale.
 */
export function layoutArchitecture(
  document: ArchitectureDocument,
  metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS,
): ArchitectureLayout {
  return buildArchitectureLayout(document, metrics);
}

/**
 * Run the layout and report routing health: residual lane conflicts, whether
 * the pairwise repair ran (and how many candidate orders failed), and whether
 * lane occupancy stayed consistent with the routed edges. A regression test
 * uses this to prove the repair paths never corrupt lane bookkeeping.
 */
export function auditArchitectureRouting(
  document: ArchitectureDocument,
  metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS,
): ArchitectureRoutingAudit {
  const audit: MutableRoutingAudit = {
    residualConflicts: 0,
    pairRepairRounds: 0,
    failedPairOrders: 0,
    negativeOccupancy: 0,
    occupancyMismatch: 0,
  };
  const layout: ArchitectureLayout = buildArchitectureLayout(
    document,
    metrics,
    audit,
  );
  return {
    ...audit,
    residualConflicts: positionedConflicts(layout, metrics.edgeTrackGap).length,
  };
}

/**
 * True when a layout has nothing to draw. The reader shows its designed empty
 * state (Tone Empty) instead of an empty canvas for such a diagram.
 */
export function isArchitectureEmpty(layout: ArchitectureLayout): boolean {
  return (
    layout.groups.length === 0 &&
    layout.services.length === 0 &&
    layout.junctions.length === 0 &&
    layout.edges.length === 0
  );
}

