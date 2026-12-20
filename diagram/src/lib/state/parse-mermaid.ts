/**
 * A tolerant Mermaid `stateDiagram-v2` parser.
 *
 * It understands the subset the app renders: the v2 header (v1 is parsed with
 * a warning), frontmatter titles, aliases and descriptions, implicit states,
 * `[*]` start/end markers, labelled and unlabelled transitions, single-line
 * and block notes on either side, `<<choice>>`/`<<fork>>`/`<<join>>` pseudo
 * states, `direction`, and composite blocks (parsed, then flattened for the
 * layout with a warning). Styling, concurrency regions and unknown statements
 * degrade to warnings. It never throws on user source and bounds composite
 * nesting.
 */
import type {
  StateDirection,
  StateDocument,
  StateEndpoint,
  StateIssue,
  StateKind,
  StateMarker,
  StateMarkerKind,
  StateNode,
  StateNote,
  StateNoteSide,
  StateParseResult,
  StateTransition,
} from "./types";
import { normalizeLabel } from "../flowchart/text";

/** Deeper composite nesting is skipped with a warning instead of recursing. */
const MAX_COMPOSITE_DEPTH: number = 8;

const FRONTMATTER_DELIMITER: string = "---";

const STATE_HEADER_V2: RegExp = /^statediagram-v2\b/i;
const STATE_HEADER_V1: RegExp = /^statediagram\b/i;

const OTHER_DIAGRAM_HEADER: RegExp =
  /^(flowchart|graph|sequencediagram|classdiagram|erdiagram|journey|gantt|pie|mindmap|timeline|gitgraph|quadrantchart|block-beta|sankey-beta|xychart-beta|packet-beta|architecture-beta|kanban|radar-beta|treemap-beta)\b/i;

const STYLING_STATEMENT: RegExp =
  /^(classdef|class|style|cssclass|linkstyle|click)\b/i;

const DIRECTION_STATEMENT: RegExp = /^direction\s+(TB|TD|BT|LR|RL)\b/i;

const NOTE_STATEMENT: RegExp =
  /^note\s+(left|right)\s+of\s+(.+?)\s*(?::\s*(.*))?$/i;

const CONCURRENCY_SEPARATOR: RegExp = /^-{2,}\s*$/;

interface FrontmatterResult {
  readonly title: string | null;
  readonly next: number;
  readonly error: StateIssue | null;
}

interface HeaderResult {
  readonly next: number;
  readonly error: StateIssue | null;
  readonly v1: boolean;
}

interface MutableState {
  readonly id: string;
  readonly labelLines: string[];
  kind: StateKind;
  parentId: string | null;
}

interface PendingNote {
  readonly targets: readonly string[];
  readonly side: StateNoteSide;
  readonly line: number;
  readonly lines: string[];
}

function issue(
  list: StateIssue[],
  severity: StateIssue["severity"],
  code: string,
  message: string,
  line: number,
): void {
  list.push({ severity, code, message, line });
}

function unquote(raw: string): string {
  const trimmed: string = raw.trim();
  if (
    trimmed.length >= 2 &&
    trimmed.startsWith('"') &&
    trimmed.endsWith('"')
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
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
      title = unquote(match[1]);
    }
  }
  return { title, next: close + 1, error: null };
}

function readHeader(lines: readonly string[], from: number): HeaderResult {
  for (let i: number = from; i < lines.length; i += 1) {
    const text: string = lines[i].trim();
    if (text === "" || text.startsWith("%%")) {
      continue;
    }
    if (STATE_HEADER_V2.test(text)) {
      return { next: i + 1, error: null, v1: false };
    }
    if (STATE_HEADER_V1.test(text)) {
      return { next: i + 1, error: null, v1: true };
    }
    if (OTHER_DIAGRAM_HEADER.test(text)) {
      return {
        next: i + 1,
        v1: false,
        error: {
          severity: "error",
          code: "unsupported-diagram-type",
          message: `"${text.split(/\s+/)[0]}" is not a state diagram; only stateDiagram and stateDiagram-v2 sources are supported.`,
          line: i + 1,
        },
      };
    }
    return {
      next: i + 1,
      v1: false,
      error: {
        severity: "error",
        code: "missing-header",
        message: "The source has no stateDiagram-v2 header.",
        line: i + 1,
      },
    };
  }
  return {
    next: lines.length,
    v1: false,
    error: {
      severity: "error",
      code: "empty-source",
      message: "The source is empty.",
      line: lines.length,
    },
  };
}

