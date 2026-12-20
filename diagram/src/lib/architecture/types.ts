/**
 * App-owned, serializable Mermaid `architecture-beta` model.
 *
 * The model is independent of Mermaid and of the DOM: the parser produces it
 * from Mermaid source, the layout consumes it with a metrics object, and the
 * SVG view renders the layout. Every field is readonly so one document can be
 * shared between the server render and the client without mutation.
 */

export type ArchitectureIssueSeverity = "error" | "warning";

/** A parse warning or error, with a 1-based source line when known. */
export interface ArchitectureIssue {
  readonly severity: ArchitectureIssueSeverity;
  readonly code: string;
  readonly message: string;
  readonly line: number;
}

/** A side of a node box: top, bottom, left, right. */
export type ArchitectureSide = "T" | "B" | "L" | "R";

/**
 * The icon the view can draw. Any other Mermaid icon name resolves to
 * `unknown`; a service with no icon at all is `null`.
 */
export type ArchitectureIconKind =
  | "cloud"
  | "database"
  | "disk"
  | "internet"
  | "server"
  | "unknown";

/** A `group` declaration. `parentId` is the enclosing group, if any. */
export interface ArchitectureGroup {
  readonly id: string;
  readonly title: string;
  /** Raw Mermaid icon name, kept for the view's icon resolution. */
  readonly icon: string | null;
  readonly parentId: string | null;
  readonly line: number;
}

/** A `service` declaration. `groupId` is the enclosing group, if any. */
export interface ArchitectureService {
  readonly id: string;
  readonly title: string;
  readonly icon: string | null;
  readonly groupId: string | null;
  readonly line: number;
}

/** A `junction` declaration: a routing point with no label or icon. */
export interface ArchitectureJunction {
  readonly id: string;
  readonly groupId: string | null;
  readonly line: number;
}

/** The kind an edge endpoint resolved to. */
export type ArchitectureEndpointKind = "service" | "junction" | "group";

/**
 * One side of an edge as written in the source. `side` is null when the source
 * omitted or misspelled it; the layout then infers one from the geometry.
 * `group` records the `{group}` modifier, which anchors the endpoint on the
 * enclosing group's boundary instead of the node.
 */
export interface ArchitectureEndpoint {
  readonly id: string;
  readonly side: ArchitectureSide | null;
  readonly group: boolean;
}

/**
 * One edge. `startArrow` is a `<` before the line (arrowhead at `from`),
 * `endArrow` is a `>` after it (arrowhead at `to`).
 */
export interface ArchitectureEdge {
  readonly id: string;
  readonly from: ArchitectureEndpoint;
  readonly to: ArchitectureEndpoint;
  readonly startArrow: boolean;
  readonly endArrow: boolean;
  /** Edge title `-[label]-`; kept in the model, not drawn by this view. */
  readonly label: string | null;
  readonly line: number;
}

export type ArchitectureAlignDirection = "row" | "column";

/** An `align row|column` hint over two or more ids. */
export interface ArchitectureAlign {
  readonly direction: ArchitectureAlignDirection;
  readonly members: readonly string[];
  readonly line: number;
}

/** A parsed architecture diagram, independent of layout and source text. */
export interface ArchitectureDocument {
  readonly title: string | null;
  readonly groups: readonly ArchitectureGroup[];
  readonly services: readonly ArchitectureService[];
  readonly junctions: readonly ArchitectureJunction[];
  readonly edges: readonly ArchitectureEdge[];
  readonly aligns: readonly ArchitectureAlign[];
  /** `accTitle:` text, when the source carries it. */
  readonly accessibilityTitle: string | null;
  /** `accDescr:` text, when the source carries it. */
  readonly accessibilityDescription: string | null;
}

/** `document` is null only when an error issue makes the source unusable. */
export interface ArchitectureParseResult {
  readonly document: ArchitectureDocument | null;
  readonly issues: readonly ArchitectureIssue[];
}

