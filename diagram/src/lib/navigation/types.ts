/**
 * The generic graph view model the Navigation panel reads
 * (`.superdesign/diagram.md` §19.3).
 *
 * The panel never imports a renderer's private types. Each reader adapts its
 * document to this shape, and every helper here works on that shape alone, so
 * Flowchart, State, and ER share one panel.
 */
import type { ErCardinality } from "../er/types";

/** Node kinds the shape badge can name. */
export type GraphNodeKind =
  | "process"
  | "decision"
  | "database"
  | "group"
  | "simple"
  | "choice"
  | "composite"
  | "start"
  | "end"
  | "fork-join"
  | "table"
  | "service"
  | "junction"
  | "participant"
  | "actor";

export type GraphLineStyle = "solid" | "dashed";

/** Whether an endpoint is a navigable node or an informational group. */
export type GraphEndpointKind = "node" | "group";

/** One adapter entity: a flowchart node, state/marker, or ER table. */
export interface GraphViewNode {
  readonly id: string;
  readonly kind: GraphNodeKind;
  readonly labelLines: readonly string[];
  readonly meta?: readonly string[];
  /** Enclosing group label when the node is a member of one. */
  readonly group?: string;
  /** ER attribute count, used for the table preview meta. */
  readonly fieldCount?: number;
}

/** One adapter edge: a flowchart edge, state transition, or ER relationship. */
export interface GraphViewEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly line: GraphLineStyle;
  readonly arrow: boolean;
  readonly cardinalityFrom?: ErCardinality;
  readonly cardinalityTo?: ErCardinality;
  /** Resolved `Table.field` display on the stored `from` endpoint. */
  readonly fieldFrom?: string;
  /** Resolved `Table.field` display on the stored `to` endpoint. */
  readonly fieldTo?: string;
  readonly fromKind?: GraphEndpointKind;
  readonly toKind?: GraphEndpointKind;
}

/** The one selection per reader: none, a node, or an edge. */
export type GraphSelection =
  | { readonly kind: "none" }
  | { readonly kind: "node"; readonly id: string }
  | { readonly kind: "edge"; readonly id: string };

export const NO_SELECTION: GraphSelection = { kind: "none" };

/** Which renderer family an adapted model came from. */
export type GraphKind =
  | "flow"
  | "state"
  | "er"
  | "architecture"
  | "sequence";

/** Copy the panel renders verbatim, supplied by each adapter. */
export interface NavigationCopy {
  readonly hint: string;
  readonly nodeSection: string;
  readonly edgeSection: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  /** "node", "state", "entity", or "participant" for the empty-connections sentence. */
  readonly entityNoun: "node" | "state" | "entity" | "participant";
  /** "edge", "transition", "relationship", "connection", or "message" for the same sentence. */
  readonly connectionNoun:
    | "edge"
    | "transition"
    | "relationship"
    | "connection"
    | "message";
  /** Overrides the composed empty-connections sentence when it reads badly. */
  readonly noConnectionsBody?: string;
}

/** One adapted document plus the copy its panel states use. */
export interface GraphViewModel {
  readonly kind: GraphKind;
  readonly nodes: readonly GraphViewNode[];
  readonly edges: readonly GraphViewEdge[];
  /** Group id to label; groups are informational, never selectable. */
  readonly groups: ReadonlyMap<string, string>;
  readonly copy: NavigationCopy;
}

/** A rectangle in canvas coordinates. */
export interface GraphBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How an edge travels relative to the selected node. */
export type ConnectionDirection = "outgoing" | "incoming" | "self";

/** One incident edge with its direction from the selected node. */
export interface IncidentEdge {
  readonly edge: GraphViewEdge;
  readonly direction: ConnectionDirection;
}

export function nodeById(
  model: GraphViewModel,
  id: string,
): GraphViewNode | undefined {
  return model.nodes.find(
    (node: GraphViewNode): boolean => node.id === id,
  );
}

export function edgeById(
  model: GraphViewModel,
  id: string,
): GraphViewEdge | undefined {
  return model.edges.find(
    (edge: GraphViewEdge): boolean => edge.id === id,
  );
}

export function groupLabel(
  model: GraphViewModel,
  id: string,
): string | undefined {
  return model.groups.get(id);
}

export function isNodeSelected(
  selection: GraphSelection,
  id: string,
): boolean {
  return selection.kind === "node" && selection.id === id;
}

export function isEdgeSelected(
  selection: GraphSelection,
  id: string,
): boolean {
  return selection.kind === "edge" && selection.id === id;
}

