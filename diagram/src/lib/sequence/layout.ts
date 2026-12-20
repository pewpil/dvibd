/**
 * Deterministic, DOM-free layout for a parsed sequence diagram.
 *
 * The layout is a pure function of the document and the metrics: no DOM, no
 * clock, no randomness, so the server render and the browser hydration agree.
 * Rows are emitted in source order and the canvas is the bounding box of the
 * participant headers, notes, block frames, and rect bands.
 */
import { measureLineWidth, wrapLines } from "../flowchart/text";
import { DEFAULT_SEQUENCE_METRICS } from "./metrics";
import type {
  SequenceBlockKind,
  SequenceBlockStartEvent,
  SequenceBlockDividerEvent,
  SequenceDocument,
  SequenceEvent,
  SequenceLayout,
  SequenceMessageEvent,
  SequenceMetrics,
  SequenceNoteEvent,
  SequenceParticipant,
  SequencePositionedBlock,
  SequencePositionedDivider,
  SequencePositionedMessage,
  SequencePositionedNote,
  SequencePositionedParticipant,
  SequencePositionedRect,
  SequenceRect,
  SequenceRectStartEvent,
} from "./types";

/** Replace a non-finite number with zero so no coordinate ever leaks NaN. */
function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function maxLineWidth(
  lines: readonly string[],
  fontSize: number,
  charWidth: number,
): number {
  let width: number = 0;
  for (const line of lines) {
    width = Math.max(width, measureLineWidth(line, fontSize, charWidth));
  }
  return width;
}

function tagOf(kind: SequenceBlockKind): string {
  return kind.toUpperCase();
}

function dividerTagOf(kind: SequenceBlockKind): string {
  if (kind === "par") {
    return "AND";
  }
  if (kind === "critical") {
    return "OPTION";
  }
  return "ELSE";
}

interface HeaderBox {
  readonly participant: SequenceParticipant;
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly x: number;
}

interface BlockBuild {
  readonly id: string;
  readonly kind: SequenceBlockKind;
  readonly tag: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly depth: number;
  readonly parentId: string | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly headerHeight: number;
  readonly labelX: number;
  readonly labelFirstLineY: number;
  readonly dividers: SequencePositionedDivider[];
  endY: number;
}

interface RectBuild {
  readonly id: string;
  readonly depth: number;
  readonly x: number;
  readonly top: number;
  readonly width: number;
}

/**
 * Lay out one parsed sequence document. The result is deterministic and
 * linear in the source size: header columns, then one pass over the events.
 */
