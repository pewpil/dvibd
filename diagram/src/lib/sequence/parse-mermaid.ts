/**
 * A tolerant Mermaid sequence-diagram parser.
 *
 * It understands the subset the app renders today: `sequenceDiagram`,
 * frontmatter/frontmatter-less titles, `autonumber`, `actor`/`participant`
 * declarations, messages (`->>`, `-->>`, and their headless variants), self
 * messages, `Note over`/`left of`/`right of`, nested `alt`/`else`, `opt`,
 * `loop`, `par`/`and`, `critical`/`option`, `break`, `rect` bands, and `end`.
 * Every other construct degrades to a warning with a safe fallback. It never
 * throws on user source.
 */
import type {
  SequenceBlock,
  SequenceBlockDivider,
  SequenceBlockKind,
  SequenceBlockStartEvent,
  SequenceDocument,
  SequenceEvent,
  SequenceIssue,
  SequenceMessageLine,
  SequenceNotePlacement,
  SequenceParseResult,
  SequenceParticipant,
  SequenceParticipantKind,
  SequenceRect,
} from "./types";
import { normalizeLabel } from "../flowchart/text";

const MAX_SOURCE_LENGTH: number = 1_048_576;
const MAX_LINES: number = 20_000;
const MAX_EVENTS: number = 50_000;
const MAX_PARTICIPANTS: number = 200;
const MAX_NESTING: number = 64;

const FRONTMATTER_DELIMITER: string = "---";

const OTHER_HEADERS: readonly string[] = [
  "flowchart",
  "graph",
  "classdiagram",
  "statediagram",
  "statediagram-v2",
  "erdiagram",
  "journey",
  "gantt",
  "pie",
  "quadrantchart",
  "requirementdiagram",
  "gitgraph",
  "mindmap",
  "timeline",
  "zenuml",
  "sankey-beta",
  "xychart-beta",
  "block-beta",
  "packet-beta",
  "architecture-beta",
  "kanban",
  "radar-beta",
  "treemap-beta",
  "c4context",
];

interface ArrowOperator {
  readonly op: string;
  readonly line: SequenceMessageLine;
  readonly arrow: boolean;
  readonly supported: boolean;
}

/** Longest operators first so `-->>` wins over `-->`. */
const ARROW_OPERATORS: readonly ArrowOperator[] = [
  { op: "-->>", line: "dashed", arrow: true, supported: true },
  { op: "->>", line: "solid", arrow: true, supported: true },
  { op: "--x", line: "dashed", arrow: true, supported: false },
  { op: "--)", line: "dashed", arrow: true, supported: false },
  { op: "-->", line: "dashed", arrow: false, supported: true },
  { op: "->", line: "solid", arrow: false, supported: true },
  { op: "-x", line: "solid", arrow: true, supported: false },
  { op: "-)", line: "solid", arrow: true, supported: false },
];

interface ArrowMatch extends ArrowOperator {
  readonly index: number;
}

interface MutableParticipant {
  readonly id: string;
  label: string;
  lines: readonly string[];
  kind: SequenceParticipantKind;
  readonly index: number;
  declared: boolean;
}

interface ContainerRecord {
  readonly type: "block" | "rect";
  readonly id: string;
}

interface MutableBlock {
  readonly id: string;
  readonly kind: SequenceBlockKind;
  readonly label: string;
  readonly lines: readonly string[];
  readonly depth: number;
  readonly parentId: string | null;
  readonly startEvent: number;
  endEvent: number;
  readonly dividers: SequenceBlockDivider[];
}

interface MutableRect {
  readonly id: string;
  readonly color: string | null;
  readonly depth: number;
  readonly parentId: string | null;
  readonly startEvent: number;
  endEvent: number;
}

interface FrontmatterResult {
  readonly title: string | null;
  readonly next: number;
  readonly error: SequenceIssue | null;
}

interface HeaderResult {
  readonly line: number;
  readonly error: SequenceIssue | null;
}

