/**
 * App-owned, serializable ER model and layout contract.
 *
 * The model is independent of Mermaid and of the DOM: the parser produces it
 * from Mermaid source, the layout consumes it with an `ErMetrics` object, and
 * `ErView` renders the layout. Every field is readonly so a document can be
 * shared between the server render and the client without mutation.
 */

/** Hard bounds so hostile input cannot exhaust memory or time. */
export const ER_LIMITS = {
  /** Maximum entities kept from one source. */
  maxEntities: 256,
  /** Maximum attributes kept per entity. */
  maxAttributesPerEntity: 256,
  /** Maximum relationships kept from one source. */
  maxRelationships: 1024,
  /** Maximum comment lines kept for one attribute. */
  maxCommentLines: 64,
  /** Maximum relationship sentences repeated in the SVG description. */
  maxDescriptionRelationships: 80,
} as const;

export type ErIssueSeverity = "error" | "warning";

/** A parse warning or error, with a 1-based source line when known. */
export interface ErIssue {
  readonly severity: ErIssueSeverity;
  readonly code: string;
  readonly message: string;
  readonly line: number;
}

/** Key constraints Mermaid writes after an attribute name. */
export type ErKey = "PK" | "FK" | "UK";

/** One attribute row, e.g. `String id PK "cuid"`. */
export interface ErAttribute {
  readonly name: string;
  readonly type: string;
  readonly keys: readonly ErKey[];
  /** Decoded comment text, or null when the source has none. */
  readonly comment: string | null;
  /** Decoded comment split on fixed line breaks and trimmed per line. */
  readonly commentLines: readonly string[];
  /** 1-based source line. */
  readonly line: number;
}

/** One entity. `name` is the alias when the source declares one. */
export interface ErEntity {
  readonly id: string;
  readonly name: string;
  readonly attributes: readonly ErAttribute[];
  /** 1-based line of the first declaration. */
  readonly line: number;
}

/**
 * Cardinality at one end of a relationship, normalized from the Mermaid
 * marker tokens (`||`, `|o`, `o|`, `}|`, `|{`, `o{`, `}o`).
 */
export type ErCardinality =
  | "exactly-one"
  | "zero-or-one"
  | "one-or-more"
  | "zero-or-more";

/** Solid `--` is identifying; dotted `..` is non-identifying. */
export type ErLineStyle = "identifying" | "non-identifying";

/** One relationship line, in source order. */
export interface ErRelationship {
  readonly id: string;
  readonly left: string;
  readonly right: string;
  readonly leftCardinality: ErCardinality;
  readonly rightCardinality: ErCardinality;
  readonly lineStyle: ErLineStyle;
  readonly label: string | null;
  readonly labelLines: readonly string[];
  /** 1-based source line. */
  readonly line: number;
}

/** A parsed ER diagram, independent of layout and of the source text. */
export interface ErDocument {
  readonly title: string | null;
  readonly entities: readonly ErEntity[];
  readonly relationships: readonly ErRelationship[];
}

/** `document` is null only when an error issue makes the source unusable. */
export interface ErParseResult {
  readonly document: ErDocument | null;
  readonly issues: readonly ErIssue[];
}

/**
 * Every visual number the ER layout uses. Values map to the ER design record
 * (`.superdesign/diagram.md` section 17) and to existing Indigo dusk tokens,
 * type steps, and radii; they are not new tokens.
 */
export interface ErMetrics {
  /** Entity header type (Lexend 13/600). */
  readonly headerFontSize: number;
  readonly headerLineHeight: number;
  readonly headerCharWidth: number;
  /** Header band height, including its vertical padding. */
  readonly headerHeight: number;
  /** Attribute and comment type (Rethink 12, 130%). */
  readonly attributeFontSize: number;
  readonly attributeLineHeight: number;
  readonly attributeCharWidth: number;
  /** One attribute row without a comment. */
  readonly attributeRowHeight: number;
  /** Gap between the name/type block and the comment block. */
  readonly commentGap: number;
  /** Key badge type and box. */
  readonly keyFontSize: number;
  readonly keyCharWidth: number;
  readonly keyHeight: number;
  readonly keyPaddingX: number;
  readonly keyGap: number;
  readonly keyRadius: number;
  /** Card inset and minimum height owned by the header. */
  readonly cardPaddingX: number;
  readonly cardPaddingBottom: number;
  readonly cardRadius: number;
  /** Card width clamp. */
  readonly minCardWidth: number;
  readonly maxCardWidth: number;
  /** Vertical gap between attribute rows. */
  readonly rowGap: number;
  /** Grid gaps between card columns and rows. */
  readonly gridGapX: number;
  readonly gridGapY: number;
  /** Nominal channel width inside a grid gap (informational). */
  readonly channelWidth: number;
  /** Offset between the attachment points of parallel relationships. */
  readonly parallelOffset: number;
  /** Vertical distance between two field endpoint anchors on one row. */
  readonly fieldAnchorSpacing: number;
  /** Padding kept above and below a row's endpoint anchors. */
  readonly fieldPortPadding: number;
  /** Distance between adjacent routing lanes inside one grid gap. */
  readonly laneSpacing: number;
  /** Minimum distance a routed segment keeps from a card's bounds. */
  readonly routeClearance: number;
  /** Keep-out distance around a card endpoint for labels. */
  readonly markerZone: number;
  /** Cardinality marker geometry. */
  readonly markerTickGap: number;
  readonly markerTickLength: number;
  readonly markerCircleRadius: number;
  readonly crowFootLength: number;
  readonly crowFootSpread: number;
  /** Rounded elbow radius of a routed relationship. */
  readonly edgeCornerRadius: number;
  /** Relationship label chip (FlowEdgeLabel anatomy). */
  readonly labelFontSize: number;
  readonly labelLineHeight: number;
  readonly labelCharWidth: number;
  readonly labelPaddingX: number;
  readonly labelPaddingY: number;
  readonly maxLabelWidth: number;
  /** Gap between a marker and the nearest label edge. */
  readonly labelGap: number;
  /**
   * Minimum clear gap between a label chip and any non-own edge segment,
   * card, marker/anchor keep-out, or other label (§17.6).
   */
  readonly labelClearance: number;
  /** Reach of a self loop outside its card. */
  readonly selfLoopSize: number;
  /** Extra reach for a second self loop on the same card. */
  readonly selfLoopOffset: number;
  /** Outer margin kept around the content bounds. */
  readonly margin: number;
  /** Routing cost preferences (not pixels on screen). */
  readonly bendPenalty: number;
  readonly occupancyPenalty: number;
}