/** Index of the first Mermaid transition arrow outside quotes, or -1. */
function findArrow(text: string): { readonly index: number; readonly length: number } | null {
  let quoted: boolean = false;
  for (let i: number = 0; i < text.length; i += 1) {
    const char: string = text[i];
    if (char === '"' && text[i - 1] !== "\\") {
      quoted = !quoted;
      continue;
    }
    if (quoted) {
      continue;
    }
    if (text.startsWith("-->", i)) {
      return { index: i, length: 3 };
    }
    if (text.startsWith("->", i)) {
      return { index: i, length: 2 };
    }
  }
  return null;
}

/** Index of the first colon outside quotes, or -1. */
function findColon(text: string): number {
  let quoted: boolean = false;
  for (let i: number = 0; i < text.length; i += 1) {
    const char: string = text[i];
    if (char === '"' && text[i - 1] !== "\\") {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === ":") {
      return i;
    }
  }
  return -1;
}

function kindOf(raw: string): StateKind | null {
  const value: string = raw.trim().toLowerCase();
  if (value === "choice") {
    return "choice";
  }
  if (value === "fork") {
    return "fork";
  }
  if (value === "join") {
    return "join";
  }
  return null;
}

function toDirection(raw: string): StateDirection {
  const value: string = raw.trim().toUpperCase();
  if (value === "TD") {
    return "TD";
  }
  if (value === "BT") {
    return "BT";
  }
  if (value === "LR") {
    return "LR";
  }
  if (value === "RL") {
    return "RL";
  }
  return "TB";
}

/**
 * Parse Mermaid state source into the app model plus issues.
 * Errors (missing header, another diagram type, broken frontmatter, empty
 * source) return `document: null`; everything else degrades to a warning and
 * a usable state machine.
 */
