/**
 * App-owned, serializable flowchart model.
 *
 * The model is deliberately independent of Mermaid and of the DOM: the parser
 * produces it from Mermaid source, the layout consumes it with a metrics
 * object, and the GUI renders the layout later. Every field is readonly so a
 * document can be shared between the server render and the client without
 * mutation.
 */

/** Flow direction as written in Mermaid. `TD` is Mermaid's alias of `TB`. */
export type FlowDirection = "TB" | "TD" | "BT" | "LR" | "RL";

/** Node shapes the app can draw. Others fall back to `rectangle` with a warning. */
export type FlowShape = "rectangle" | "diamond" | "cylinder" | "circle";

/** Edge stroke style. Mermaid's thick `==>` falls back to `solid`. */
export type FlowEdgeLine = "solid" | "dotted";

export type FlowIssueSeverity = "error" | "warning";

/** A parse warning or error, with a 1-based source line when known. */
export interface FlowIssue {
  readonly severity: FlowIssueSeverity;
  readonly code: string;
  readonly message: string;
  readonly line: number;
}

/**
 * A `subgraph` block. `parentId` is set for a nested subgraph; the parser
 * warns about nesting and the layout flattens groups for ranking while still
 * nesting their bounding boxes.
 */
export interface FlowGroup {
  readonly id: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly parentId: string | null;
}

/** A node. `groupId` is the innermost subgraph the node first appeared in. */
export interface FlowNode {
  readonly id: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly shape: FlowShape;
  readonly groupId: string | null;
}

/** Edge endpoints may name a node or a subgraph. */
export type FlowEndpointKind = "node" | "group";

export interface FlowEndpoint {
  readonly kind: FlowEndpointKind;
  readonly id: string;
}

/**
 * One edge. A chain `A --> B --> C` is three node expressions but two edges.
 * `arrow` records whether the Mermaid operator draws an arrowhead at `to`.
 */
export interface FlowEdge {
  readonly id: string;
  readonly from: FlowEndpoint;
  readonly to: FlowEndpoint;
  readonly label: string | null;
  readonly lines: readonly string[];
  readonly line: FlowEdgeLine;
  readonly arrow: boolean;
}

/** A parsed flowchart, independent of layout and of the source text. */
export interface FlowDocument {
  readonly direction: FlowDirection;
  readonly title: string | null;
  readonly nodes: readonly FlowNode[];
  readonly edges: readonly FlowEdge[];
  readonly groups: readonly FlowGroup[];
}

/** `document` is null only when an error issue makes the source unusable. */
export interface FlowParseResult {
  readonly document: FlowDocument | null;
  readonly issues: readonly FlowIssue[];
}

/**
 * Every visual number the layout uses. The UI design is still being decided,
 * so nothing here is a token yet: the GUI must pass the final values and
 * replace `DEFAULT_FLOW_METRICS` when the design lands.
 */
export interface FlowMetrics {
  /** Node label type. */
  readonly labelFontSize: number;
  readonly labelLineHeight: number;
  /** Average lowercase glyph width as a fraction of the font size. */
  readonly labelCharWidth: number;
  readonly labelPaddingX: number;
  readonly labelPaddingY: number;
  readonly minNodeWidth: number;
  readonly maxNodeWidth: number;
  readonly minNodeHeight: number;
  /** Extra width and height a diamond needs so its text stays inside. */
  readonly diamondScale: number;
  /** Extra height reserved for a cylinder's top cap. */
  readonly cylinderCapHeight: number;
  /** Gap between nodes in the same rank. */
  readonly nodeGap: number;
  /** Gap between ranks along the flow axis. */
  readonly rankGap: number;
  /** Padding around a subgraph's members. */
  readonly groupPadding: number;
  /** Height reserved for a subgraph label at the top of its box. */
  readonly groupLabelHeight: number;
  /** Extra gap between elements of different subgraphs in one rank. */
  readonly groupGap: number;
  /** Edge label type. */
  readonly edgeLabelFontSize: number;
  readonly edgeLabelLineHeight: number;
  readonly edgeLabelCharWidth: number;
  readonly edgeLabelPaddingX: number;
  readonly edgeLabelPaddingY: number;
  readonly maxEdgeLabelWidth: number;
  /** Perpendicular nudge from the edge to its label. */
  readonly edgeLabelOffset: number;
  /** Node corner radius, and the radius of rounded edge corners. */
  readonly cornerRadius: number;
  readonly edgeCornerRadius: number;
  /** Arrowhead geometry, exposed for a renderer that draws its own marker. */
  readonly arrowLength: number;
  readonly arrowWidth: number;
  /** How far a self loop reaches outside its node. */
  readonly selfLoopSize: number;
  /** Cross-axis width reserved for a long edge's channel. */
  readonly dummyGap: number;
  /** Inset of distributed ports from a node's corners. */
  readonly portInset: number;
  /** Outer margin kept around the content bounds. */
  readonly margin: number;
  /**
   * Minimum separation between parallel edge tracks in one rank gap, and
   * between back-edge rails. Optional so existing metrics objects stay valid;
   * the layout defaults it to 12.
   */
  readonly edgeTrackGap?: number;
  /**
   * Radius of a crossing bridge (a hop) drawn on one edge where two edges
   * cross perpendicularly. Optional; the layout defaults it to 6.
   */
  readonly edgeHopRadius?: number;
}

export interface FlowPoint {
  readonly x: number;
  readonly y: number;
}

export interface FlowBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out node. `x`/`y` is the top-left corner. */
export interface FlowPositionedNode {
  readonly id: string;
  readonly shape: FlowShape;
  readonly groupId: string | null;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rank: number;
  readonly order: number;
}

/** A laid-out edge label. `x`/`y` is the top-left corner of its box. */
export interface FlowPositionedLabel {
  readonly text: string;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A bridge where one edge crosses another: the hopping line is broken by a
 * small arc so the crossing reads as "no intersection". The other line stays
 * straight.
 */
export interface FlowHop {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Axis of the hopping line in final screen coordinates. */
  readonly axis: "horizontal" | "vertical";
  /** Index of the simplified polyline segment the hop sits on. */
  readonly segment: number;
}

/**
 * A routed edge. `points` run from source to target in drawing order, so an
 * arrow at the end always points the way the Mermaid source did, including a
 * back edge or a reversed direction. `path` is the rounded orthogonal SVG
 * path built from those points.
 */
export interface FlowPositionedEdge {
  readonly id: string;
  readonly from: FlowEndpoint;
  readonly to: FlowEndpoint;
  readonly line: FlowEdgeLine;
  readonly arrow: boolean;
  readonly back: boolean;
  readonly selfLoop: boolean;
  readonly points: readonly FlowPoint[];
  readonly path: string;
  /**
   * Perpendicular-crossing bridges along this edge. Stored ascending by
   * coordinate within each segment; the path draws them in travel order, so a
   * reverse-travel segment emits its arcs back to front. Optional so older
   * consumers and fixtures stay valid; absent means no hops.
   */
  readonly hops?: readonly FlowHop[];
  readonly label: FlowPositionedLabel | null;
}

/** A laid-out subgraph box. Parent boxes contain their child boxes. */
export interface FlowPositionedGroup {
  readonly id: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The complete, deterministic layout result. */
export interface FlowLayout {
  readonly direction: FlowDirection;
  readonly width: number;
  readonly height: number;
  readonly bounds: FlowBounds;
  readonly nodes: readonly FlowPositionedNode[];
  readonly edges: readonly FlowPositionedEdge[];
  readonly groups: readonly FlowPositionedGroup[];
}