/** Every visual number the layout uses. */
export interface ArchitectureMetrics {
  /** Service label type. */
  readonly serviceFontSize: number;
  readonly serviceLineHeight: number;
  /** Average glyph width as a fraction of the font size. */
  readonly serviceCharWidth: number;
  readonly servicePaddingX: number;
  readonly servicePaddingY: number;
  readonly minServiceWidth: number;
  readonly maxServiceWidth: number;
  readonly minServiceHeight: number;
  /** Icon box, and the gap between icon and label. */
  readonly iconSize: number;
  readonly iconGap: number;
  /** Group frame: side and bottom padding, and the title band at the top. */
  readonly groupPadding: number;
  readonly groupTitleHeight: number;
  /**
   * Vertical space between the title band and the first content row. Larger
   * than the side padding so several edge lanes fit under the title.
   */
  readonly groupTitleGap: number;
  readonly groupTitleFontSize: number;
  readonly groupTitleCharWidth: number;
  readonly minGroupWidth: number;
  /** Gap between items of different groups at the root. */
  readonly groupGap: number;
  /** Gap between cells of one group's service grid. */
  readonly gridGap: number;
  /** Upper bound on grid columns, so wide groups stay scannable. */
  readonly maxColumns: number;
  readonly cornerRadius: number;
  readonly groupCornerRadius: number;
  readonly junctionSize: number;
  /** Gap between a junction circle and the edge end. */
  readonly junctionClearance: number;
  /** Length of the straight port stub before the first elbow. */
  readonly stubLength: number;
  readonly edgeCornerRadius: number;
  /** Minimum separation between parallel edge channels. */
  readonly edgeTrackGap: number;
  /** Clearance kept between an edge and a non-endpoint service/junction card. */
  readonly edgeClearance: number;
  /** Radius of a crossing bridge (a hop) where two edges cross. */
  readonly edgeHopRadius: number;
  readonly arrowLength: number;
  readonly arrowWidth: number;
  /** Separation between two ports on the same side of one node. */
  readonly portSpacing: number;
  /** Inset of a port from a node corner. */
  readonly portInset: number;
  /** Outer margin kept around the content bounds. */
  readonly margin: number;
  /** Smallest canvas an empty document renders. */
  readonly minCanvasWidth: number;
  readonly minCanvasHeight: number;
}

export interface ArchitecturePoint {
  readonly x: number;
  readonly y: number;
}

export interface ArchitectureBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out group. `x`/`y` is the frame's top-left corner. */
export interface ArchitecturePositionedGroup {
  readonly id: string;
  readonly title: string;
  readonly icon: ArchitectureIconKind | null;
  readonly parentId: string | null;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out service card. `lines` are the wrapped label lines. */
export interface ArchitecturePositionedService {
  readonly id: string;
  readonly title: string;
  readonly icon: ArchitectureIconKind | null;
  readonly groupId: string | null;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out junction dot. */
export interface ArchitecturePositionedJunction {
  readonly id: string;
  readonly groupId: string | null;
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
export interface ArchitectureHop {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Axis of the hopping segment in final coordinates. */
  readonly axis: "horizontal" | "vertical";
  /** Index of the simplified polyline segment the hop sits on. */
  readonly segment: number;
}

/**
 * A routed edge. `points` run from the `from` port to the `to` port in drawing
 * order, so an arrow at the start still belongs to `from`. `path` is the
 * rounded orthogonal SVG path built from those points.
 */
export interface ArchitecturePositionedEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly fromKind: ArchitectureEndpointKind;
  readonly toKind: ArchitectureEndpointKind;
  readonly fromSide: ArchitectureSide;
  readonly toSide: ArchitectureSide;
  readonly startArrow: boolean;
  readonly endArrow: boolean;
  readonly label: string | null;
  readonly points: readonly ArchitecturePoint[];
  readonly path: string;
  /**
   * Crossing bridges along this edge, ascending by coordinate within each
   * segment; the path draws them in travel order. Optional: absent means no
   * hops.
   */
  readonly hops?: readonly ArchitectureHop[];
}

/** The complete, deterministic layout result. */
export interface ArchitectureLayout {
  readonly width: number;
  readonly height: number;
  readonly bounds: ArchitectureBounds;
  readonly groups: readonly ArchitecturePositionedGroup[];
  readonly services: readonly ArchitecturePositionedService[];
  readonly junctions: readonly ArchitecturePositionedJunction[];
  readonly edges: readonly ArchitecturePositionedEdge[];
}
