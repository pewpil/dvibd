/**
 * A tolerant Mermaid `architecture-beta` parser.
 *
 * It understands the Mermaid 12.4.1 architecture grammar (the
 * `architecture-beta` header, frontmatter and `title` statements, groups,
 * services, junctions, parent groups, icons, `[titles]`, ported edges with
 * `{group}` modifiers, arrow variants, and `align row|column` hints) and
 * degrades every unknown construct to a warning with a safe fallback. It never
 * throws on user source.
 */
import type {
  ArchitectureAlign,
  ArchitectureAlignDirection,
  ArchitectureDocument,
  ArchitectureEdge,
  ArchitectureEndpoint,
  ArchitectureGroup,
  ArchitectureIssue,
  ArchitectureJunction,
  ArchitectureParseResult,
  ArchitectureService,
  ArchitectureSide,
} from "./types";
import { normalizeArchitectureTitle } from "./text";

const ID_PATTERN: RegExp = /^[A-Za-z0-9_][A-Za-z0-9_-]*/;
const HEADER: RegExp = /^architecture(?:-beta)?\b/i;
const FRONTMATTER_DELIMITER: string = "---";

/** Bounds a hostile source. The reader already caps files at 1 MiB. */
const MAX_SOURCE_LENGTH: number = 1_000_000;
const MAX_ENTITIES: number = 1000;
const MAX_EDGES: number = 2000;
const MAX_ALIGN_MEMBERS: number = 200;

const KNOWN_ICONS: ReadonlySet<string> = new Set<string>([
  "cloud",
  "database",
  "disk",
  "internet",
  "server",
]);

const OTHER_HEADERS: readonly string[] = [
  "sequencediagram",
  "statediagram",
  "statediagram-v2",
  "erdiagram",
  "classdiagram",
  "flowchart",
  "graph",
  "gantt",
  "pie",
  "journey",
  "mindmap",
  "timeline",
  "quadrantchart",
  "gitgraph",
  "block-beta",
  "sankey-beta",
  "xychart-beta",
  "packet-beta",
  "kanban",
  "radar-beta",
  "treemap-beta",
];

interface IdRead {
  readonly value: string;
  readonly next: number;
}

interface BracketRead {
  readonly value: string;
  readonly next: number;
  readonly terminated: boolean;
}

interface IconRead {
  readonly value: string | null;
  readonly next: number;
  readonly terminated: boolean;
}

interface SideRead {
  readonly side: ArchitectureSide | null;
  readonly next: number;
}

interface GroupModifierRead {
  readonly group: boolean;
  readonly next: number;
}

interface EndpointRead {
  readonly id: string;
  readonly side: ArchitectureSide | null;
  readonly group: boolean;
  readonly next: number;
}

interface ArrowRead {
  readonly startArrow: boolean;
  readonly endArrow: boolean;
  readonly label: string | null;
  readonly next: number;
}

interface DeclarationRead {
  readonly id: string;
  readonly icon: string | null;
  readonly title: string | null;
  readonly parentId: string | null;
  readonly next: number;
}

interface RawEntity {
  readonly id: string;
  readonly kind: "group" | "service" | "junction";
  readonly title: string;
  readonly icon: string | null;
  parentId: string | null;
  readonly line: number;
}

interface RawEdge {
  readonly id: string;
  readonly fromId: string;
  readonly fromSide: ArchitectureSide | null;
  readonly fromGroup: boolean;
  readonly toId: string;
  readonly toSide: ArchitectureSide | null;
  readonly toGroup: boolean;
  readonly startArrow: boolean;
  readonly endArrow: boolean;
  readonly label: string | null;
  readonly line: number;
}

interface FrontmatterRead {
  readonly title: string | null;
  readonly next: number;
  readonly error: ArchitectureIssue | null;
}

interface HeaderRead {
  readonly index: number;
  readonly error: ArchitectureIssue | null;
}

function issue(
  issues: ArchitectureIssue[],
  severity: "error" | "warning",
  code: string,
  message: string,
  line: number,
): void {
  issues.push({ severity, code, message, line });
}

