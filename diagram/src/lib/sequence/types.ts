/**
 * App-owned, serializable sequence model and layout contract.
 *
 * The model is deliberately independent of Mermaid and of the DOM: the parser
 * produces it from Mermaid source, the layout consumes it with a metrics
 * object, and the GUI renders the layout later. Every field is readonly so a
 * document can be shared between the server render and the client without
 * mutation.
 */

export type SequenceIssueSeverity = "error" | "warning";

/** A parse warning or error, with a 1-based source line when known. */
export interface SequenceIssue {
  readonly severity: SequenceIssueSeverity;
  readonly code: string;
  readonly message: string;
  readonly line: number;
}

export type SequenceParticipantKind = "participant" | "actor";

/**
 * A participant column. `index` is the first-appearance order, which is also
 * the left-to-right column order. `declared` is false for an id that only
 * appeared in a message or note.
 */
export interface SequenceParticipant {
  readonly id: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly kind: SequenceParticipantKind;
  readonly index: number;
  readonly declared: boolean;
}

/** Message stroke: `solid` for `->>`, `dashed` for `-->>`. */
export type SequenceMessageLine = "solid" | "dashed";

/** Note placement. The parser falls back to `over` with a warning. */
export type SequenceNotePlacement = "over" | "left" | "right";

export type SequenceBlockKind =
  | "alt"
  | "opt"
  | "loop"
  | "par"
  | "critical"
  | "break";

/**
 * Fields shared by every event. `sourceLine` is the 1-based Mermaid line; the
 * name leaves `line` free for the message stroke on a message event.
 * `blockPath` lists the open blocks, outermost first, and `rectId` is the
 * innermost open rect. A start event is emitted after its container opens, so
 * its own id is included; a message carries exactly the open chain.
 */
interface SequenceEventBase {
  readonly index: number;
  readonly sourceLine: number;
  readonly blockPath: readonly string[];
  readonly rectId: string | null;
}

export interface SequenceMessageEvent extends SequenceEventBase {
  readonly kind: "message";
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly line: SequenceMessageLine;
  /** Whether the source operator draws an arrowhead. */
  readonly arrow: boolean;
  readonly label: string;
  readonly lines: readonly string[];
  readonly number: number | null;
}

export interface SequenceNoteEvent extends SequenceEventBase {
  readonly kind: "note";
  readonly id: string;
  readonly placement: SequenceNotePlacement;
  /** One participant for a single note, two for a range note. */
  readonly participants: readonly string[];
  readonly label: string;
  readonly lines: readonly string[];
}

export interface SequenceBlockStartEvent extends SequenceEventBase {
  readonly kind: "block-start";
  readonly blockId: string;
  readonly blockKind: SequenceBlockKind;
  readonly label: string;
  readonly lines: readonly string[];
}

export interface SequenceBlockDividerEvent extends SequenceEventBase {
  readonly kind: "block-divider";
  readonly blockId: string;
  readonly label: string;
  readonly lines: readonly string[];
}

export interface SequenceBlockEndEvent extends SequenceEventBase {
  readonly kind: "block-end";
  readonly blockId: string;
}

export interface SequenceRectStartEvent extends SequenceEventBase {
  readonly kind: "rect-start";
  readonly rectId: string;
  /** The raw source colour expression, kept but never used for paint. */
  readonly color: string | null;
}

export interface SequenceRectEndEvent extends SequenceEventBase {
  readonly kind: "rect-end";
  readonly rectId: string;
}

export type SequenceEvent =
  | SequenceMessageEvent
  | SequenceNoteEvent
  | SequenceBlockStartEvent
  | SequenceBlockDividerEvent
  | SequenceBlockEndEvent
  | SequenceRectStartEvent
  | SequenceRectEndEvent;

export interface SequenceBlockDivider {
  readonly id: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly eventIndex: number;
  readonly sourceLine: number;
}

/**
 * A labelled block. `startEvent`/`endEvent` index into `events`; an unclosed
 * block is auto-closed at end of source with a warning. `parentId` is the
 * nearest enclosing block, and `depth` counts enclosing blocks.
 */
export interface SequenceBlock {
  readonly id: string;
  readonly kind: SequenceBlockKind;
  readonly label: string;
  readonly lines: readonly string[];
  readonly depth: number;
  readonly parentId: string | null;
  readonly startEvent: number;
  readonly endEvent: number;
  readonly dividers: readonly SequenceBlockDivider[];
}

/** A `rect` band. Its source colour is ignored by the design. */
export interface SequenceRect {
  readonly id: string;
  readonly color: string | null;
  readonly depth: number;
  readonly parentId: string | null;
  readonly startEvent: number;
  readonly endEvent: number;
}

export interface SequenceDocument {
  readonly title: string | null;
  readonly accTitle: string | null;
  readonly accDescr: string | null;
  readonly autonumber: boolean;
  readonly participants: readonly SequenceParticipant[];
  readonly events: readonly SequenceEvent[];
  readonly blocks: readonly SequenceBlock[];
  readonly rects: readonly SequenceRect[];
}

/** `document` is null only when an error issue makes the source unusable. */
export interface SequenceParseResult {
  readonly document: SequenceDocument | null;
  readonly issues: readonly SequenceIssue[];
}

/**
 * Every visual number the layout uses, from `.superdesign/diagram.md` section
 * 15. They are layout values, not new style tokens: the GUI maps the output to
 * the existing Indigo dusk tokens.
 */