/** The direction of one edge relative to one endpoint. */
export function connectionDirection(
  edge: GraphViewEdge,
  nodeId: string,
): ConnectionDirection | null {
  if (edge.from === nodeId && edge.to === nodeId) {
    return "self";
  }
  if (edge.from === nodeId) {
    return "outgoing";
  }
  if (edge.to === nodeId) {
    return "incoming";
  }
  return null;
}

/** The other endpoint of an edge; a self-loop returns the same id. */
export function neighborId(edge: GraphViewEdge, nodeId: string): string {
  return edge.from === nodeId ? edge.to : edge.from;
}

/**
 * Every incident edge in the designed order: outgoing, then incoming, then
 * self-loops, keeping source order inside each group. Parallel edges stay
 * distinct and a self-loop appears once.
 */
export function incidentEdges(
  model: GraphViewModel,
  nodeId: string,
): readonly IncidentEdge[] {
  const outgoing: IncidentEdge[] = [];
  const incoming: IncidentEdge[] = [];
  const self: IncidentEdge[] = [];

  for (const edge of model.edges) {
    const direction: ConnectionDirection | null = connectionDirection(
      edge,
      nodeId,
    );
    if (direction === "outgoing") {
      outgoing.push({ edge, direction });
    } else if (direction === "incoming") {
      incoming.push({ edge, direction });
    } else if (direction === "self") {
      self.push({ edge, direction });
    }
  }

  return [...outgoing, ...incoming, ...self];
}

/** The visible badge name for a node kind. */
export function shapeLabel(kind: GraphNodeKind): string {
  switch (kind) {
    case "process":
      return "Process";
    case "decision":
      return "Decision";
    case "database":
      return "Database";
    case "group":
      return "Group";
    case "simple":
      return "Simple";
    case "choice":
      return "Choice";
    case "composite":
      return "Composite";
    case "start":
      return "Start";
    case "end":
      return "End";
    case "fork-join":
      return "Fork/join";
    case "table":
      return "Table";
    case "service":
      return "Service";
    case "junction":
      return "Junction";
    case "participant":
      return "Participant";
    case "actor":
      return "Actor";
  }
}

/** The ER cardinality wording used by previews and accessible names. */
export function cardinalityLabel(cardinality: ErCardinality): string {
  switch (cardinality) {
    case "exactly-one":
      return "Exactly one";
    case "zero-or-one":
      return "Zero or one";
    case "one-or-more":
      return "One or more";
    case "zero-or-more":
      return "Zero or more";
  }
}

/** `Exactly one to one or more`, or null when a side is unknown. */
export function cardinalitySummary(edge: GraphViewEdge): string | null {
  const from: ErCardinality | undefined = edge.cardinalityFrom;
  const to: ErCardinality | undefined = edge.cardinalityTo;
  if (from === undefined || to === undefined) {
    return null;
  }
  const toLabel: string = cardinalityLabel(to);
  return `${cardinalityLabel(from)} to ${toLabel.charAt(0).toLowerCase()}${toLabel.slice(1)}`;
}

/** `Outgoing`, `Incoming`, or `Self-loop` as the row prints it. */
export function directionLabel(direction: ConnectionDirection): string {
  switch (direction) {
    case "outgoing":
      return "Outgoing";
    case "incoming":
      return "Incoming";
    case "self":
      return "Self-loop";
  }
}

/** `Solid`/`Dashed` for generic rows; ER rows use the identifying wording. */
export function lineStyleLabel(
  edge: GraphViewEdge,
  kind: GraphKind,
): string {
  if (kind === "er") {
    return edge.line === "solid" ? "Identifying" : "Non-identifying";
  }
  return edge.line === "solid" ? "Solid" : "Dashed";
}

/** The full label of a node, or its id when the node is unknown. */
export function nodeLabel(model: GraphViewModel, id: string): string {
  const node: GraphViewNode | undefined = nodeById(model, id);
  return node === undefined ? id : node.labelLines.join(" ");
}

/** Resolve an edge endpoint to a badge kind and visible label. */
export interface EndpointDescriptor {
  readonly kind: "node" | "group" | "missing";
  readonly id: string;
  readonly label: string;
  readonly badge: GraphNodeKind;
}

export function endpointDescriptor(
  model: GraphViewModel,
  id: string,
  endpointKind: GraphEndpointKind | undefined,
): EndpointDescriptor {
  const group: string | undefined = model.groups.get(id);
  if (endpointKind === "group" || group !== undefined) {
    return {
      kind: "group",
      id,
      label: group ?? id,
      badge: "group",
    };
  }
  const node: GraphViewNode | undefined = nodeById(model, id);
  if (node === undefined) {
    return { kind: "missing", id, label: "Unknown", badge: "simple" };
  }
  return {
    kind: "node",
    id,
    label: node.labelLines.join(" "),
    badge: node.kind,
  };
}
