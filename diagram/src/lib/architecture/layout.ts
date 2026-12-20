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

/**
 * A deterministic greedy grid/stack layout for one architecture document.
 * `metrics` defaults to the designed architecture metrics.
 */
export function layoutArchitecture(
  document: ArchitectureDocument,
  metrics: ArchitectureMetrics = DEFAULT_ARCHITECTURE_METRICS,
): ArchitectureLayout {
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
        if (locked.has(current[target]) || hint.includes(current[target])) {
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

    const rows: number = Math.ceil(count / columns);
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
    let cursorX: number = 0;
    for (const width of columnWidths) {
      columnOffsets.push(cursorX);
      cursorX += width + metrics.gridGap;
    }
    const rowOffsets: number[] = [];
    let cursorY: number = 0;
    for (const height of rowHeights) {
      rowOffsets.push(cursorY);
      cursorY += height + metrics.gridGap;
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
        metrics.groupTitleHeight + grid.height + 2 * metrics.groupPadding,
    };
    groupSizes.set(id, size);
    return size;
  };

  // ---- Root stack ---------------------------------------------------------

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
  const rootAxis: "row" | "column" =
    rootArrangement.rowHints.length > 0 ? "row" : "column";
  let rootCursor: number = 0;
  const orderedRoot: ChildEntry[] = [];
  for (const id of rootArrangement.order) {
    const entry: ChildEntry | undefined = rootById.get(id);
    if (entry === undefined) {
      continue;
    }
    if (rootAxis === "row") {
      entry.x = rootCursor;
      entry.y = 0;
      rootCursor += entry.size.width + metrics.groupGap;
    } else {
      entry.x = 0;
      entry.y = rootCursor;
      rootCursor += entry.size.height + metrics.groupGap;
    }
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
            box.y + metrics.groupTitleHeight + metrics.groupPadding,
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

  const routedEdges: RoutedEdge[] = [];
  edgeMeta.forEach((meta): void => {
    const edge: ArchitectureEdge = meta.edge;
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
          const reach: number = Math.max(6, gap / 2);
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
    const channelOffset: number =
      ((meta.index % 5) - 2) * (metrics.edgeTrackGap / 2);
    const coincident: boolean =
      Math.abs(p1.x - q1.x) < 0.5 && Math.abs(p1.y - q1.y) < 0.5;
    const sameAnchor: boolean =
      Math.abs(fromAnchor.x - toAnchor.x) < 0.5 &&
      Math.abs(fromAnchor.y - toAnchor.y) < 0.5;
    const route: ArchitecturePoint[] =
      coincident && !sameAnchor
        ? [p1]
        : routeOrthogonal(p1, directionA, q1, directionB, channelOffset);
    const points: ArchitecturePoint[] = simplify([
      fromAnchor,
      ...route,
      toAnchor,
    ]);
    routedEdges.push({
      edge,
      fromKind: from.kind,
      toKind: to.kind,
      fromSide: from.side,
      toSide: to.side,
      points,
    });
  });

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

  const roundedPath = (points: readonly ArchitecturePoint[]): string => {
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
    for (let i: number = 1; i < points.length - 1; i += 1) {
      const prev: ArchitecturePoint = points[i - 1];
      const current: ArchitecturePoint = points[i];
      const next: ArchitecturePoint = points[i + 1];
      const inX: number = current.x - prev.x;
      const inY: number = current.y - prev.y;
      const outX: number = next.x - current.x;
      const outY: number = next.y - current.y;
      const inLength: number = Math.hypot(inX, inY);
      const outLength: number = Math.hypot(outX, outY);
      if (inLength < 0.001 || outLength < 0.001) {
        continue;
      }
      const radius: number = Math.min(
        metrics.edgeCornerRadius,
        inLength / 2,
        outLength / 2,
      );
      if (radius < 0.5 || inX * outX + inY * outY < 0) {
        pushLine(current.x, current.y);
        continue;
      }
      const entryX: number = current.x - (inX / inLength) * radius;
      const entryY: number = current.y - (inY / inLength) * radius;
      const exitX: number = current.x + (outX / outLength) * radius;
      const exitY: number = current.y + (outY / outLength) * radius;
      pushLine(entryX, entryY);
      parts.push(
        `Q ${current.x.toFixed(3)} ${current.y.toFixed(3)} ${exitX.toFixed(3)} ${exitY.toFixed(3)}`,
      );
      lastX = exitX;
      lastY = exitY;
    }
    const last: ArchitecturePoint = points[points.length - 1];
    pushLine(last.x, last.y);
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

  const edges: ArchitecturePositionedEdge[] = routedEdges.map(
    (routed: RoutedEdge): ArchitecturePositionedEdge => {
      const points: ArchitecturePoint[] = routed.points.map(translatePoint);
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
        path: roundedPath(points),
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
    width: finite(width),
    height: finite(height),
    bounds,
    groups,
    services,
    junctions,
    edges,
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

