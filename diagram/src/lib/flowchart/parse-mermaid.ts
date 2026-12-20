/**
 * A tolerant Mermaid flowchart parser.
 *
 * It understands the subset the app renders today (flowchart/graph headers,
 * rectangle, diamond and cylinder nodes, solid and dotted edges, pipe and
 * inline labels, chains, one-level subgraphs, frontmatter titles) and degrades
 * every unknown construct to a warning with a safe fallback. It never throws
 * on user source.
 */
import type {
  FlowDirection,
  FlowDocument,
  FlowEdge,
  FlowEdgeLine,
  FlowEndpoint,
  FlowGroup,
  FlowIssue,
  FlowNode,
  FlowParseResult,
  FlowShape,
} from "./types";
import { normalizeLabel } from "./text";

interface RawNode {
  readonly id: string;
  label: string | null;
  lines: readonly string[] | null;
  shape: FlowShape | null;
  groupId: string | null;
}

interface RawGroup {
  readonly id: string;
  label: string;
  lines: readonly string[];
  readonly parentId: string | null;
}

interface RawEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string | null;
  readonly lines: readonly string[];
  readonly line: FlowEdgeLine;
  readonly arrow: boolean;
}

interface NodeExpression {
  readonly id: string;
  readonly label: string | null;
  readonly lines: readonly string[] | null;
  readonly shape: FlowShape | null;
  readonly next: number;
}

interface EdgeOperator {
  readonly line: FlowEdgeLine;
  readonly arrow: boolean;
  readonly label: string | null;
  readonly lines: readonly string[];
  readonly next: number;
  readonly issue: OperatorIssue | null;
}

interface OperatorIssue {
  readonly code: string;
  readonly message: string;
}

interface ShapeRead {
  readonly shape: FlowShape;
  readonly label: string | null;
  readonly next: number;
}

interface LabelRead {
  readonly value: string;
  readonly next: number;
  readonly terminated: boolean;
}

const NODE_ID_PATTERN: RegExp = /[A-Za-z0-9_]/;

const FRONTMATTER_DELIMITER: string = "---";

const SUPPORTED_HEADER: RegExp = /^(flowchart|graph)\b\s*(TB|TD|BT|LR|RL)?/i;

const OTHER_HEADERS: readonly string[] = [
  "sequencediagram",
  "statediagram",
  "statediagram-v2",
  "erdiagram",
  "classdiagram",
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
  "architecture-beta",
  "kanban",
  "radar-beta",
  "treemap-beta",
];

const SKIPPED_KEYWORDS: readonly string[] = [
  "classdef",
  "class",
  "style",
  "linkstyle",
  "click",
  "acctitle",
  "accdescr",
  "accTitle",
  "accDescr",
];