export interface SequenceMetrics {
  readonly margin: number;
  /** Distance from the graph margin to the participant header row. */
  readonly headerOffset: number;
  readonly headerPaddingX: number;
  readonly headerPaddingY: number;
  readonly headerMinWidth: number;
  readonly headerMaxWidth: number;
  readonly headerRadius: number;
  /** Height of a one-line participant header without the actor glyph. */
  readonly headerBaseHeight: number;
  /** Extra height an actor glyph adds above the label. */
  readonly actorGlyphArea: number;
  readonly actorGlyphSize: number;
  readonly participantLabelFontSize: number;
  readonly participantLabelLineHeight: number;
  readonly participantCharWidth: number;
  /** Minimum gap between two participant header boxes. */
  readonly columnGap: number;
  /** Distance below the header row where lifelines start. */
  readonly lifelineGap: number;
  /** Distance below the last row where lifelines end. */
  readonly lifelineBottomGap: number;
  /** Minimum lifeline length so an empty sequence still reads as one. */
  readonly lifelineMinLength: number;
  /** Row pitch for a one-line message label. */
  readonly messagePitch: number;
  /** Extra row height per additional message label line. */
  readonly messageExtraLine: number;
  readonly messageLabelFontSize: number;
  readonly messageLabelLineHeight: number;
  readonly messageCharWidth: number;
  /** Gap between the label block and the message line. */
  readonly messageLabelGap: number;
  readonly selfLoopWidth: number;
  readonly selfLoopHeight: number;
  /** Gap above a note row. */
  readonly noteGap: number;
  readonly noteMinWidth: number;
  readonly noteMaxWidth: number;
  readonly noteMinHeight: number;
  readonly notePaddingX: number;
  readonly notePaddingY: number;
  readonly noteRadius: number;
  readonly noteFontSize: number;
  readonly noteLineHeight: number;
  readonly noteCharWidth: number;
  readonly blockHeaderMinHeight: number;
  readonly blockHeaderPaddingX: number;
  readonly blockHeaderPaddingY: number;
  /** Horizontal inset of a nested block from its parent. */
  readonly blockInset: number;
  /** Vertical breathing room after a block closes. */
  readonly blockBottomGap: number;
  readonly blockRadius: number;
  readonly blockLabelFontSize: number;
  readonly blockLabelLineHeight: number;
  readonly blockLabelCharWidth: number;
  /** Height of an `else`/`and`/`option` divider row. */
  readonly dividerHeight: number;
  /** Vertical padding a rect adds above and below its rows. */
  readonly rectPadding: number;
  readonly rectRadius: number;
  /** Horizontal inset of a nested rect. */
  readonly rectInset: number;
  readonly badgeSize: number;
  readonly badgeGap: number;
  readonly arrowLength: number;
  readonly arrowWidth: number;
  readonly minWidth: number;
  readonly minHeight: number;
}

export interface SequenceBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

/** A laid-out participant header and its lifeline span. `x` is the centre. */
export interface SequencePositionedParticipant {
  readonly id: string;
  readonly kind: SequenceParticipantKind;
  readonly index: number;
  readonly label: string;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Centre y of the first label line. */
  readonly labelFirstLineY: number;
  /** Centre of the actor glyph; 0 for a plain participant. */
  readonly glyphY: number;
  readonly lifelineTop: number;
  readonly lifelineBottom: number;
}

export interface SequenceBadge {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** A laid-out message. `y` is the arrow line, or the loop top when self. */
export interface SequencePositionedMessage {
  readonly kind: "message";
  readonly eventIndex: number;
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly self: boolean;
  readonly line: SequenceMessageLine;
  readonly arrow: boolean;
  readonly label: string;
  readonly lines: readonly string[];
  readonly number: number | null;
  readonly path: string;
  readonly x1: number;
  readonly x2: number;
  readonly y: number;
  /** Anchor x for the label text. */
  readonly labelX: number;
  /** Top of the first label line box. */
  readonly labelY: number;
  readonly labelAnchor: "start" | "middle";
  readonly labelWidth: number;
  readonly labelHeight: number;
  readonly badge: SequenceBadge | null;
}

/** A laid-out note. `x`/`y` is the top-left corner of the box. */
export interface SequencePositionedNote {
  readonly kind: "note";
  readonly eventIndex: number;
  readonly id: string;
  readonly participants: readonly string[];
  readonly label: string;
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Left edge of the text and centre y of its first line. */
  readonly textX: number;
  readonly textFirstLineY: number;
}

/** A divider row inside a block. `y` is the divider line. */
export interface SequencePositionedDivider {
  readonly id: string;
  readonly blockId: string;
  readonly tag: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly x1: number;
  readonly x2: number;
  readonly y: number;
  readonly labelX: number;
  /** Centre y of the first label line. */
  readonly labelFirstLineY: number;
}

/** A laid-out block frame and its header band. */
export interface SequencePositionedBlock {
  readonly id: string;
  readonly kind: SequenceBlockKind;
  readonly tag: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly depth: number;
  /** Nearest enclosing block, or null at the top level. */
  readonly parentId: string | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly headerHeight: number;
  /** Left edge of the wrapped label, after the kind tag. */
  readonly labelX: number;
  readonly labelFirstLineY: number;
  readonly dividers: readonly SequencePositionedDivider[];
}

/** A laid-out rect band. */
export interface SequencePositionedRect {
  readonly id: string;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
}

/** The complete, deterministic layout result. */
export interface SequenceLayout {
  readonly title: string | null;
  readonly autonumber: boolean;
  readonly width: number;
  readonly height: number;
  readonly bounds: SequenceBounds;
  readonly participants: readonly SequencePositionedParticipant[];
  readonly messages: readonly SequencePositionedMessage[];
  readonly notes: readonly SequencePositionedNote[];
  readonly blocks: readonly SequencePositionedBlock[];
  readonly rects: readonly SequencePositionedRect[];
}