function skipSpaces(input: string, index: number): number {
  let i: number = index;
  while (i < input.length && (input[i] === " " || input[i] === "\t")) {
    i += 1;
  }
  return i;
}

function keywordAt(input: string, index: number, word: string): boolean {
  const slice: string = input.slice(index, index + word.length);
  if (slice.toLowerCase() !== word.toLowerCase()) {
    return false;
  }
  const after: string = input[index + word.length] ?? "";
  return after === "" || after === " " || after === "\t";
}

function unquote(raw: string): string {
  const trimmed: string = raw.trim();
  if (trimmed.length >= 2) {
    const first: string = trimmed[0];
    const last: string = trimmed[trimmed.length - 1];
    if ((first === '"' || first === "'") && first === last) {
      return trimmed.slice(1, -1).replace(/\\(["'\\])/g, "$1");
    }
  }
  return trimmed;
}

function readId(input: string, index: number): IdRead | null {
  const match: RegExpMatchArray | null = input.slice(index).match(ID_PATTERN);
  if (match === null) {
    return null;
  }
  return { value: match[0], next: index + match[0].length };
}

function readBracket(input: string, index: number): BracketRead {
  let value: string = "";
  let quote: string | null = null;
  let i: number = index + 1;
  while (i < input.length) {
    const char: string = input[i];
    if (quote !== null) {
      if (char === "\\" && i + 1 < input.length) {
        value += char + input[i + 1];
        i += 2;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      value += char;
      i += 1;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      value += char;
      i += 1;
      continue;
    }
    if (char === "]") {
      return { value: unquote(value), next: i + 1, terminated: true };
    }
    value += char;
    i += 1;
  }
  return { value: unquote(value), next: input.length, terminated: false };
}

function readIcon(input: string, index: number): IconRead {
  let quote: string | null = null;
  let i: number = index + 1;
  const start: number = i;
  while (i < input.length) {
    const char: string = input[i];
    if (quote !== null) {
      if (char === "\\" && i + 1 < input.length) {
        i += 2;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      i += 1;
      continue;
    }
    if (char === ")") {
      const raw: string = unquote(input.slice(start, i));
      return { value: raw === "" ? null : raw, next: i + 1, terminated: true };
    }
    i += 1;
  }
  const raw: string = unquote(input.slice(start));
  return { value: raw === "" ? null : raw, next: input.length, terminated: false };
}

function sideOf(raw: string): ArchitectureSide | null {
  const upper: string = raw.toUpperCase();
  if (upper === "T" || upper === "B" || upper === "L" || upper === "R") {
    return upper;
  }
  return null;
}

function readSide(
  input: string,
  index: number,
  line: number,
  issues: ArchitectureIssue[],
): SideRead {
  const valueIndex: number = skipSpaces(input, index + 1);
  const side: ArchitectureSide | null = sideOf(input[valueIndex] ?? "");
  if (side !== null) {
    return { side, next: valueIndex + 1 };
  }
  issue(
    issues,
    "warning",
    "invalid-port",
    `Expected a port side T, B, L, or R after ":", found "${input[valueIndex] ?? ""}".`,
    line,
  );
  return { side: null, next: Math.min(input.length, valueIndex + 1) };
}

function readGroupModifier(input: string, index: number): GroupModifierRead {
  const match: RegExpMatchArray | null = input
    .slice(index)
    .match(/^\{\s*group\s*\}/i);
  if (match !== null) {
    return { group: true, next: index + match[0].length };
  }
  return { group: false, next: index + 1 };
}

function readEndpoint(
  input: string,
  index: number,
  line: number,
  issues: ArchitectureIssue[],
  allowLeading: boolean,
): EndpointRead | null {
  let i: number = skipSpaces(input, index);
  let side: ArchitectureSide | null = null;
  let group: boolean = false;

  const readTokens = (allowBarePort: boolean): void => {
    for (;;) {
      i = skipSpaces(input, i);
      if (input[i] === ":") {
        const read: SideRead = readSide(input, i, line, issues);
        side = read.side ?? side;
        i = read.next;
        continue;
      }
      if (input[i] === "{") {
        const read: GroupModifierRead = readGroupModifier(input, i);
        if (!read.group) {
          issue(
            issues,
            "warning",
            "invalid-group-modifier",
            'Expected "{group}".',
            line,
          );
        }
        group = group || read.group;
        i = read.next;
        continue;
      }
      // Mermaid writes the target port as "L:b": a bare side letter and a colon.
      // Only the target side may lead, because "b:B" is the id "b" with port B.
      const portMatch: RegExpMatchArray | null = allowBarePort
        ? input.slice(i).match(/^([TBLR])\s*:/i)
        : null;
      if (portMatch !== null) {
        side = sideOf(portMatch[1]) ?? side;
        i += portMatch[0].length;
        continue;
      }
      return;
    }
  };

  readTokens(allowLeading);
  const id: IdRead | null = readId(input, i);
  if (id === null) {
    return null;
  }
  i = id.next;
  readTokens(false);
  return { id: id.value, side, group, next: i };
}

function readArrow(input: string, index: number, line: number, issues: ArchitectureIssue[]): ArrowRead | null {
  let i: number = skipSpaces(input, index);
  let startArrow: boolean = false;
  if (input[i] === "<") {
    startArrow = true;
    i += 1;
  }
  let label: string | null = null;
  if (input[i] === "-" && input[i + 1] === "-") {
    i += 2;
  } else if (input[i] === "-") {
    const bracketStart: number = skipSpaces(input, i + 1);
    if (input[bracketStart] !== "[") {
      return null;
    }
    const bracket: BracketRead = readBracket(input, bracketStart);
    if (!bracket.terminated) {
      issue(
        issues,
        "warning",
        "unterminated-edge-label",
        "The edge label has no closing bracket.",
        line,
      );
    }
    label = normalizeArchitectureTitle(bracket.value);
    i = skipSpaces(input, bracket.next);
    if (input[i] !== "-") {
      return null;
    }
    i += 1;
  } else {
    return null;
  }
  let endArrow: boolean = false;
  if (input[i] === ">") {
    endArrow = true;
    i += 1;
  }
  return { startArrow, endArrow, label, next: i };
}

function readDeclaration(
  input: string,
  index: number,
  line: number,
  issues: ArchitectureIssue[],
  allowIcon: boolean,
  allowTitle: boolean,
): DeclarationRead | null {
  let i: number = skipSpaces(input, index);
  const id: IdRead | null = readId(input, i);
  if (id === null) {
    issue(issues, "warning", "missing-id", "A declaration has no id.", line);
    return null;
  }
  i = skipSpaces(input, id.next);

  let icon: string | null = null;
  if (allowIcon && input[i] === "(") {
    const read: IconRead = readIcon(input, i);
    icon = read.value;
    if (!read.terminated) {
      issue(
        issues,
        "warning",
        "unterminated-icon",
        "The icon name has no closing parenthesis.",
        line,
      );
    }
    i = skipSpaces(input, read.next);
  }

  let title: string | null = null;
  if (allowTitle && input[i] === "[") {
    const read: BracketRead = readBracket(input, i);
    if (!read.terminated) {
      issue(
        issues,
        "warning",
        "unterminated-title",
        "The title has no closing bracket; the rest of the line is used as text.",
        line,
      );
    }
    title = normalizeArchitectureTitle(read.value);
    i = skipSpaces(input, read.next);
  }

  let parentId: string | null = null;
  if (keywordAt(input, i, "in")) {
    i = skipSpaces(input, i + 2);
    const parent: IdRead | null = readId(input, i);
    if (parent === null) {
      issue(
        issues,
        "warning",
        "missing-parent-id",
        'The "in" keyword has no group id after it.',
        line,
      );
    } else {
      parentId = parent.value;
      i = skipSpaces(input, parent.next);
    }
  }

  if (i < input.length) {
    issue(
      issues,
      "warning",
      "trailing-content",
      `Ignored "${input.slice(i).trim()}".`,
      line,
    );
  }
  return { id: id.value, icon, title, parentId, next: i };
}

function stripComment(line: string): string {
  let quote: string | null = null;
  let depth: number = 0;
  for (let i: number = 0; i < line.length; i += 1) {
    const char: string = line[i];
    if (quote !== null) {
      if (char === "\\") {
        i += 1;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "[") {
      depth += 1;
      continue;
    }
    if (char === "]") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && char === "%" && line[i + 1] === "%") {
      return line.slice(0, i);
    }
  }
  return line;
}

function readFrontmatter(lines: readonly string[]): FrontmatterRead {
  const first: number = lines.findIndex((line: string): boolean => line.trim() !== "");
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
    const match: RegExpMatchArray | null = lines[i].match(/^\s*title\s*:\s*(.*)$/);
    if (match !== null) {
      title = unquote(match[1]);
    }
  }
  return { title, next: close + 1, error: null };
}

function readHeader(lines: readonly string[], start: number): HeaderRead {
  for (let i: number = start; i < lines.length; i += 1) {
    const text: string = stripComment(lines[i]).trim();
    if (text === "") {
      continue;
    }
    if (HEADER.test(text)) {
      return { index: i, error: null };
    }
    const word: string = text.split(/\s+/)[0].toLowerCase();
    const isOther: boolean = OTHER_HEADERS.some(
      (header: string): boolean => header.toLowerCase() === word,
    );
    return {
      index: i,
      error: {
        severity: "error",
        code: isOther ? "unsupported-diagram-type" : "missing-header",
        message: isOther
          ? `"${text.split(/\s+/)[0]}" is not an architecture diagram; only architecture-beta sources are supported.`
          : "The source has no architecture-beta header.",
        line: i + 1,
      },
    };
  }
  return {
    index: start,
    error: {
      severity: "error",
      code: "empty-source",
      message: "The source is empty.",
      line: start + 1,
    },
  };
}

/**
 * Parse Mermaid architecture source into the app model plus issues.
 * Errors (no header, another diagram type, broken frontmatter, a source over
 * the caps) return `document: null`; everything else degrades to a warning and
 * a usable diagram.
 */
export function parseMermaidArchitecture(source: string): ArchitectureParseResult {
  const issues: ArchitectureIssue[] = [];

  if (source.length > MAX_SOURCE_LENGTH) {
    issue(
      issues,
      "error",
      "source-too-large",
      `The source is ${source.length} characters; the architecture reader accepts at most ${MAX_SOURCE_LENGTH}.`,
      1,
    );
    return { document: null, issues };
  }

  const lines: readonly string[] = source.replace(/^\uFEFF/, "").split(/\r?\n/);

  const frontmatter: FrontmatterRead = readFrontmatter(lines);
  if (frontmatter.error !== null) {
    issues.push(frontmatter.error);
    return { document: null, issues };
  }

  const header: HeaderRead = readHeader(lines, frontmatter.next);
  if (header.error !== null) {
    issues.push(header.error);
    return { document: null, issues };
  }

  const registry: Map<string, RawEntity> = new Map<string, RawEntity>();
  const entities: RawEntity[] = [];
  const rawEdges: RawEdge[] = [];
  const aligns: ArchitectureAlign[] = [];
  let documentTitle: string | null = null;
  let accessibilityTitle: string | null = null;
  let accessibilityDescription: string | null = null;
  let edgeCounter: number = 0;
  let stopped: boolean = false;
  let entityCapReported: boolean = false;
  let edgeCapReported: boolean = false;

  const addEntity = (
    kind: "group" | "service" | "junction",
    id: string,
    title: string | null,
    icon: string | null,
    parentId: string | null,
    line: number,
  ): void => {
    const existing: RawEntity | undefined = registry.get(id);
    if (existing !== undefined) {
      issue(
        issues,
        "warning",
        "duplicate-id",
        `"${id}" is already declared as a ${existing.kind}; the first declaration wins.`,
        line,
      );
      return;
    }
    if (entities.length >= MAX_ENTITIES) {
      if (!entityCapReported) {
        entityCapReported = true;
        issue(
          issues,
          "error",
          "too-many-elements",
          `The diagram declares more than ${MAX_ENTITIES} groups, services, and junctions.`,
          line,
        );
      }
      stopped = true;
      return;
    }
    const entity: RawEntity = {
      id,
      kind,
      title: title !== null && title !== "" ? title : id,
      icon,
      parentId,
      line,
    };
    registry.set(id, entity);
    entities.push(entity);
    if (icon !== null && !KNOWN_ICONS.has(icon.toLowerCase())) {
      issue(
        issues,
        "warning",
        "unknown-icon",
        `The icon "${icon}" is not one of cloud, database, disk, internet, or server; it is drawn as an unknown icon.`,
        line,
      );
    }
  };

  const parseDeclaration = (
    statement: string,
    line: number,
    kind: "group" | "service" | "junction",
    keyword: string,
  ): void => {
    const read: DeclarationRead | null = readDeclaration(
      statement,
      keyword.length,
      line,
      issues,
      kind !== "junction",
      kind !== "junction",
    );
    if (read === null) {
      return;
    }
    addEntity(kind, read.id, read.title, read.icon, read.parentId, line);
  };

  const parseEdge = (statement: string, line: number): boolean => {
    const from: EndpointRead | null = readEndpoint(
      statement,
      0,
      line,
      issues,
      false,
    );
    if (from === null) {
      return false;
    }
    const arrow: ArrowRead | null = readArrow(statement, from.next, line, issues);
    if (arrow === null) {
      return false;
    }
    const to: EndpointRead | null = readEndpoint(
      statement,
      arrow.next,
      line,
      issues,
      true,
    );
    if (to === null) {
      issue(
        issues,
        "warning",
        "missing-edge-target",
        "An edge has no target node.",
        line,
      );
      return true;
    }
    const rest: string = statement.slice(to.next).trim();
    if (rest !== "") {
      issue(issues, "warning", "trailing-content", `Ignored "${rest}".`, line);
    }
    if (from.side === null || to.side === null) {
      issue(
        issues,
        "warning",
        "missing-port",
        "An edge has no port side; the layout infers one from the node positions.",
        line,
      );
    }
    if (rawEdges.length >= MAX_EDGES) {
      if (!edgeCapReported) {
        edgeCapReported = true;
        issue(
          issues,
          "error",
          "too-many-edges",
          `The diagram declares more than ${MAX_EDGES} edges.`,
          line,
        );
      }
      stopped = true;
      return true;
    }
    if (arrow.label !== null) {
      issue(
        issues,
        "warning",
        "edge-label-ignored",
        "Edge labels are kept in the model but are not drawn by the architecture view yet.",
        line,
      );
    }
    rawEdges.push({
      id: `e${edgeCounter}`,
      fromId: from.id,
      fromSide: from.side,
      fromGroup: from.group,
      toId: to.id,
      toSide: to.side,
      toGroup: to.group,
      startArrow: arrow.startArrow,
      endArrow: arrow.endArrow,
      label: arrow.label,
      line,
    });
    edgeCounter += 1;
    return true;
  };

  const parseAlign = (statement: string, line: number): void => {
    const match: RegExpMatchArray | null = statement.match(
      /^align\s+(row|column)\b(.*)$/i,
    );
    if (match === null) {
      issue(
        issues,
        "warning",
        "invalid-align",
        'Expected "align row <ids>" or "align column <ids>".',
        line,
      );
      return;
    }
    const direction: ArchitectureAlignDirection =
      match[1].toLowerCase() === "row" ? "row" : "column";
    const pieces: readonly string[] = match[2]
      .trim()
      .split(/\s+/)
      .filter((piece: string): boolean => piece !== "");
    const members: string[] = [];
    for (const piece of pieces) {
      const id: string = piece.replace(/,+$/, "");
      if (!/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(id)) {
        issue(
          issues,
          "warning",
          "invalid-align-member",
          `"${piece}" is not a valid id in an align hint.`,
          line,
        );
        continue;
      }
      if (members.includes(id)) {
        issue(
          issues,
          "warning",
          "duplicate-align-member",
          `"${id}" is listed twice in one align hint.`,
          line,
        );
        continue;
      }
      if (members.length >= MAX_ALIGN_MEMBERS) {
        issue(
          issues,
          "warning",
          "align-truncated",
          `An align hint keeps at most ${MAX_ALIGN_MEMBERS} members.`,
          line,
        );
        break;
      }
      members.push(id);
    }
    if (members.length < 2) {
      issue(
        issues,
        "warning",
        "short-align",
        "An align hint needs at least two members; it was ignored.",
        line,
      );
      return;
    }
    aligns.push({ direction, members, line });
  };

  const processStatement = (statement: string, line: number): void => {
    if (statement === "") {
      return;
    }
    if (keywordAt(statement, 0, "group")) {
      parseDeclaration(statement, line, "group", "group");
      return;
    }
    if (keywordAt(statement, 0, "service")) {
      parseDeclaration(statement, line, "service", "service");
      return;
    }
    if (keywordAt(statement, 0, "junction")) {
      parseDeclaration(statement, line, "junction", "junction");
      return;
    }
    if (keywordAt(statement, 0, "align")) {
      parseAlign(statement, line);
      return;
    }
    if (keywordAt(statement, 0, "title")) {
      const title: string = normalizeArchitectureTitle(statement.slice(5));
      if (title === "") {
        issue(issues, "warning", "empty-title", "A title statement has no text.", line);
      } else {
        documentTitle = title;
      }
      return;
    }
    const accTitle: RegExpMatchArray | null = statement.match(
      /^accTitle\s*:\s*(.*)$/i,
    );
    if (accTitle !== null) {
      accessibilityTitle = normalizeArchitectureTitle(accTitle[1]);
      return;
    }
    const accDescr: RegExpMatchArray | null = statement.match(
      /^accDescr\s*:\s*(.*)$/i,
    );
    if (accDescr !== null) {
      accessibilityDescription = normalizeArchitectureTitle(accDescr[1]);
      return;
    }
    const accDescrBlock: RegExpMatchArray | null = statement.match(
      /^accDescr\s*\{([\s\S]*)\}\s*$/i,
    );
    if (accDescrBlock !== null) {
      accessibilityDescription = normalizeArchitectureTitle(accDescrBlock[1]);
      return;
    }
    if (statement.startsWith("}")) {
      issue(
        issues,
        "warning",
        "unexpected-brace",
        "Found a closing brace without an opening statement.",
        line,
      );
      return;
    }
    if (parseEdge(statement, line)) {
      return;
    }
    issue(
      issues,
      "warning",
      "unparsed-statement",
      `Could not read "${statement}".`,
      line,
    );
  };

  for (let i: number = header.index; i < lines.length; i += 1) {
    if (stopped) {
      break;
    }
    const lineNumber: number = i + 1;
    let text: string = stripComment(lines[i]);
    if (i === header.index) {
      const match: RegExpMatchArray | null = text.trim().match(HEADER);
      if (match !== null) {
        text = text.trim().slice(match[0].length);
      }
    }
    // architecture-beta is line-oriented; a ";" inside a title is title text,
    // so the line is one statement rather than a semicolon-separated list.
    processStatement(text.trim(), lineNumber);
  }

  for (const entity of entities) {
    if (entity.parentId === null) {
      continue;
    }
    const parent: RawEntity | undefined = registry.get(entity.parentId);
    if (parent === undefined) {
      issue(
        issues,
        "warning",
        "unknown-parent",
        `The parent "${entity.parentId}" of "${entity.id}" is not declared; it is placed at the root.`,
        entity.line,
      );
      entity.parentId = null;
    } else if (parent.kind !== "group") {
      issue(
        issues,
        "warning",
        "invalid-parent",
        `"${entity.parentId}" is not a group; "${entity.id}" is placed at the root.`,
        entity.line,
      );
      entity.parentId = null;
    }
  }

  for (const entity of entities) {
    if (entity.kind !== "group" || entity.parentId === null) {
      continue;
    }
    const seen: Set<string> = new Set<string>([entity.id]);
    let cursor: string | null = entity.parentId;
    while (cursor !== null) {
      if (seen.has(cursor)) {
        issue(
          issues,
          "warning",
          "group-cycle",
          `"${entity.id}" is part of a parent cycle; it is placed at the root.`,
          entity.line,
        );
        entity.parentId = null;
        break;
      }
      seen.add(cursor);
      const parent: RawEntity | undefined = registry.get(cursor);
      cursor = parent === undefined ? null : parent.parentId;
    }
  }

  const resolvedAligns: ArchitectureAlign[] = [];
  for (const align of aligns) {
    const members: string[] = [];
    for (const member of align.members) {
      if (!registry.has(member)) {
        issue(
          issues,
          "warning",
          "unknown-align-member",
          `The align hint references "${member}", which is not declared.`,
          align.line,
        );
        continue;
      }
      members.push(member);
    }
    if (members.length >= 2) {
      resolvedAligns.push({ direction: align.direction, members, line: align.line });
    } else {
      issue(
        issues,
        "warning",
        "short-align",
        "An align hint lost too many unknown members and was ignored.",
        align.line,
      );
    }
  }

  const resolvedEdges: ArchitectureEdge[] = [];
  for (const raw of rawEdges) {
    const from: RawEntity | undefined = registry.get(raw.fromId);
    const to: RawEntity | undefined = registry.get(raw.toId);
    if (from === undefined || to === undefined) {
      const missing: string = from === undefined ? raw.fromId : raw.toId;
      issue(
        issues,
        "warning",
        "unknown-endpoint",
        `The edge references "${missing}", which is not declared; it was dropped.`,
        raw.line,
      );
      continue;
    }
    let fromGroup: boolean = raw.fromGroup;
    let toGroup: boolean = raw.toGroup;
    if (fromGroup && from.kind !== "group" && from.parentId === null) {
      issue(
        issues,
        "warning",
        "group-modifier-without-group",
        `"${from.id}" has no enclosing group; the "{group}" modifier is ignored.`,
        raw.line,
      );
      fromGroup = false;
    }
    if (toGroup && to.kind !== "group" && to.parentId === null) {
      issue(
        issues,
        "warning",
        "group-modifier-without-group",
        `"${to.id}" has no enclosing group; the "{group}" modifier is ignored.`,
        raw.line,
      );
      toGroup = false;
    }
    const fromEndpoint: ArchitectureEndpoint = {
      id: from.id,
      side: raw.fromSide,
      group: fromGroup,
    };
    const toEndpoint: ArchitectureEndpoint = {
      id: to.id,
      side: raw.toSide,
      group: toGroup,
    };
    resolvedEdges.push({
      id: raw.id,
      from: fromEndpoint,
      to: toEndpoint,
      startArrow: raw.startArrow,
      endArrow: raw.endArrow,
      label: raw.label,
      line: raw.line,
    });
  }

  const groups: ArchitectureGroup[] = [];
  const services: ArchitectureService[] = [];
  const junctions: ArchitectureJunction[] = [];
  for (const entity of entities) {
    if (entity.kind === "group") {
      groups.push({
        id: entity.id,
        title: entity.title,
        icon: entity.icon,
        parentId: entity.parentId,
        line: entity.line,
      });
    } else if (entity.kind === "service") {
      services.push({
        id: entity.id,
        title: entity.title,
        icon: entity.icon,
        groupId: entity.parentId,
        line: entity.line,
      });
    } else {
      junctions.push({
        id: entity.id,
        groupId: entity.parentId,
        line: entity.line,
      });
    }
  }

  const document: ArchitectureDocument = {
    title: frontmatter.title ?? documentTitle,
    groups,
    services,
    junctions,
    edges: resolvedEdges,
    aligns: resolvedAligns,
    accessibilityTitle,
    accessibilityDescription,
  };

  const hasError: boolean = issues.some(
    (entry: ArchitectureIssue): boolean => entry.severity === "error",
  );
  return { document: hasError ? null : document, issues };
}
