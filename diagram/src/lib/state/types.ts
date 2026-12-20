/**
 * App-owned, serializable Mermaid state-diagram model.
 *
 * Like the flowchart model it is independent of Mermaid and of the DOM: the
 * parser produces it from source, the layout consumes it with a metrics
 * object, and `StateView` renders the layout. Every field is readonly so a
 * document can be shared between the server render and the client.
 */

/** Flow direction as written in Mermaid. `TD` is Mermaid's alias of `TB`. */
export type StateDirection = "TB" | "TD" | "BT" | "LR" | "RL";

/**
 * What a state is drawn as. `composite` keeps its `parentId` even though the
 * layout flattens it; `choice` is a diamond and `fork`/`join` are pills.
 */
export type StateKind = "state" | "composite" | "choice" | "fork" | "join";

export type StateNoteSide = "left" | "right";

export type StateMarkerKind = "start" | "end";

export type StateIssueSeverity = "error" | "warning";

/** A parse warning or error, with a 1-based source line. */
export interface StateIssue {
  readonly severity: StateIssueSeverity;
  readonly code: string;
  readonly message: string;
  readonly line: number;
}

/** A named state. `parentId` is the enclosing composite, if any. */
export interface StateNode {
  readonly id: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly kind: StateKind;
  readonly parentId: string | null;
}

/**
 * A `[*]` pseudo state. Each scope (the root or a composite) gets at most one
 * start and one end marker; `scopeId` is null for the root scope.
 */
export interface StateMarker {
  readonly id: string;
  readonly kind: StateMarkerKind;
  readonly scopeId: string | null;
}

/** A transition endpoint: a named state, or a resolved start/end marker. */
export type StateEndpoint =
  | { readonly kind: "state"; readonly id: string }
  | { readonly kind: "start"; readonly id: string }
  | { readonly kind: "end"; readonly id: string };

/** One `A --> B: label` transition. `line` is its source line. */
export interface StateTransition {
  readonly id: string;
  readonly from: StateEndpoint;
  readonly to: StateEndpoint;
  readonly label: string | null;
  readonly lines: readonly string[];
  readonly line: number;
}

/** One note attached to a target state, on its left or right. */
export interface StateNote {
  readonly id: string;
  readonly targetId: string;
  readonly side: StateNoteSide;
  readonly lines: readonly string[];
  readonly line: number;
}

/** A parsed state diagram, independent of layout and of the source text. */
export interface StateDocument {
  readonly direction: StateDirection;
  readonly title: string | null;
  readonly states: readonly StateNode[];
  readonly markers: readonly StateMarker[];
  readonly transitions: readonly StateTransition[];
  readonly notes: readonly StateNote[];
}

/** `document` is null only when an error issue makes the source unusable. */
export interface StateParseResult {
  readonly document: StateDocument | null;
  readonly issues: readonly StateIssue[];
}