export function parseMermaidState(source: string): StateParseResult {
  const issues: StateIssue[] = [];
  const lines: readonly string[] = source
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);

  const frontmatter: FrontmatterResult = readFrontmatter(lines);
  if (frontmatter.error !== null) {
    return { document: null, issues: [frontmatter.error] };
  }

  const header: HeaderResult = readHeader(lines, frontmatter.next);
  if (header.error !== null) {
    return { document: null, issues: [header.error] };
  }
  if (header.v1) {
    issue(
      issues,
      "warning",
      "state-diagram-v1",
      "State diagram v1 syntax is parsed with the stateDiagram-v2 rules.",
      header.next,
    );
  }

  const states: Map<string, MutableState> = new Map<string, MutableState>();
  const stateOrder: string[] = [];
  const markerMap: Map<string, StateMarker> = new Map<string, StateMarker>();
  const markerOrder: StateMarker[] = [];
  const transitions: StateTransition[] = [];
  const notes: StateNote[] = [];
  const scopeStack: string[] = [];
  let direction: StateDirection = "TB";
  let pendingNote: PendingNote | null = null;
  let skipDepth: number = 0;
  let compositeWarned: boolean = false;

  const currentScope = (): string | null =>
    scopeStack.length > 0 ? scopeStack[scopeStack.length - 1] : null;

  const noteState = (rawId: string): MutableState => {
    const id: string = unquote(rawId);
    const existing: MutableState | undefined = states.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const created: MutableState = {
      id,
      labelLines: [],
      kind: "state",
      parentId: currentScope(),
    };
    states.set(id, created);
    stateOrder.push(id);
    return created;
  };

  const markerEndpoint = (kind: StateMarkerKind): StateEndpoint => {
    const scopeId: string | null = currentScope();
    const id: string = scopeId === null ? kind : `${kind}:${scopeId}`;
    if (!markerMap.has(id)) {
      const marker: StateMarker = { id, kind, scopeId };
      markerMap.set(id, marker);
      markerOrder.push(marker);
    }
    return kind === "start" ? { kind: "start", id } : { kind: "end", id };
  };

  const stripStyle = (raw: string, line: number): string => {
    const match: RegExpMatchArray | null = raw.match(/:::[\w-]+\s*$/);
    if (match === null) {
      return raw;
    }
    issue(
      issues,
      "warning",
      "unsupported-styling",
      "State styling is not supported; the diagram uses the app's tokens.",
      line,
    );
    return raw.slice(0, match.index).trim();
  };

  const addNote = (
    target: string,
    side: StateNoteSide,
    textLines: readonly string[],
    line: number,
  ): void => {
    const targetId: string = stripStyle(unquote(target), line);
    if (targetId === "" || targetId === "[*]") {
      issue(
        issues,
        "warning",
        "invalid-note-target",
        "A note target must be a named state; the note is skipped.",
        line,
      );
      return;
    }
    noteState(targetId);
    notes.push({
      id: `note:${notes.length}`,
      targetId,
      side,
      lines: textLines,
      line,
    });
  };

  const flushPendingNote = (terminated: boolean): void => {
    if (pendingNote === null) {
      return;
    }
    if (!terminated) {
      issue(
        issues,
        "warning",
        "unterminated-note",
        "The note block has no closing end note; it ends at the end of the source.",
        pendingNote.line,
      );
    }
    const textLines: readonly string[] = pendingNote.lines.flatMap(
      (raw: string): readonly string[] => normalizeLabel(raw),
    );
    for (const target of pendingNote.targets) {
      addNote(target, pendingNote.side, textLines, pendingNote.line);
    }
    pendingNote = null;
  };

  const endpointOf = (
    raw: string,
    position: "from" | "to",
    line: number,
  ): StateEndpoint | null => {
    let token: string = stripStyle(raw.trim(), line);
    if (token === "[*]") {
      return markerEndpoint(position === "from" ? "start" : "end");
    }
    if (token.includes("&")) {
      issue(
        issues,
        "warning",
        "unsupported-concurrency",
        "Concurrent targets are not supported; only the first target is kept.",
        line,
      );
      token = token.split("&")[0].trim();
    }
    token = unquote(token);
    if (token === "" || token.includes("{") || token.includes("}")) {
      issue(
        issues,
        "warning",
        "malformed-transition",
        "The transition endpoint could not be read; the transition is skipped.",
        line,
      );
      return null;
    }
    noteState(token);
    return { kind: "state", id: token };
  };

  const descriptionOf = (
    id: string,
    description: string,
    line: number,
  ): void => {
    const cleanId: string = unquote(stripStyle(id.trim(), line));
    if (cleanId === "" || cleanId === "[*]") {
      return;
    }
    const state: MutableState = noteState(cleanId);
    if (description.trim() === "") {
      return;
    }
    state.labelLines.push(...normalizeLabel(description));
  };

  for (let index: number = header.next; index < lines.length; index += 1) {
    const lineNumber: number = index + 1;
    const text: string = lines[index].trim();

    if (skipDepth > 0) {
      if (/^state\b.*\{\s*$/i.test(text)) {
        skipDepth += 1;
      } else if (/^\}\s*$/.test(text)) {
        skipDepth -= 1;
      }
      continue;
    }

    if (pendingNote !== null) {
      if (/^end\s+note\b/i.test(text)) {
        flushPendingNote(true);
      } else if (text !== "" && !text.startsWith("%%")) {
        pendingNote.lines.push(text);
      }
      continue;
    }

    if (text === "" || text.startsWith("%%")) {
      continue;
    }

    if (/^end\s+note\b/i.test(text)) {
      issue(
        issues,
        "warning",
        "malformed-note",
        "end note appears without an open note block.",
        lineNumber,
      );
      continue;
    }

    if (/^note\b/i.test(text)) {
      const match: RegExpMatchArray | null = text.match(NOTE_STATEMENT);
      if (match === null) {
        issue(
          issues,
          "warning",
          "malformed-note",
          "The note could not be read; expected note left|right of State [: text].",
          lineNumber,
        );
        continue;
      }
      const side: StateNoteSide = match[1].toLowerCase() === "left" ? "left" : "right";
      const targets: readonly string[] = match[2]
        .split(",")
        .map((target: string): string => target.trim())
        .filter((target: string): boolean => target !== "");
      const inline: string | undefined = match[3];
      if (inline !== undefined) {
        for (const target of targets) {
          addNote(target, side, normalizeLabel(inline), lineNumber);
        }
      } else {
        pendingNote = { targets, side, line: lineNumber, lines: [] };
      }
      continue;
    }

    if (/^state\b/i.test(text)) {
      const rest: string = text.replace(/^state\b/i, "").trim();
      const alias: RegExpMatchArray | null = rest.match(
        /^"((?:[^"\\]|\\.)*)"\s+as\s+(.+?)\s*(?:<<\s*([^>]+?)\s*>>)?$/,
      );
      if (alias !== null) {
        const state: MutableState = noteState(alias[2]);
        state.labelLines.push(
          ...normalizeLabel(alias[1].replace(/\\"/g, '"')),
        );
        if (alias[3] !== undefined) {
          const kind: StateKind | null = kindOf(alias[3]);
          if (kind !== null) {
            state.kind = kind;
          } else {
            issue(
              issues,
              "warning",
              "unsupported-pseudo-state",
              `The <<${alias[3].trim()}>> pseudo state is not supported; it is drawn as a state.`,
              lineNumber,
            );
          }
        }
        continue;
      }
      const pseudo: RegExpMatchArray | null = rest.match(
        /^(\S+)\s*<<\s*([^>]+?)\s*>>$/,
      );
      if (pseudo !== null) {
        const state: MutableState = noteState(pseudo[1]);
        const kind: StateKind | null = kindOf(pseudo[2]);
        if (kind !== null) {
          state.kind = kind;
        } else {
          issue(
            issues,
            "warning",
            "unsupported-pseudo-state",
            `The <<${pseudo[2].trim()}>> pseudo state is not supported; it is drawn as a state.`,
            lineNumber,
          );
        }
        continue;
      }
      const composite: RegExpMatchArray | null = rest.match(
        /^([^\s{}"]+)\s*\{\s*$/,
      );
      if (composite !== null) {
        const state: MutableState = noteState(composite[1]);
        state.kind = "composite";
        if (!compositeWarned) {
          compositeWarned = true;
          issue(
            issues,
            "warning",
            "composite-flattened",
            "Composite states are parsed but laid out flat; their children share the root graph.",
            lineNumber,
          );
        }
        if (scopeStack.length >= MAX_COMPOSITE_DEPTH) {
          issue(
            issues,
            "warning",
            "max-composite-depth",
            `Composite nesting deeper than ${MAX_COMPOSITE_DEPTH} levels is skipped.`,
            lineNumber,
          );
          skipDepth = 1;
        } else {
          scopeStack.push(state.id);
        }
        continue;
      }
      const described: RegExpMatchArray | null = rest.match(
        /^([^:{}]+?)\s*:\s*(.*)$/,
      );
      if (described !== null) {
        descriptionOf(described[1], described[2], lineNumber);
        continue;
      }
      const plain: RegExpMatchArray | null = rest.match(/^([^\s{}]+)\s*$/);
      if (plain !== null) {
        noteState(plain[1]);
        continue;
      }
      issue(
        issues,
        "warning",
        "malformed-state",
        "The state declaration could not be read.",
        lineNumber,
      );
      continue;
    }

    if (text === "}") {
      if (scopeStack.length > 0) {
        scopeStack.pop();
      } else {
        issue(
          issues,
          "warning",
          "unexpected-close",
          "A closing brace appears without an open composite state.",
          lineNumber,
        );
      }
      continue;
    }

    const directionMatch: RegExpMatchArray | null = text.match(
      DIRECTION_STATEMENT,
    );
    if (directionMatch !== null) {
      const value: StateDirection = toDirection(directionMatch[1]);
      if (scopeStack.length === 0) {
        direction = value;
      } else {
        issue(
          issues,
          "warning",
          "composite-direction",
          "Direction inside a composite is not supported; the diagram keeps its root direction.",
          lineNumber,
        );
      }
      continue;
    }
    if (/^direction\b/i.test(text)) {
      issue(
        issues,
        "warning",
        "malformed-direction",
        "The direction statement could not be read; expected direction TB, TD, BT, LR or RL.",
        lineNumber,
      );
      continue;
    }

    if (STYLING_STATEMENT.test(text)) {
      issue(
        issues,
        "warning",
        "unsupported-styling",
        "Styling statements are not supported; the diagram uses the app's tokens.",
        lineNumber,
      );
      continue;
    }

    if (CONCURRENCY_SEPARATOR.test(text)) {
      issue(
        issues,
        "warning",
        "unsupported-concurrency",
        "Concurrent regions inside a composite state are not supported; the separator is ignored.",
        lineNumber,
      );
      continue;
    }

    if (/^acc(title|descr)\s*:/i.test(text)) {
      continue;
    }

    const arrow: { readonly index: number; readonly length: number } | null =
      findArrow(text);
    const colon: number = findColon(text);
    if (arrow !== null && (colon === -1 || arrow.index < colon)) {
      const left: string = text.slice(0, arrow.index);
      const right: string = text.slice(arrow.index + arrow.length);
      const labelColon: number = findColon(right);
      const target: string = (
        labelColon === -1 ? right : right.slice(0, labelColon)
      ).trim();
      const labelRaw: string =
        labelColon === -1 ? "" : right.slice(labelColon + 1).trim();
      const from: StateEndpoint | null = endpointOf(left, "from", lineNumber);
      const to: StateEndpoint | null = endpointOf(target, "to", lineNumber);
      if (from !== null && to !== null) {
        const label: string | null = labelRaw === "" ? null : labelRaw;
        transitions.push({
          id: `t${transitions.length}`,
          from,
          to,
          label,
          lines: label === null ? [] : normalizeLabel(label),
          line: lineNumber,
        });
      }
      continue;
    }

    if (colon > 0) {
      const id: string = text.slice(0, colon).trim();
      const description: string = text.slice(colon + 1).trim();
      descriptionOf(id, description, lineNumber);
      continue;
    }

    if (/^(?![:[\]%])[^\s{}"]+$/.test(text)) {
      noteState(text);
      continue;
    }

    issue(
      issues,
      "warning",
      "malformed-line",
      "This line could not be read as a state statement; it is ignored.",
      lineNumber,
    );
  }

  if (pendingNote !== null) {
    flushPendingNote(false);
  }
  if (scopeStack.length > 0) {
    issue(
      issues,
      "warning",
      "unclosed-composite",
      "A composite state is never closed; it ends at the end of the source.",
      lines.length,
    );
  }

  const stateNodes: readonly StateNode[] = stateOrder.map(
    (id: string): StateNode => {
      const state: MutableState | undefined = states.get(id);
      const labelLines: readonly string[] =
        state !== undefined && state.labelLines.length > 0
          ? state.labelLines
          : [id];
      return {
        id,
        label: labelLines.join(" "),
        lines: labelLines,
        kind: state?.kind ?? "state",
        parentId: state?.parentId ?? null,
      };
    },
  );

  const document: StateDocument = {
    direction,
    title: frontmatter.title,
    states: stateNodes,
    markers: markerOrder,
    transitions,
    notes,
  };
  return { document, issues };
}