export function layoutSequence(
  document: SequenceDocument,
  metrics: SequenceMetrics = DEFAULT_SEQUENCE_METRICS,
): SequenceLayout {
  const m: SequenceMetrics = metrics;

  // --- Participant header columns -----------------------------------------
  const headerY: number = m.margin + m.headerOffset;
  const boxes: HeaderBox[] = [];
  let columnLeft: number = m.margin;
  for (const participant of document.participants) {
    const sourceLines: readonly string[] =
      participant.lines.length > 0 ? participant.lines : [participant.id];
    const lines: readonly string[] = wrapLines(sourceLines, {
      maxWidth: m.headerMaxWidth - m.headerPaddingX * 2,
      fontSize: m.participantLabelFontSize,
      charWidth: m.participantCharWidth,
    });
    const textWidth: number = maxLineWidth(
      lines,
      m.participantLabelFontSize,
      m.participantCharWidth,
    );
    const width: number = clamp(
      textWidth + m.headerPaddingX * 2,
      m.headerMinWidth,
      m.headerMaxWidth,
    );
    const height: number =
      m.headerBaseHeight +
      Math.max(0, lines.length - 1) * m.participantLabelLineHeight +
      (participant.kind === "actor" ? m.actorGlyphArea : 0);
    boxes.push({
      participant,
      lines,
      width: finite(width),
      height: finite(height),
      x: finite(columnLeft + width / 2),
    });
    columnLeft += width + m.columnGap;
  }

  const xById: Map<string, number> = new Map<string, number>();
  const orderedX: number[] = [];
  for (const box of boxes) {
    xById.set(box.participant.id, box.x);
    orderedX.push(box.x);
  }
  const maxHeaderHeight: number = boxes.reduce(
    (height: number, box: HeaderBox): number => Math.max(height, box.height),
    0,
  );
  const contentTop: number =
    boxes.length > 0
      ? headerY + maxHeaderHeight + m.lifelineGap
      : m.margin;
  const participantRight: number = boxes.reduce(
    (right: number, box: HeaderBox): number =>
      Math.max(right, box.x + box.width / 2),
    m.margin,
  );
  const contentRight: number = Math.max(
    participantRight,
    m.minWidth - m.margin,
  );

  const xOf = (id: string): number => xById.get(id) ?? m.margin;

  const nextParticipantX = (id: string): number | null => {
    const participant: SequenceParticipant | undefined =
      document.participants.find(
        (candidate: SequenceParticipant): boolean => candidate.id === id,
      );
    if (participant === undefined) {
      return null;
    }
    return orderedX[participant.index + 1] ?? null;
  };

  // --- Event rows ----------------------------------------------------------
  const messages: SequencePositionedMessage[] = [];
  const notes: SequencePositionedNote[] = [];
  const blocks: SequencePositionedBlock[] = [];
  const rects: SequencePositionedRect[] = [];
  const blockBuilds: Map<string, BlockBuild> = new Map<string, BlockBuild>();
  const blockStack: string[] = [];
  const rectStack: RectBuild[] = [];
  const rectMeta: Map<string, SequenceRect> = new Map<string, SequenceRect>();
  for (const rect of document.rects) {
    rectMeta.set(rect.id, rect);
  }

  let cursor: number = contentTop;
  let maxRight: number = participantRight;

  const currentBlock = (): BlockBuild | null => {
    const id: string | undefined = blockStack[blockStack.length - 1];
    if (id === undefined) {
      return null;
    }
    return blockBuilds.get(id) ?? null;
  };

  /** Right edge available to labels and notes inside the open frames. */
  const currentFrameRight = (): number => {
    let right: number = contentRight;
    const block: BlockBuild | null = currentBlock();
    if (block !== null) {
      right = Math.min(right, block.x + block.width - 8);
    }
    const rect: RectBuild | undefined = rectStack[rectStack.length - 1];
    if (rect !== undefined) {
      right = Math.min(right, rect.x + rect.width - 8);
    }
    return right;
  };

  const placeMessage = (event: SequenceMessageEvent): void => {
    const fromX: number = xOf(event.from);
    const toX: number = xOf(event.to);
    const self: boolean = event.from === event.to;
    const badgeWidth: number =
      event.number === null ? 0 : m.badgeSize + m.badgeGap;

    let textMax: number;
    if (self) {
      const loopRight: number = fromX + m.selfLoopWidth;
      const nextX: number | null = nextParticipantX(event.from);
      const frameRight: number = currentFrameRight();
      const availableRight: number =
        nextX === null
          ? Math.min(frameRight, loopRight + 240)
          : Math.min(nextX, frameRight);
      textMax = Math.max(40, availableRight - loopRight - 8 - badgeWidth);
    } else {
      textMax = Math.max(40, Math.abs(toX - fromX) - 24 - badgeWidth);
    }

    const lines: readonly string[] =
      event.lines.length === 0
        ? []
        : wrapLines(event.lines, {
            maxWidth: textMax,
            fontSize: m.messageLabelFontSize,
            charWidth: m.messageCharWidth,
          });
    const labelWidth: number = maxLineWidth(
      lines,
      m.messageLabelFontSize,
      m.messageCharWidth,
    );
    const labelHeight: number = lines.length * m.messageLabelLineHeight;
    const rowHeight: number = self
      ? Math.max(
          m.messagePitch +
            Math.max(0, lines.length - 1) * m.messageExtraLine,
          m.selfLoopHeight + 24,
          labelHeight + 12,
        )
      : m.messagePitch +
        Math.max(0, lines.length - 1) * m.messageExtraLine;
    const labelTop: number = self
      ? cursor + (rowHeight - labelHeight) / 2
      : cursor;
    const loopTop: number = cursor + (rowHeight - m.selfLoopHeight) / 2;
    const arrowY: number =
      lines.length === 0 ? cursor + m.messagePitch / 2 : labelTop + labelHeight + m.messageLabelGap;

    let labelX: number;
    let labelAnchor: "start" | "middle";
    let badgeX: number;
    if (self) {
      const labelStart: number = fromX + m.selfLoopWidth + 8;
      badgeX = labelStart;
      labelX = labelStart + badgeWidth;
      labelAnchor = "start";
    } else {
      const total: number = badgeWidth + labelWidth;
      const left: number = (fromX + toX) / 2 - total / 2;
      badgeX = left;
      labelX = left + badgeWidth + labelWidth / 2;
      labelAnchor = "middle";
    }

    const path: string = self
      ? `M ${fromX} ${loopTop} H ${fromX + m.selfLoopWidth} V ${loopTop + m.selfLoopHeight} H ${fromX}`
      : `M ${fromX} ${arrowY} L ${toX} ${arrowY}`;

    messages.push({
      kind: "message",
      eventIndex: event.index,
      id: event.id,
      from: event.from,
      to: event.to,
      self,
      line: event.line,
      arrow: event.arrow,
      label: event.label,
      lines,
      number: event.number,
      path,
      x1: finite(fromX),
      x2: finite(toX),
      y: finite(self ? loopTop : arrowY),
      labelX: finite(labelX),
      labelY: finite(labelTop),
      labelAnchor,
      labelWidth: finite(labelWidth),
      labelHeight: finite(labelHeight),
      badge:
        event.number === null
          ? null
          : {
              x: finite(badgeX),
              y: finite(labelTop + m.messageLabelLineHeight / 2 - m.badgeSize / 2),
              size: m.badgeSize,
            },
    });

    maxRight = Math.max(
      maxRight,
      self ? labelX + labelWidth : labelX + labelWidth / 2,
      badgeX + m.badgeSize,
    );
    cursor += rowHeight;
  };

  const placeNote = (event: SequenceNoteEvent): void => {
    const sourceLines: readonly string[] =
      event.lines.length > 0 ? event.lines : [""];
    const lines: readonly string[] = wrapLines(sourceLines, {
      maxWidth: m.noteMaxWidth - m.notePaddingX * 2,
      fontSize: m.noteFontSize,
      charWidth: m.noteCharWidth,
    });
    const textWidth: number = maxLineWidth(
      lines,
      m.noteFontSize,
      m.noteCharWidth,
    );
    const xs: readonly number[] = event.participants.map((id: string): number =>
      xOf(id),
    );
    const span: number =
      xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : 0;
    const midpoint: number =
      xs.reduce((sum: number, x: number): number => sum + x, 0) /
      Math.max(1, xs.length);
    const width: number = clamp(
      Math.max(textWidth + m.notePaddingX * 2, span + 24),
      m.noteMinWidth,
      m.noteMaxWidth,
    );
    const height: number = Math.max(
      m.noteMinHeight,
      m.notePaddingY * 2 + lines.length * m.noteLineHeight,
    );
    const y: number = cursor + m.noteGap;
    let x: number = midpoint - width / 2;
    const parent: BlockBuild | null = currentBlock();
    if (parent !== null) {
      const min: number = parent.x + 8;
      const max: number = parent.x + parent.width - 8 - width;
      x = max >= min ? clamp(x, min, max) : min;
    }
    const rect: RectBuild | undefined = rectStack[rectStack.length - 1];
    if (rect !== undefined) {
      const min: number = rect.x + 8;
      const max: number = rect.x + rect.width - 8 - width;
      x = max >= min ? clamp(x, min, max) : min;
    }
    x = Math.max(x, m.margin);

    notes.push({
      kind: "note",
      eventIndex: event.index,
      id: event.id,
      participants: event.participants,
      label: event.label,
      lines,
      x: finite(x),
      y: finite(y),
      width: finite(width),
      height: finite(height),
      textX: finite(x + m.notePaddingX),
      textFirstLineY: finite(
        y +
          (height - lines.length * m.noteLineHeight) / 2 +
          m.noteLineHeight / 2,
      ),
    });
    maxRight = Math.max(maxRight, x + width);
    cursor = y + height;
  };

  const openBlock = (event: SequenceBlockStartEvent): void => {
    const parent: BlockBuild | null = currentBlock();
    const x: number = parent === null ? m.margin : parent.x + m.blockInset;
    const width: number = Math.max(
      0,
      parent === null
        ? contentRight - m.margin
        : parent.width - m.blockInset * 2,
    );
    const tag: string = tagOf(event.blockKind);
    const tagWidth: number = measureLineWidth(
      `${tag} `,
      m.blockLabelFontSize,
      m.blockLabelCharWidth,
    );
    const lines: readonly string[] =
      event.lines.length === 0
        ? []
        : wrapLines(event.lines, {
            maxWidth: Math.max(20, width - m.blockHeaderPaddingX * 2 - tagWidth),
            fontSize: m.blockLabelFontSize,
            charWidth: m.blockLabelCharWidth,
          });
    const headerHeight: number = Math.max(
      m.blockHeaderMinHeight,
      lines.length * m.blockLabelLineHeight + m.blockHeaderPaddingY * 2,
    );
    const depth: number = blockStack.length;
    const build: BlockBuild = {
      id: event.blockId,
      kind: event.blockKind,
      tag,
      label: event.label,
      lines,
      depth,
      parentId: parent === null ? null : parent.id,
      x: finite(x),
      y: finite(cursor),
      width: finite(width),
      headerHeight: finite(headerHeight),
      labelX: finite(x + m.blockHeaderPaddingX + tagWidth),
      labelFirstLineY: finite(
        cursor +
          headerHeight / 2 -
          ((lines.length - 1) * m.blockLabelLineHeight) / 2,
      ),
      dividers: [],
      endY: cursor + headerHeight,
    };
    blockBuilds.set(build.id, build);
    blockStack.push(build.id);
    blocks.push({
      id: build.id,
      kind: build.kind,
      tag: build.tag,
      label: build.label,
      lines: build.lines,
      depth: build.depth,
      parentId: build.parentId,
      x: build.x,
      y: build.y,
      width: build.width,
      height: 0,
      headerHeight: build.headerHeight,
      labelX: build.labelX,
      labelFirstLineY: build.labelFirstLineY,
      dividers: build.dividers,
    });
    maxRight = Math.max(maxRight, x + width);
    cursor += headerHeight;
  };

  const addDivider = (event: SequenceBlockDividerEvent): void => {
    const block: BlockBuild | undefined = blockBuilds.get(event.blockId);
    if (block === undefined) {
      return;
    }
    const tag: string = dividerTagOf(block.kind);
    const tagWidth: number = measureLineWidth(
      `${tag} `,
      m.blockLabelFontSize,
      m.blockLabelCharWidth,
    );
    const lines: readonly string[] =
      event.lines.length === 0
        ? []
        : wrapLines(event.lines, {
            maxWidth: Math.max(
              20,
              block.width - m.blockHeaderPaddingX * 2 - tagWidth,
            ),
            fontSize: m.blockLabelFontSize,
            charWidth: m.blockLabelCharWidth,
          });
    const rowHeight: number = Math.max(
      m.dividerHeight,
      8 + lines.length * m.blockLabelLineHeight + 6,
    );
    const lineY: number = cursor + 4;
    block.dividers.push({
      id: `${event.blockId}-d${block.dividers.length}`,
      blockId: event.blockId,
      tag,
      label: event.label,
      lines,
      x1: finite(block.x + m.blockHeaderPaddingX),
      x2: finite(block.x + block.width - m.blockHeaderPaddingX),
      y: finite(lineY),
      labelX: finite(block.x + m.blockHeaderPaddingX + tagWidth),
      labelFirstLineY: finite(lineY + 8 + m.blockLabelLineHeight / 2),
    });
    cursor += rowHeight;
  };

  const closeBlock = (blockId: string): void => {
    const build: BlockBuild | undefined = blockBuilds.get(blockId);
    const position: number = blockStack.lastIndexOf(blockId);
    if (position !== -1) {
      blockStack.splice(position, 1);
    }
    if (build !== undefined) {
      build.endY = cursor + m.blockBottomGap;
      cursor = build.endY;
    }
  };

  const openRect = (event: SequenceRectStartEvent): void => {
    const parentBlock: BlockBuild | null = currentBlock();
    const parentRect: RectBuild | undefined = rectStack[rectStack.length - 1];
    let x: number;
    let width: number;
    if (parentBlock !== null) {
      x = parentBlock.x + m.rectInset;
      width = Math.max(0, parentBlock.width - m.rectInset * 2);
    } else if (parentRect !== undefined) {
      x = parentRect.x + m.rectInset;
      width = Math.max(0, parentRect.width - m.rectInset * 2);
    } else {
      x = m.margin;
      width = Math.max(0, contentRight - m.margin);
    }
    rectStack.push({ id: event.rectId, depth: rectStack.length, x: finite(x), top: finite(cursor), width: finite(width) });
    maxRight = Math.max(maxRight, x + width);
    cursor += m.rectPadding;
  };

  const closeRect = (rectId: string): void => {
    const position: number = rectStack.findIndex(
      (frame: RectBuild): boolean => frame.id === rectId,
    );
    if (position === -1) {
      return;
    }
    const frame: RectBuild = rectStack[position];
    rectStack.splice(position, 1);
    const meta: SequenceRect | undefined = rectMeta.get(rectId);
    const height: number = Math.max(
      m.rectPadding * 2,
      cursor + m.rectPadding - frame.top,
    );
    rects.push({
      id: rectId,
      depth: meta?.depth ?? frame.depth,
      x: frame.x,
      y: frame.top,
      width: frame.width,
      height: finite(height),
      radius: m.rectRadius,
    });
    cursor = frame.top + height;
  };

  for (const event of document.events as readonly SequenceEvent[]) {
    switch (event.kind) {
      case "message":
        placeMessage(event);
        break;
      case "note":
        placeNote(event);
        break;
      case "block-start":
        openBlock(event);
        break;
      case "block-divider":
        addDivider(event);
        break;
      case "block-end":
        closeBlock(event.blockId);
        break;
      case "rect-start":
        openRect(event);
        break;
      case "rect-end":
        closeRect(event.rectId);
        break;
    }
  }

  // --- Canvas --------------------------------------------------------------
  const lifelineBottom: number = Math.max(
    cursor + m.lifelineBottomGap,
    contentTop + m.lifelineMinLength,
  );
  const width: number = Math.max(m.minWidth, maxRight + m.margin);
  const height: number = Math.max(
    m.minHeight,
    lifelineBottom + m.margin,
  );

  const positionById: Map<string, SequencePositionedBlock> = new Map<
    string,
    SequencePositionedBlock
  >();
  for (const block of blocks) {
    const build: BlockBuild | undefined = blockBuilds.get(block.id);
    positionById.set(block.id, {
      ...block,
      height: finite((build?.endY ?? block.y) - block.y),
    });
  }

  const positionedParticipants: readonly SequencePositionedParticipant[] =
    boxes.map((box: HeaderBox): SequencePositionedParticipant => ({
      id: box.participant.id,
      kind: box.participant.kind,
      index: box.participant.index,
      label: box.participant.label,
      lines: box.lines,
      x: box.x,
      y: headerY,
      width: box.width,
      height: box.height,
      labelFirstLineY:
        headerY +
        m.headerPaddingY +
        (box.participant.kind === "actor" ? m.actorGlyphArea : 0) +
        m.participantLabelLineHeight / 2,
      glyphY:
        box.participant.kind === "actor"
          ? headerY + m.headerPaddingY + m.actorGlyphSize / 2
          : 0,
      lifelineTop: headerY + box.height + m.lifelineGap,
      lifelineBottom: finite(lifelineBottom),
    }));

  const widthValue: number = finite(width);
  const heightValue: number = finite(height);
  const orderedRects: readonly SequencePositionedRect[] = [...rects].sort(
    (a: SequencePositionedRect, b: SequencePositionedRect): number =>
      a.depth - b.depth || a.y - b.y,
  );
  return {
    title: document.title,
    autonumber: document.autonumber,
    width: widthValue,
    height: heightValue,
    bounds: {
      minX: 0,
      minY: 0,
      maxX: widthValue,
      maxY: heightValue,
      width: widthValue,
      height: heightValue,
    },
    participants: positionedParticipants,
    messages,
    notes,
    blocks: Array.from(positionById.values()),
    rects: orderedRects,
  };
}