function issue(
  issues: SequenceIssue[],
  severity: "error" | "warning",
  code: string,
  message: string,
  line: number,
): void {
  issues.push({ severity, code, message, line });
}

/** Remove a `%%` comment, respecting double quotes. */
function stripComment(line: string): string {
  let quote: boolean = false;
  for (let i: number = 0; i < line.length; i += 1) {
    const char: string = line[i];
    if (quote) {
      if (char === '"' && line[i - 1] !== "\\") {
        quote = false;
      }
      continue;
    }
    if (char === '"') {
      quote = true;
      continue;
    }
    if (char === "%" && line[i + 1] === "%") {
      return line.slice(0, i);
    }
  }
  return line;
}

function stripOuterQuotes(raw: string): string {
  const trimmed: string = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  return trimmed;
}

/** Index of `target` outside double quotes, or -1. */
function findUnquoted(input: string, from: number, target: string): number {
  let quote: boolean = false;
  for (let i: number = from; i <= input.length - target.length; i += 1) {
    const char: string = input[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === '"') {
        quote = false;
      }
      continue;
    }
    if (char === '"') {
      quote = true;
      continue;
    }
    if (input.startsWith(target, i)) {
      return i;
    }
  }
  return -1;
}

/** Split on a separator outside double quotes. */
function splitUnquoted(input: string, separator: string): readonly string[] {
  const parts: string[] = [];
  let start: number = 0;
  for (;;) {
    const found: number = findUnquoted(input, start, separator);
    if (found === -1) {
      parts.push(input.slice(start));
      return parts;
    }
    parts.push(input.slice(start, found));
    start = found + separator.length;
  }
}

/** Index of a standalone word outside double quotes, or -1. */
function findWord(input: string, word: string): number {
  let quote: boolean = false;
  for (let i: number = 0; i <= input.length - word.length; i += 1) {
    const char: string = input[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === '"') {
        quote = false;
      }
      continue;
    }
    if (char === '"') {
      quote = true;
      continue;
    }
    if (!input.startsWith(word, i)) {
      continue;
    }
    const before: string = i === 0 ? " " : input[i - 1];
    const after: string =
      i + word.length >= input.length ? " " : input[i + word.length];
    if (/\s/.test(before) && /\s/.test(after)) {
      return i;
    }
  }
  return -1;
}

function findArrow(input: string): ArrowMatch | null {
  let quote: boolean = false;
  for (let i: number = 0; i < input.length; i += 1) {
    const char: string = input[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === '"') {
        quote = false;
      }
      continue;
    }
    if (char === '"') {
      quote = true;
      continue;
    }
    for (const candidate of ARROW_OPERATORS) {
      if (input.startsWith(candidate.op, i)) {
        return { ...candidate, index: i };
      }
    }
  }
  return null;
}

function readFrontmatter(lines: readonly string[]): FrontmatterResult {
  const first: number = lines.findIndex(
    (line: string): boolean => line.trim() !== "",
  );
  if (first === -1 || lines[first].trim() !== FRONTMATTER_DELIMITER) {
    return { title: null, next: 0, error: null };
  }
  let close: number = -1;
  for (let i: number = first + 1; i < lines.length; i += 1) {
    if (lines[i].trim() === FRONTMATTER_DELIMITER) {
      close = i;
      break;
    }
  }
  if (close === -1) {
    return {
      title: null,
      next: lines.length,
      error: {
        severity: "error",
        code: "unterminated-frontmatter",
        message: "The frontmatter block has no closing --- line.",
        line: first + 1,
      },
    };
  }
  let title: string | null = null;
  for (let i: number = first + 1; i < close; i += 1) {
    const match: RegExpMatchArray | null = lines[i].match(
      /^\s*title\s*:\s*(.*)$/,
    );
    if (match !== null) {
      title = stripOuterQuotes(match[1]);
    }
  }
  return { title, next: close + 1, error: null };
}