function issue(
  issues: FlowIssue[],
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

function isQuotedAt(input: string, index: number): boolean {
  return input[index] === '"';
}

function findUnquoted(input: string, from: number, target: string): number {
  let quote: boolean = false;
  for (let i: number = from; i <= input.length - target.length; i += 1) {
    const char: string = input[i];
    if (quote) {
      if (char === '"' && input[i - 1] !== "\\") {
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

function stripOuterQuotes(raw: string): string {
  const trimmed: string = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  return trimmed;
}

function findClosingQuote(input: string, from: number): number {
  for (let i: number = from; i < input.length; i += 1) {
    const char: string = input[i];
    if (char === "\\") {
      i += 1;
      continue;
    }
    if (char === '"') {
      return i;
    }
  }
  return -1;
}

function readLabelUntil(
  input: string,
  start: number,
  closer: string,
): LabelRead {
  let i: number = start;
  while (i < input.length) {
    if (input.startsWith(closer, i)) {
      return { value: input.slice(start, i), next: i + closer.length, terminated: true };
    }
    if (isQuotedAt(input, i)) {
      const end: number = findClosingQuote(input, i + 1);
      if (end === -1) {
        return { value: input.slice(start), next: input.length, terminated: false };
      }
      i = end + 1;
      continue;
    }
    i += 1;
  }
  return { value: input.slice(start), next: input.length, terminated: false };
}

function readNodeId(
  input: string,
  index: number,
): { readonly id: string; readonly next: number } | null {
  let i: number = index;
  while (i < input.length && NODE_ID_PATTERN.test(input[i])) {
    i += 1;
  }
  if (i === index) {
    return null;
  }
  return { id: input.slice(index, i), next: i };
}

function readShape(
  input: string,
  index: number,
  line: number,
  issues: FlowIssue[],
): ShapeRead | null {
  const char: string | undefined = input[index];
  if (char === undefined) {
    return null;
  }

  let shape: FlowShape = "rectangle";
  let closer: string = "";
  let unsupported: string | null = null;

  if (char === "[") {
    const next: string | undefined = input[index + 1];
    if (next === "(") {
      shape = "cylinder";
      closer = ")]";
    } else if (next === "[") {
      closer = "]]";
      unsupported = "subroutine";
    } else if (next === "/" || next === "\\") {
      closer = next === "/" ? "/]" : "\\]";
      unsupported = "parallelogram";
    } else {
      closer = "]";
    }
  } else if (char === "{") {
    if (input[index + 1] === "{") {
      closer = "}}";
      unsupported = "hexagon";
    } else {
      shape = "diamond";
      closer = "}";
    }
  } else if (char === "(") {
    const next: string | undefined = input[index + 1];
    if (next === "(") {
      closer = "))";
      unsupported = "circle";
    } else if (next === "[") {
      closer = "])";
      unsupported = "stadium";
    } else {
      closer = ")";
      unsupported = "round";
    }
  } else if (char === ">") {
    closer = "]";
    unsupported = "asymmetric";
  } else {
    return null;
  }

  const labelStart: number = skipSpaces(input, index + (closer.length > 1 ? 2 : 1));
  const label: LabelRead = readLabelUntil(input, labelStart, closer);
  if (!label.terminated) {
    issue(
      issues,
      "warning",
      "unterminated-label",
      "The node label has no closing delimiter; the rest of the statement is used as text.",
      line,
    );
  }
  if (unsupported !== null) {
    issue(
      issues,
      "warning",
      "unsupported-shape",
      `The ${unsupported} node shape is not supported yet; it is drawn as a rectangle.`,
      line,
    );
  }

  return {
    shape,
    label: stripOuterQuotes(label.value),
    next: label.next,
  };
}

function readNodeExpression(
  input: string,
  index: number,
  line: number,
  issues: FlowIssue[],
): NodeExpression | null {
  const start: number = skipSpaces(input, index);
  const id: { readonly id: string; readonly next: number } | null = readNodeId(
    input,
    start,
  );
  if (id === null) {
    return null;
  }
  const shape: ShapeRead | null = readShape(input, id.next, line, issues);
  if (shape !== null) {
    return {
      id: id.id,
      label: shape.label,
      lines: shape.label === null ? null : normalizeLabel(shape.label),
      shape: shape.shape,
      next: shape.next,
    };
  }
  return { id: id.id, label: null, lines: null, shape: null, next: id.next };
}

function readPipeLabel(
  input: string,
  index: number,
): { readonly value: string; readonly next: number; readonly terminated: boolean } | null {
  if (input[index] !== "|") {
    return null;
  }
  let i: number = index + 1;
  let quote: boolean = false;
  while (i < input.length) {
    const char: string = input[i];
    if (quote) {
      if (char === '"' && input[i - 1] !== "\\") {
        quote = false;
      }
      i += 1;
      continue;
    }
    if (char === '"') {
      quote = true;
      i += 1;
      continue;
    }
    if (char === "|") {
      return {
        value: stripOuterQuotes(input.slice(index + 1, i)),
        next: i + 1,
        terminated: true,
      };
    }
    i += 1;
  }
  return {
    value: stripOuterQuotes(input.slice(index + 1)),
    next: input.length,
    terminated: false,
  };
}

function finishOperator(
  input: string,
  baseNext: number,
  lineStyle: FlowEdgeLine,
  arrow: boolean,
  inlineLabel: string | null,
  operatorIssue: OperatorIssue | null,
): EdgeOperator {
  const spaced: number = skipSpaces(input, baseNext);
  const pipe: { readonly value: string; readonly next: number; readonly terminated: boolean } | null =
    readPipeLabel(input, spaced);
  if (pipe !== null) {
    return {
      line: lineStyle,
      arrow,
      label: pipe.value,
      lines: normalizeLabel(pipe.value),
      next: pipe.next,
      issue: pipe.terminated
        ? operatorIssue
        : { code: "unterminated-label", message: "The edge label has no closing pipe." },
    };
  }
  const label: string | null = inlineLabel === null ? null : stripOuterQuotes(inlineLabel);
  return {
    line: lineStyle,
    arrow,
    label,
    lines: label === null ? [] : normalizeLabel(label),
    next: baseNext,
    issue: operatorIssue,
  };
}

function readEdgeOperator(input: string, index: number): EdgeOperator | null {
  if (input.startsWith("-.->", index)) {
    return finishOperator(input, index + 4, "dotted", true, null, null);
  }
  if (input.startsWith("-->", index)) {
    return finishOperator(input, index + 3, "solid", true, null, null);
  }
  if (input.startsWith("==>", index)) {
    return finishOperator(input, index + 3, "solid", true, null, {
      code: "thick-edge-fallback",
      message: "Thick edges are not supported yet; drawn as a solid arrow.",
    });
  }
  if (input.startsWith("---", index)) {
    return finishOperator(input, index + 3, "solid", true, null, {
      code: "open-edge-fallback",
      message: "Open links are not supported yet; drawn as a solid arrow.",
    });
  }
  if (input.startsWith("-.-", index)) {
    return finishOperator(input, index + 3, "dotted", true, null, {
      code: "open-edge-fallback",
      message: "Open links are not supported yet; drawn as a dotted arrow.",
    });
  }

  if (input.startsWith("--", index)) {
    const end: number = findUnquoted(input, index + 2, "-->");
    if (end !== -1) {
      return finishOperator(
        input,
        end + 3,
        "solid",
        true,
        input.slice(index + 2, end),
        null,
      );
    }
    return finishOperator(input, index + 2, "solid", true, null, {
      code: "open-edge-fallback",
      message: "Open links are not supported yet; drawn as a solid arrow.",
    });
  }
  if (input.startsWith("-.", index)) {
    const end: number = findUnquoted(input, index + 2, ".->");
    if (end !== -1) {
      return finishOperator(
        input,
        end + 3,
        "dotted",
        true,
        input.slice(index + 2, end),
        null,
      );
    }
  }
  if (input.startsWith("==", index)) {
    const end: number = findUnquoted(input, index + 2, "==>");
    if (end !== -1) {
      return finishOperator(
        input,
        end + 3,
        "solid",
        true,
        input.slice(index + 2, end),
        {
          code: "thick-edge-fallback",
          message: "Thick edges are not supported yet; drawn as a solid arrow.",
        },
      );
    }
  }
  return null;
}

function splitStatements(line: string): readonly string[] {
  const parts: string[] = [];
  let current: string = "";
  let quote: boolean = false;
  let depth: number = 0;
  for (let i: number = 0; i < line.length; i += 1) {
    const char: string = line[i];
    if (quote) {
      current += char;
      if (char === '"' && line[i - 1] !== "\\") {
        quote = false;
      }
      continue;
    }
    if (char === '"') {
      quote = true;
      current += char;
      continue;
    }
    if (char === "[" || char === "{" || char === "(") {
      depth += 1;
    } else if (char === "]" || char === "}" || char === ")") {
      depth = Math.max(0, depth - 1);
    }
    if (char === ";" && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim() !== "") {
    parts.push(current);
  }
  return parts;
}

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

interface HeaderResult {
  readonly direction: FlowDirection | null;
  readonly line: number;
  readonly error: FlowIssue | null;
}

function readHeader(lines: readonly string[], start: number): HeaderResult {
  for (let i: number = start; i < lines.length; i += 1) {
    const text: string = stripComment(lines[i]).trim();
    if (text === "") {
      continue;
    }
    const match: RegExpMatchArray | null = text.match(SUPPORTED_HEADER);
    if (match !== null) {
      const raw: string | undefined = match[2];
      const direction: FlowDirection =
        raw === undefined
          ? "TB"
          : raw.toUpperCase() === "TD"
            ? "TD"
            : raw.toUpperCase() === "BT"
              ? "BT"
              : raw.toUpperCase() === "LR"
                ? "LR"
                : raw.toUpperCase() === "RL"
                  ? "RL"
                  : "TB";
      return { direction, line: i + 1, error: null };
    }
    const word: string = text.split(/\s+/)[0].toLowerCase();
    const isOther: boolean = OTHER_HEADERS.some(
      (header: string): boolean => header.toLowerCase() === word,
    );
    return {
      direction: null,
      line: i + 1,
      error: {
        severity: "error",
        code: isOther ? "unsupported-diagram-type" : "missing-header",
        message: isOther
          ? `"${text.split(/\s+/)[0]}" is not a flowchart; only flowchart and graph sources are supported.`
          : "The source has no flowchart or graph header.",
        line: i + 1,
      },
    };
  }
  return {
    direction: null,
    line: start + 1,
    error: {
      severity: "error",
      code: "empty-source",
      message: "The source is empty.",
      line: start + 1,
    },
  };
}

interface FrontmatterResult {
  readonly title: string | null;
  readonly next: number;
  readonly error: FlowIssue | null;
}

function readFrontmatter(lines: readonly string[]): FrontmatterResult {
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
      title = stripOuterQuotes(match[1]);
    }
  }
  return { title, next: close + 1, error: null };
}

/**
 * Parse Mermaid flowchart source into the app model plus issues.
 * Errors (no header, another diagram type, broken frontmatter) return
 * `document: null`; everything else degrades to a warning and a usable graph.
 */
export function parseMermaidFlowchart(source: string): FlowParseResult {
  const issues: FlowIssue[] = [];
  const lines: readonly string[] = source.replace(/^\uFEFF/, "").split(/\r?\n/);

  const frontmatter: FrontmatterResult = readFrontmatter(lines);
  if (frontmatter.error !== null) {
    issues.push(frontmatter.error);
    return { document: null, issues };
  }

  const header: HeaderResult = readHeader(lines, frontmatter.next);
  if (header.error !== null || header.direction === null) {
    if (header.error !== null) {
      issues.push(header.error);
    }
    return { document: null, issues };
  }

  const rawNodes: Map<string, RawNode> = new Map<string, RawNode>();
  const nodeOrder: string[] = [];
  const groups: Map<string, RawGroup> = new Map<string, RawGroup>();
  const groupOrder: string[] = [];
  const rawEdges: RawEdge[] = [];
  const groupStack: string[] = [];
  const explicitNodes: Set<string> = new Set<string>();
  let edgeCounter: number = 0;

  const currentGroup = (): string | null =>
    groupStack.length > 0 ? groupStack[groupStack.length - 1] : null;

  const noteNode = (id: string): RawNode => {
    const existing: RawNode | undefined = rawNodes.get(id);
    if (existing !== undefined) {
      if (existing.groupId === null) {
        existing.groupId = currentGroup();
      }
      return existing;
    }
    const created: RawNode = {
      id,
      label: null,
      lines: null,
      shape: null,
      groupId: currentGroup(),
    };
    rawNodes.set(id, created);
    nodeOrder.push(id);
    return created;
  };

  const applyExpression = (expression: NodeExpression): void => {
    const node: RawNode = noteNode(expression.id);
    if (expression.shape !== null) {
      node.shape = expression.shape;
      explicitNodes.add(node.id);
    }
    if (expression.label !== null) {
      node.label = expression.label;
      node.lines = expression.lines;
      explicitNodes.add(node.id);
    }
  };

  const addEdge = (
    from: string,
    to: string,
    operator: EdgeOperator,
    line: number,
  ): void => {
    if (operator.issue !== null) {
      issue(issues, "warning", operator.issue.code, operator.issue.message, line);
    }
    rawEdges.push({
      id: `e${edgeCounter}`,
      from,
      to,
      label: operator.label,
      lines: operator.lines,
      line: operator.line,
      arrow: operator.arrow,
    });
    edgeCounter += 1;
  };

  const parseNodeOrEdge = (statement: string, line: number): void => {
    const first: NodeExpression | null = readNodeExpression(statement, 0, line, issues);
    if (first === null) {
      issue(
        issues,
        "warning",
        "unparsed-statement",
        `Could not read "${statement.trim()}".`,
        line,
      );
      return;
    }
    applyExpression(first);
    let previous: string = first.id;
    let index: number = first.next;

    for (;;) {
      const spaced: number = skipSpaces(statement, index);
      const operator: EdgeOperator | null = readEdgeOperator(statement, spaced);
      if (operator === null) {
        break;
      }
      const targetStart: number = skipSpaces(statement, operator.next);
      const target: NodeExpression | null = readNodeExpression(
        statement,
        targetStart,
        line,
        issues,
      );
      if (target === null) {
        issue(
          issues,
          "warning",
          "missing-edge-target",
          "An edge has no target node.",
          line,
        );
        index = operator.next;
        break;
      }
      applyExpression(target);
      addEdge(previous, target.id, operator, line);
      previous = target.id;
      index = target.next;
    }

    const rest: string = statement.slice(index).trim();
    if (rest !== "") {
      issue(
        issues,
        "warning",
        "trailing-content",
        `Ignored "${rest}".`,
        line,
      );
    }
  };

  const readSubgraph = (statement: string, line: number): void => {
    const rest: string = statement.replace(/^subgraph\b/, "").trim();
    if (rest === "") {
      issue(issues, "warning", "empty-subgraph", "A subgraph has no id.", line);
      return;
    }

    let id: string = "";
    let labelRaw: string = "";
    const idMatch: RegExpMatchArray | null = rest.match(/^([A-Za-z0-9_]+)\s*/);
    if (idMatch !== null) {
      id = idMatch[1];
      labelRaw = rest.slice(idMatch[0].length);
    } else if (rest.startsWith('"')) {
      labelRaw = rest;
      id = `group_${groupOrder.length}`;
    } else {
      id = rest.split(/\s+/)[0];
      labelRaw = rest.slice(id.length);
    }

    let label: string = id;
    if (labelRaw.startsWith("[")) {
      const read: LabelRead = readLabelUntil(labelRaw, 1, "]");
      label = stripOuterQuotes(read.value);
    } else if (labelRaw.trim() !== "") {
      label = stripOuterQuotes(labelRaw);
    }

    const parentId: string | null = currentGroup();
    if (parentId !== null) {
      issue(
        issues,
        "warning",
        "nested-subgraph",
        "Nested subgraphs are flattened for ranking; their boxes still nest.",
        line,
      );
    }

    const existing: RawGroup | undefined = groups.get(id);
    if (existing === undefined) {
      groups.set(id, {
        id,
        label,
        lines: normalizeLabel(label),
        parentId,
      });
      groupOrder.push(id);
    } else {
      existing.label = label;
      existing.lines = normalizeLabel(label);
    }
    groupStack.push(id);
  };

  for (let i: number = header.line - 1; i < lines.length; i += 1) {
    const lineNumber: number = i + 1;
    let text: string = lines[i];
    if (i === header.line - 1) {
      const match: RegExpMatchArray | null = text.match(SUPPORTED_HEADER);
      if (match !== null) {
        text = text.slice(match[0].length);
      }
    }
    const withoutComment: string = stripComment(text);
    // A %%{...}%% directive is a comment too, so stripComment already removed
    // it; directives are skipped silently rather than reported.
    if (withoutComment.trim() === "") {
      continue;
    }
    let statementText: string = withoutComment;
    if (i === header.line - 1) {
      const trimmed: string = withoutComment.trim();
      const match: RegExpMatchArray | null = trimmed.match(SUPPORTED_HEADER);
      if (match !== null) {
        statementText = trimmed.slice(match[0].length);
      }
    }
    if (statementText.trim() === "") {
      continue;
    }

    const statements: readonly string[] = splitStatements(statementText);
    for (const rawStatement of statements) {
      const statement: string = rawStatement.trim();
      if (statement === "") {
        continue;
      }
      if (statement === "end") {
        if (groupStack.length === 0) {
          issue(
            issues,
            "warning",
            "unexpected-end",
            "Found end without an open subgraph.",
            lineNumber,
          );
        } else {
          groupStack.pop();
        }
        continue;
      }
      if (/^subgraph\b/.test(statement)) {
        readSubgraph(statement, lineNumber);
        continue;
      }
      if (/^direction\b/.test(statement)) {
        issue(
          issues,
          "warning",
          "ignored-direction",
          "Direction statements are ignored; the flowchart header sets the direction.",
          lineNumber,
        );
        continue;
      }
      const keyword: string = statement.split(/\s+/)[0].toLowerCase();
      if (SKIPPED_KEYWORDS.some((entry: string): boolean => entry.toLowerCase() === keyword)) {
        issue(
          issues,
          "warning",
          "unsupported-statement",
          `"${keyword}" is not supported yet and was ignored.`,
          lineNumber,
        );
        continue;
      }
      parseNodeOrEdge(statement, lineNumber);
    }
  }

  if (groupStack.length > 0) {
    issue(
      issues,
      "warning",
      "unclosed-subgraph",
      "A subgraph was not closed with end.",
      lines.length,
    );
  }

  const flowNodes: FlowNode[] = [];
  for (const id of nodeOrder) {
    const raw: RawNode | undefined = rawNodes.get(id);
    if (raw === undefined) {
      continue;
    }
    if (!explicitNodes.has(id) && groups.has(id)) {
      continue;
    }
    const label: string =
      raw.label !== null && raw.label.trim() !== "" ? raw.label : id;
    flowNodes.push({
      id,
      label,
      lines: raw.lines !== null && raw.lines.length > 0 ? raw.lines : normalizeLabel(label),
      shape: raw.shape ?? "rectangle",
      groupId: raw.groupId,
    });
  }

  const nodeIds: Set<string> = new Set<string>(
    flowNodes.map((node: FlowNode): string => node.id),
  );

  for (const id of nodeOrder) {
    if (explicitNodes.has(id) && groups.has(id)) {
      issue(
        issues,
        "warning",
        "id-collision",
        `"${id}" is both a subgraph and a node; edges resolve to the node.`,
        0,
      );
    }
  }

  const resolveEndpoint = (id: string): FlowEndpoint => {
    if (nodeIds.has(id)) {
      return { kind: "node", id };
    }
    if (groups.has(id)) {
      return { kind: "group", id };
    }
    return { kind: "node", id };
  };

  const flowEdges: FlowEdge[] = rawEdges.map(
    (edge: RawEdge): FlowEdge => ({
      id: edge.id,
      from: resolveEndpoint(edge.from),
      to: resolveEndpoint(edge.to),
      label: edge.label,
      lines: edge.lines,
      line: edge.line,
      arrow: edge.arrow,
    }),
  );

  const flowGroups: FlowGroup[] = groupOrder.map(
    (id: string): FlowGroup => {
      const group: RawGroup | undefined = groups.get(id);
      if (group === undefined) {
        return { id, label: id, lines: normalizeLabel(id), parentId: null };
      }
      return {
        id: group.id,
        label: group.label,
        lines: group.lines,
        parentId: group.parentId,
      };
    },
  );

  const document: FlowDocument = {
    direction: header.direction,
    title: frontmatter.title,
    nodes: flowNodes,
    edges: flowEdges,
    groups: flowGroups,
  };

  return { document, issues };
}