export interface ErPoint {
  readonly x: number;
  readonly y: number;
}

export interface ErBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export interface ErSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** A positioned key badge inside an attribute row. */
export interface ErPositionedBadge {
  readonly key: ErKey;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A measured and positioned attribute row. */
export interface ErPositionedAttribute {
  readonly name: string;
  readonly type: string;
  readonly keys: readonly ErKey[];
  readonly commentLines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Distinct relationship endpoint anchors attached to this field. */
  readonly anchorCount: number;
  readonly nameLines: readonly string[];
  readonly typeLines: readonly string[];
  /** True when the type shares the first line with the name. */
  readonly typeInline: boolean;
  /** Left edge of the type text (after the name when inline). */
  readonly typeX: number;
  readonly badges: readonly ErPositionedBadge[];
}

/** A measured and positioned entity card. */
export interface ErPositionedEntity {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly headerHeight: number;
  readonly nameLines: readonly string[];
  readonly attributes: readonly ErPositionedAttribute[];
}

/**
 * Cardinality marker geometry at a card endpoint. `x`/`y` is the attachment
 * point on the card boundary; `ux`/`uy` is the unit vector pointing away from
 * the card along the relationship stub.
 */
export interface ErMarker {
  readonly kind: ErCardinality;
  readonly x: number;
  readonly y: number;
  readonly ux: number;
  readonly uy: number;
  readonly circle: {
    readonly cx: number;
    readonly cy: number;
    readonly r: number;
  } | null;
  readonly segments: readonly ErSegment[];
}

/** Stored endpoint role: `from` is the source's left entity, `to` its right. */
export type ErEndpointRole = "from" | "to";

/**
 * One resolved relationship endpoint. `display` is `Table.field`; `x`/`y` is
 * the shared anchor on that field's left border, so two endpoints with the
 * same `anchorId` converge on one point and one marker.
 */
export interface ErRelationshipEndpoint {
  readonly role: ErEndpointRole;
  readonly entityId: string;
  readonly entityName: string;
  readonly field: string;
  readonly display: string;
  readonly cardinality: ErCardinality;
  readonly anchorId: string;
  readonly x: number;
  readonly y: number;
}

/**
 * One distinct endpoint anchor on a field's left border. Anchors group by
 * `(table, field, role, cardinality)`, so a group is drawn once even when
 * several relationships converge on it. The navigation panel can reuse
 * `display`, `role`, and `cardinality` directly.
 */
export interface ErFieldAnchor {
  readonly id: string;
  readonly entityId: string;
  readonly entityName: string;
  readonly field: string;
  readonly display: string;
  readonly role: ErEndpointRole;
  readonly cardinality: ErCardinality;
  /** Relationships that converge on this anchor, in source order. */
  readonly relationshipIds: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly marker: ErMarker;
}

/** A relationship label chip. `x`/`y` is its top-left corner. */
export interface ErPositionedLabel {
  readonly text: string;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A routed relationship, from the source's left entity to its right one. */
export interface ErPositionedRelationship {
  readonly id: string;
  readonly left: string;
  readonly right: string;
  readonly leftCardinality: ErCardinality;
  readonly rightCardinality: ErCardinality;
  readonly lineStyle: ErLineStyle;
  readonly selfLoop: boolean;
  readonly points: readonly ErPoint[];
  /** Rounded orthogonal SVG path built from `points`. */
  readonly path: string;
  /** Resolved left endpoint (`role: "from"`), on its field's left border. */
  readonly from: ErRelationshipEndpoint;
  /** Resolved right endpoint (`role: "to"`), on its field's left border. */
  readonly to: ErRelationshipEndpoint;
  readonly leftMarker: ErMarker;
  readonly rightMarker: ErMarker;
  readonly label: ErPositionedLabel | null;
}

/**
 * Routing quality of a layout.
 *
 * - `exact`: the bounded exact router placed every run. Unrelated
 *   relationships never share, touch, or bundle; shared runs stay inside the
 *   bounded shared-anchor convergence trunk; distinct parallel lanes keep
 *   `laneSpacing`; every label is placed, attached, and clear.
 * - `degraded`: the document exceeded the exact router's bounded capacity
 *   (dense graph or the capped large-document channel router). Routes stay
 *   orthogonal, card-clear, and contained, but unrelated shared runs or
 *   omitted labels may occur and are signalled by this flag, never silently.
 */
export type ErRoutingQuality = "exact" | "degraded";

/** The complete, deterministic layout result. */
export interface ErLayout {
  readonly width: number;
  readonly height: number;
  readonly bounds: ErBounds;
  readonly entities: readonly ErPositionedEntity[];
  readonly relationships: readonly ErPositionedRelationship[];
  /** One entry per distinct `(field, role, marker type)` anchor. */
  readonly fieldAnchors: readonly ErFieldAnchor[];
  /** Whether the exact routing and label guarantees hold (§17.6). */
  readonly routing: ErRoutingQuality;
}