function readHeader(lines: readonly string[], start: number): HeaderResult {
  for (let i: number = start; i < lines.length; i += 1) {
    const text: string = stripComment(lines[i]).trim();
    if (text === "") {
      continue;
    }
    if (/^sequenceDiagram(?:\s|$)/i.test(text)) {
      return { line: i, error: null };
    }
    const word: string = text.split(/\s+/)[0].toLowerCase();
    const isOther: boolean = OTHER_HEADERS.some(
      (header: string): boolean => header === word,
    );
    return {
      line: i,
      error: {
        severity: "error",
        code: isOther ? "unsupported-diagram-type" : "missing-header",
        message: isOther
          ? `"${text.split(/\s+/)[0]}" is not a sequence diagram; only sequenceDiagram sources are supported.`
          : "The source has no sequenceDiagram header.",
        line: i + 1,
      },
    };
  }
  return {
    line: start,
    error: {
      severity: "error",
      code: "empty-source",
      message: "The source is empty.",
      line: start + 1,
    },
  };
}

/**
 * Parse Mermaid sequence source into the app model plus issues.
 * Errors (no header, another diagram type, broken frontmatter) return
 * `document: null`; everything else degrades to a warning and a usable model.
 */
export function parseMermaidSequence(source: string): SequenceParseResult {
  const issues: SequenceIssue[] = [];
  let text: string = source.replace(/^\uFEFF/, "");
  if (text.length > MAX_SOURCE_LENGTH) {
    text = text.slice(0, MAX_SOURCE_LENGTH);
    issue(
      issues,
      "warning",
      "source-truncated",
      `The source is longer than ${MAX_SOURCE_LENGTH} characters and was truncated.`,
      1,
    );
  }
  let lines: readonly string[] = text.split(/\r?\n/);
  if (lines.length > MAX_LINES) {
    lines = lines.slice(0, MAX_LINES);
    issue(
      issues,
      "warning",
      "source-truncated",
      `The source has more than ${MAX_LINES} lines and was truncated.`,
      MAX_LINES,
    );
  }

  const frontmatter: FrontmatterResult = readFrontmatter(lines);
  if (frontmatter.error !== null) {
    issues.push(frontmatter.error);
    return { document: null, issues };
  }

  const header: HeaderResult = readHeader(lines, frontmatter.next);
  if (header.error !== null) {
    issues.push(header.error);
    return { document: null, issues };
  }

  const participants: Map<string, MutableParticipant> = new Map<
    string,
    MutableParticipant
  >();
  const participantOrder: string[] = [];
  const containers: ContainerRecord[] = [];
  const blocks: MutableBlock[] = [];
  const blockMap: Map<string, MutableBlock> = new Map<string, MutableBlock>();
  const rects: MutableRect[] = [];
  const rectMap: Map<string, MutableRect> = new Map<string, MutableRect>();
  const events: SequenceEvent[] = [];
  let blockCounter: number = 0;
  let rectCounter: number = 0;
  let messageCounter: number = 0;
  let noteCounter: number = 0;
  let boxDepth: number = 0;
  let stopped: boolean = false;

  let title: string | null = frontmatter.title;
  let accTitle: string | null = null;
  let accDescr: string | null = null;
  let accDescrBlock: string[] | null = null;
  let autonumber: boolean = false;
  let numbering: boolean = false;
  let numberCounter: number = 1;
  let numberStep: number = 1;

  const currentBlockPath = (): readonly string[] =>
    containers
      .filter((container: ContainerRecord): boolean => container.type === "block")
      .map((container: ContainerRecord): string => container.id);

  const currentRectId = (): string | null => {
    for (let i: number = containers.length - 1; i >= 0; i -= 1) {
      if (containers[i].type === "rect") {
        return containers[i].id;
      }
    }
    return null;
  };

  const currentBlock = (): MutableBlock | null => {
    for (let i: number = containers.length - 1; i >= 0; i -= 1) {
      if (containers[i].type === "block") {
        return blockMap.get(containers[i].id) ?? null;
      }
    }
    return null;
  };

  const ensureParticipant = (
    id: string,
    line: number,
  ): MutableParticipant | null => {
    const existing: MutableParticipant | undefined = participants.get(id);
    if (existing !== undefined) {
      return existing;
    }
    if (participantOrder.length >= MAX_PARTICIPANTS) {
      issue(
        issues,
        "warning",
        "participant-limit",
        `More than ${MAX_PARTICIPANTS} participants; the rest of the source was ignored.`,
        line,
      );
      stopped = true;
      return null;
    }
    const created: MutableParticipant = {
      id,
      label: id,
      lines: normalizeLabel(id),
      kind: "participant",
      index: participantOrder.length,
      declared: false,
    };
    participants.set(id, created);
    participantOrder.push(id);
    return created;
  };

  const readParticipant = (statement: string, line: number): void => {
    const keyword: string = statement.split(/\s+/)[0].toLowerCase();
    const kind: SequenceParticipantKind =
      keyword === "actor" ? "actor" : "participant";
    const rest: string = statement.replace(/^(actor|participant)\b/i, "").trim();
    if (rest === "") {
      issue(
        issues,
        "warning",
        "empty-participant",
        `A ${kind} statement has no id.`,
        line,
      );
      return;
    }
    const asIndex: number = findWord(rest, "as");
    const id: string =
      asIndex === -1
        ? stripOuterQuotes(rest)
        : stripOuterQuotes(rest.slice(0, asIndex));
    const label: string =
      asIndex === -1 ? id : stripOuterQuotes(rest.slice(asIndex + 2));
    if (id === "") {
      issue(
        issues,
        "warning",
        "empty-participant",
        `A ${kind} statement has no id.`,
        line,
      );
      return;
    }
    const participant: MutableParticipant | null = ensureParticipant(id, line);
    if (participant === null) {
      return;
    }
    if (participant.declared) {
      issue(
        issues,
        "warning",
        "duplicate-participant",
        `"${id}" is declared more than once; the last declaration wins.`,
        line,
      );
    }
    participant.declared = true;
    participant.kind = kind;
    participant.label = label === "" ? id : label;
    participant.lines = normalizeLabel(participant.label);
  };

  const readMessage = (statement: string, arrow: ArrowMatch, line: number): void => {
    const from: string = stripOuterQuotes(statement.slice(0, arrow.index));
    let rest: string = statement.slice(arrow.index + arrow.op.length);
    if (/^[+-]/.test(rest.trim())) {
      issue(
        issues,
        "warning",
        "activation-shorthand-ignored",
        "Activation shorthand (+/-) is ignored.",
        line,
      );
      rest = rest.trim().slice(1);
    }
    const colon: number = findUnquoted(rest, 0, ":");
    const to: string = stripOuterQuotes(colon === -1 ? rest : rest.slice(0, colon));
    const label: string = colon === -1 ? "" : rest.slice(colon + 1).trim();
    if (from === "" || to === "") {
      issue(
        issues,
        "warning",
        "missing-message-endpoint",
        "A message is missing its sender or receiver.",
        line,
      );
      return;
    }
    if (!arrow.supported) {
      issue(
        issues,
        "warning",
        "unsupported-arrow",
        `The "${arrow.op}" arrow is drawn as a ${arrow.line} message.`,
        line,
      );
    }
    if (ensureParticipant(from, line) === null || ensureParticipant(to, line) === null) {
      return;
    }
    const number: number | null = numbering ? numberCounter : null;
    if (numbering) {
      numberCounter += numberStep;
    }
    events.push({
      kind: "message",
      index: events.length,
      sourceLine: line,
      blockPath: currentBlockPath(),
      rectId: currentRectId(),
      id: `m${messageCounter}`,
      from,
      to,
      line: arrow.line,
      arrow: arrow.arrow,
      label,
      lines: normalizeLabel(label),
      number,
    });
    messageCounter += 1;
  };

  const readNote = (statement: string, line: number): void => {
    const rest: string = statement.replace(/^note\b/i, "").trim();
    const placementMatch: RegExpMatchArray | null = rest.match(
      /^(over|left of|right of)\b\s*/i,
    );
    if (placementMatch === null) {
      issue(
        issues,
        "warning",
        "unsupported-note",
        'Only "Note over", "Note left of", and "Note right of" are supported.',
        line,
      );
      return;
    }
    const rawPlacement: string = placementMatch[1].toLowerCase();
    const body: string = rest.slice(placementMatch[0].length);
    const colon: number = findUnquoted(body, 0, ":");
    const idPart: string = colon === -1 ? body : body.slice(0, colon);
    const label: string = colon === -1 ? "" : body.slice(colon + 1).trim();
    const ids: readonly string[] = splitUnquoted(idPart, ",")
      .map((piece: string): string => stripOuterQuotes(piece))
      .filter((piece: string): boolean => piece !== "");
    if (ids.length === 0) {
      issue(
        issues,
        "warning",
        "empty-note",
        "A note names no participant.",
        line,
      );
      return;
    }

    let placement: SequenceNotePlacement =
      rawPlacement === "over"
        ? "over"
        : rawPlacement === "left of"
          ? "left"
          : "right";
    let participantsInNote: readonly string[] = ids;
    if (placement !== "over") {
      issue(
        issues,
        "warning",
        "note-side-fallback",
        `Note ${placement} of is drawn centred over its participant.`,
        line,
      );
      placement = "over";
      participantsInNote = [ids[0]];
    } else if (ids.length > 2) {
      issue(
        issues,
        "warning",
        "note-span-truncated",
        "A note spans at most two participants; the first and last are used.",
        line,
      );
      participantsInNote = [ids[0], ids[ids.length - 1]];
    }
    for (const id of participantsInNote) {
      if (ensureParticipant(id, line) === null) {
        return;
      }
    }
    events.push({
      kind: "note",
      index: events.length,
      sourceLine: line,
      blockPath: currentBlockPath(),
      rectId: currentRectId(),
      id: `n${noteCounter}`,
      placement,
      participants: participantsInNote,
      label,
      lines: normalizeLabel(label),
    });
    noteCounter += 1;
  };

  const openBlock = (kind: SequenceBlockKind, label: string, line: number): void => {
    if (containers.length >= MAX_NESTING) {
      issue(
        issues,
        "warning",
        "nesting-limit",
        `Blocks are nested more than ${MAX_NESTING} deep; the rest of the source was ignored.`,
        line,
      );
      stopped = true;
      return;
    }
    if (kind === "par" || kind === "critical" || kind === "break") {
      issue(
        issues,
        "warning",
        "generic-block",
        `The "${kind}" block is drawn as a generic frame.`,
        line,
      );
    }
    const parent: MutableBlock | null = currentBlock();
    const block: MutableBlock = {
      id: `b${blockCounter}`,
      kind,
      label,
      lines: normalizeLabel(label),
      depth: containers.filter(
        (container: ContainerRecord): boolean => container.type === "block",
      ).length,
      parentId: parent === null ? null : parent.id,
      startEvent: events.length,
      endEvent: -1,
      dividers: [],
    };
    blockCounter += 1;
    blocks.push(block);
    blockMap.set(block.id, block);
    containers.push({ type: "block", id: block.id });
    const event: SequenceBlockStartEvent = {
      kind: "block-start",
      index: events.length,
      sourceLine: line,
      blockPath: currentBlockPath(),
      rectId: currentRectId(),
      blockId: block.id,
      blockKind: kind,
      label,
      lines: block.lines,
    };
    events.push(event);
  };

  const openRect = (color: string | null, line: number): void => {
    if (containers.length >= MAX_NESTING) {
      issue(
        issues,
        "warning",
        "nesting-limit",
        `Blocks are nested more than ${MAX_NESTING} deep; the rest of the source was ignored.`,
        line,
      );
      stopped = true;
      return;
    }
    let parentId: string | null = null;
    let depth: number = 0;
    for (let i: number = containers.length - 1; i >= 0; i -= 1) {
      if (containers[i].type === "rect") {
        parentId = containers[i].id;
        break;
      }
    }
    for (const container of containers) {
      if (container.type === "rect") {
        depth += 1;
      }
    }
    const rect: MutableRect = {
      id: `r${rectCounter}`,
      color,
      depth,
      parentId,
      startEvent: events.length,
      endEvent: -1,
    };
    rectCounter += 1;
    rects.push(rect);
    rectMap.set(rect.id, rect);
    containers.push({ type: "rect", id: rect.id });
    events.push({
      kind: "rect-start",
      index: events.length,
      sourceLine: line,
      blockPath: currentBlockPath(),
      rectId: rect.id,
      color,
    });
  };

  const addDivider = (statement: string, line: number): void => {
    const keyword: string = statement.split(/\s+/)[0].toLowerCase();
    const expected: SequenceBlockKind =
      keyword === "else" ? "alt" : keyword === "and" ? "par" : "critical";
    const top: ContainerRecord | undefined = containers[containers.length - 1];
    const block: MutableBlock | null =
      top !== undefined && top.type === "block" ? blockMap.get(top.id) ?? null : null;
    if (block === null || block.kind !== expected) {
      issue(
        issues,
        "warning",
        "unexpected-divider",
        `"${keyword}" is only supported inside a "${expected}" block.`,
        line,
      );
      return;
    }
    const label: string = statement.replace(/^\w+\s*/, "").trim();
    const divider: SequenceBlockDivider = {
      id: `${block.id}-d${block.dividers.length}`,
      label,
      lines: normalizeLabel(label),
      eventIndex: events.length,
      sourceLine: line,
    };
    block.dividers.push(divider);
    events.push({
      kind: "block-divider",
      index: events.length,
      sourceLine: line,
      blockPath: currentBlockPath(),
      rectId: currentRectId(),
      blockId: block.id,
      label,
      lines: divider.lines,
    });
  };

  const closeContainer = (line: number): void => {
    const top: ContainerRecord | undefined = containers[containers.length - 1];
    if (top === undefined) {
      issue(
        issues,
        "warning",
        "unexpected-end",
        "Found end without an open block or rect.",
        line,
      );
      return;
    }
    if (top.type === "block") {
      const block: MutableBlock | undefined = blockMap.get(top.id);
      const eventIndex: number = events.length;
      events.push({
        kind: "block-end",
        index: eventIndex,
        sourceLine: line,
        blockPath: currentBlockPath(),
        rectId: currentRectId(),
        blockId: top.id,
      });
      if (block !== undefined) {
        block.endEvent = eventIndex;
      }
    } else {
      const rect: MutableRect | undefined = rectMap.get(top.id);
      const eventIndex: number = events.length;
      events.push({
        kind: "rect-end",
        index: eventIndex,
        sourceLine: line,
        blockPath: currentBlockPath(),
        rectId: top.id,
      });
      if (rect !== undefined) {
        rect.endEvent = eventIndex;
      }
    }
    containers.pop();
  };

  for (let i: number = header.line; i < lines.length; i += 1) {
    const lineNumber: number = i + 1;
    let raw: string = lines[i];
    if (i === header.line) {
      raw = raw.replace(/^\s*sequenceDiagram\b/i, "");
    }

    if (accDescrBlock !== null) {
      const withoutComment: string = stripComment(raw);
      const close: number = withoutComment.indexOf("}");
      if (close === -1) {
        accDescrBlock.push(withoutComment.trim());
        continue;
      }
      accDescrBlock.push(withoutComment.slice(0, close).trim());
      accDescr = accDescrBlock.filter((piece: string): boolean => piece !== "").join("\n");
      accDescrBlock = null;
      continue;
    }

    const withoutComment: string = stripComment(raw);
    const statement: string = withoutComment.trim();
    if (statement === "") {
      continue;
    }
    if (stopped) {
      break;
    }
    if (events.length >= MAX_EVENTS) {
      issue(
        issues,
        "warning",
        "event-limit",
        `More than ${MAX_EVENTS} events; the rest of the source was ignored.`,
        lineNumber,
      );
      stopped = true;
      break;
    }

    const titleMatch: RegExpMatchArray | null = statement.match(/^title(?:\s+(.*))?$/i);
    if (titleMatch !== null) {
      title = (titleMatch[1] ?? "").trim() === "" ? title : (titleMatch[1] ?? "").trim();
      continue;
    }
    const accTitleMatch: RegExpMatchArray | null = statement.match(
      /^accTitle\s*:\s*(.*)$/i,
    );
    if (accTitleMatch !== null) {
      accTitle = accTitleMatch[1].trim();
      continue;
    }
    const accDescrMatch: RegExpMatchArray | null = statement.match(
      /^accDescr\s*:\s*(.*)$/i,
    );
    if (accDescrMatch !== null) {
      accDescr = accDescrMatch[1].trim();
      continue;
    }
    const accDescrOpen: RegExpMatchArray | null = statement.match(
      /^accDescr\s*\{(.*)$/i,
    );
    if (accDescrOpen !== null) {
      const remainder: string = accDescrOpen[1];
      const close: number = remainder.indexOf("}");
      if (close === -1) {
        accDescrBlock = [remainder.trim()];
      } else {
        accDescr = [remainder.slice(0, close).trim()]
          .filter((piece: string): boolean => piece !== "")
          .join("\n");
      }
      continue;
    }
    if (/^autonumber(?:\s|$)/i.test(statement)) {
      const rest: string = statement.replace(/^autonumber\b/i, "").trim();
      if (rest.toLowerCase() === "off") {
        autonumber = false;
        numbering = false;
        continue;
      }
      const parts: readonly string[] = rest === "" ? [] : rest.split(/\s+/);
      const start: number = parts.length > 0 ? Number(parts[0]) : 1;
      const step: number = parts.length > 1 ? Number(parts[1]) : 1;
      autonumber = true;
      numbering = true;
      numberCounter = Number.isFinite(start) ? start : 1;
      numberStep = Number.isFinite(step) && step !== 0 ? step : 1;
      continue;
    }
    if (/^create(?:\s|$)/i.test(statement)) {
      issue(
        issues,
        "warning",
        "create-ignored",
        "create is ignored; the participant is placed in the header row.",
        lineNumber,
      );
      const rest: string = statement.replace(/^create\s+/i, "");
      if (/^(actor|participant)(?:\s|$)/i.test(rest)) {
        readParticipant(rest, lineNumber);
      }
      continue;
    }
    if (/^destroy(?:\s|$)/i.test(statement)) {
      issue(
        issues,
        "warning",
        "destroy-ignored",
        "destroy is ignored; lifelines run to the bottom of the diagram.",
        lineNumber,
      );
      continue;
    }
    if (/^(activate|deactivate)(?:\s|$)/i.test(statement)) {
      issue(
        issues,
        "warning",
        "activation-ignored",
        "Activation statements are ignored.",
        lineNumber,
      );
      continue;
    }
    if (/^box(?:\s|$)/i.test(statement)) {
      issue(
        issues,
        "warning",
        "box-ignored",
        "box grouping is ignored; its participants keep their order.",
        lineNumber,
      );
      boxDepth += 1;
      continue;
    }
    if (/^links?(?:\s|$)/i.test(statement)) {
      issue(
        issues,
        "warning",
        "link-ignored",
        "Participant links are ignored.",
        lineNumber,
      );
      continue;
    }
    if (/^(actor|participant)(?:\s|$)/i.test(statement)) {
      readParticipant(statement, lineNumber);
      continue;
    }
    if (/^note(?:\s|$)/i.test(statement)) {
      readNote(statement, lineNumber);
      continue;
    }
    if (/^rect(?:\s|$)/i.test(statement)) {
      openRect(statement.replace(/^rect\b/i, "").trim() || null, lineNumber);
      continue;
    }
    const blockMatch: RegExpMatchArray | null = statement.match(
      /^(alt|opt|loop|par|critical|break)(?:\s+(.*))?$/i,
    );
    if (blockMatch !== null) {
      const kind: SequenceBlockKind = blockMatch[1].toLowerCase() as SequenceBlockKind;
      openBlock(kind, (blockMatch[2] ?? "").trim(), lineNumber);
      continue;
    }
    if (/^(else|and|option)(?:\s|$)/i.test(statement)) {
      addDivider(statement, lineNumber);
      continue;
    }
    if (/^end\s*$/i.test(statement)) {
      if (boxDepth > 0) {
        boxDepth -= 1;
      } else {
        closeContainer(lineNumber);
      }
      continue;
    }
    const arrow: ArrowMatch | null = findArrow(statement);
    if (arrow !== null) {
      readMessage(statement, arrow, lineNumber);
      continue;
    }
    const keyword: string = statement.split(/\s+/)[0];
    issue(
      issues,
      "warning",
      "unsupported-statement",
      `"${keyword}" is not supported yet and was ignored.`,
      lineNumber,
    );
  }

  if (accDescrBlock !== null) {
    accDescr = accDescrBlock
      .filter((piece: string): boolean => piece !== "")
      .join("\n");
  }
  if (boxDepth > 0) {
    issue(
      issues,
      "warning",
      "unclosed-box",
      "A box was not closed with end.",
      lines.length,
    );
  }
  while (containers.length > 0) {
    const top: ContainerRecord = containers[containers.length - 1];
    issue(
      issues,
      "warning",
      "unclosed-container",
      `A ${top.type} was not closed with end.`,
      lines.length,
    );
    closeContainer(lines.length);
  }

  const sequenceParticipants: readonly SequenceParticipant[] = participantOrder.map(
    (id: string): SequenceParticipant => {
      const participant: MutableParticipant | undefined = participants.get(id);
      if (participant === undefined) {
        return {
          id,
          label: id,
          lines: normalizeLabel(id),
          kind: "participant",
          index: 0,
          declared: false,
        };
      }
      return {
        id: participant.id,
        label: participant.label,
        lines: participant.lines.length > 0 ? participant.lines : normalizeLabel(id),
        kind: participant.kind,
        index: participant.index,
        declared: participant.declared,
      };
    },
  );

  const sequenceBlocks: readonly SequenceBlock[] = blocks.map(
    (block: MutableBlock): SequenceBlock => ({
      id: block.id,
      kind: block.kind,
      label: block.label,
      lines: block.lines,
      depth: block.depth,
      parentId: block.parentId,
      startEvent: block.startEvent,
      endEvent: block.endEvent === -1 ? events.length - 1 : block.endEvent,
      dividers: block.dividers,
    }),
  );

  const sequenceRects: readonly SequenceRect[] = rects.map(
    (rect: MutableRect): SequenceRect => ({
      id: rect.id,
      color: rect.color,
      depth: rect.depth,
      parentId: rect.parentId,
      startEvent: rect.startEvent,
      endEvent: rect.endEvent === -1 ? events.length - 1 : rect.endEvent,
    }),
  );

  const document: SequenceDocument = {
    title,
    accTitle,
    accDescr,
    autonumber,
    participants: sequenceParticipants,
    events,
    blocks: sequenceBlocks,
    rects: sequenceRects,
  };
  return { document, issues };
}
