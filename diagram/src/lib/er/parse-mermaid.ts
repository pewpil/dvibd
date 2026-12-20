/**
 * A tolerant Mermaid `erDiagram` parser.
 *
 * It understands entity blocks with typed attributes and key constraints,
 * implicit entities, aliased entities, relationship lines with every
 * cardinality combination on either side, identifying and non-identifying
 * lines, quoted or bare labels, and frontmatter titles. Unknown statements and
 * malformed lines degrade to warnings with a safe fallback. Errors (an empty
 * source, a missing or wrong header, broken frontmatter) return
 * `document: null`. It never throws on user source and applies `ER_LIMITS`.
 */
import { normalizeLabel } from "../flowchart/text";
import { ER_LIMITS } from "./types";
import type {
  ErAttribute,
  ErCardinality,
  ErDocument,
  ErEntity,
  ErIssue,
  ErKey,
  ErLineStyle,
  ErParseResult,
  ErRelationship,
} from "./types";

interface MutableEntity {
  readonly id: string;
  name: string;
  readonly attributes: ErAttribute[];
  readonly line: number;
}

interface QuotedRead {
  readonly value: string;
  readonly next: number;
  readonly terminated: boolean;
}

interface FrontmatterRead {
  readonly title: string | null;
  readonly next: number;
  readonly error: ErIssue | null;
}

interface HeaderRead {
  readonly line: number;
  readonly error: ErIssue | null;
}

interface LabelRead {
  readonly label: string | null;
  readonly lines: readonly string[];
}

const FRONTMATTER_DELIMITER: string = "---";

const ER_HEADER: RegExp = /^erdiagram\b/i;

const ENTITY_NAME: string = "[A-Za-z0-9_][A-Za-z0-9_-]*";

const ENTITY_START: RegExp = new RegExp(
  `^(${ENTITY_NAME})\\s*(?:\\[\\s*("(?:[^"\\\\]|\\\\.)*"|[^\\]]*)\\s*\\])?\\s*\\{\\s*$`,
);

const ENTITY_ONLY: RegExp = new RegExp(
  `^(${ENTITY_NAME})\\s*(?:\\[\\s*("(?:[^"\\\\]|\\\\.)*"|[^\\]]*)\\s*\\])?\\s*$`,
);

const RELATIONSHIP: RegExp = new RegExp(
  `^(${ENTITY_NAME})\\s*(?:\\[\\s*("(?:[^"\\\\]|\\\\.)*"|[^\\]]*)\\s*\\])?\\s*` +
    `([|}{o]{2})\\s*(--|\\.\\.)\\s*([|}{o]{2})\\s*` +
    `(${ENTITY_NAME})\\s*(?:\\[\\s*("(?:[^"\\\\]|\\\\.)*"|[^\\]]*)\\s*\\])?\\s*` +
    `(?::\\s*([\\s\\S]*))?$`,
);

const KEY_NAMES: readonly ErKey[] = ["PK", "FK", "UK"];

const OTHER_HEADERS: readonly string[] = [
  "flowchart",
  "graph",
  "sequencediagram",
  "statediagram",
  "statediagram-v2",
  "classdiagram",
  "classdiagram-v2",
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
  "requirementdiagram",
  "c4context",
];

const SKIPPED_KEYWORDS: readonly string[] = [
  "direction",
  "style",
  "classdef",
  "class",
  "click",
  "linkstyle",
  "acctitle",
  "accdescr",
];

function issue(
  issues: ErIssue[],
  severity: "error" | "warning",
  code: string,
  message: string,
  line: number,
): void {
  issues.push({ severity, code, message, line });
}

function stripOuterQuotes(raw: string): string {
  const trimmed: string = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
}

/** Strip a `%%` comment, ignoring a `%%` inside a double-quoted string. */
function stripComment(line: string): string {
  let quote: boolean = false;
  for (let i: number = 0; i < line.length; i += 1) {
    const char: string = line[i];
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
    if (char === "%" && line[i + 1] === "%") {
      return line.slice(0, i);
    }
  }
  return line;
}

/** Read a double-quoted run, decoding `\"` and `\\`. */
function readQuoted(input: string, start: number): QuotedRead {
  let value: string = "";
  let i: number = start + 1;
  while (i < input.length) {
    const char: string = input[i];
    if (char === "\\" && i + 1 < input.length) {
      const next: string = input[i + 1];
      value += next === '"' || next === "\\" ? next : `\\${next}`;
      i += 2;
      continue;
    }
    if (char === '"') {
      return { value, next: i + 1, terminated: true };
    }
    value += char;
    i += 1;
  }
  return { value, next: input.length, terminated: false };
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
      title = stripOuterQuotes(match[1]);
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
    if (ER_HEADER.test(text)) {
      return { line: i + 1, error: null };
    }
    const word: string = text.split(/\s+/)[0].toLowerCase();
    const isOther: boolean = OTHER_HEADERS.some(
      (header: string): boolean => header === word,
    );
    return {
      line: i + 1,
      error: {
        severity: "error",
        code: isOther ? "unsupported-diagram-type" : "missing-header",
        message: isOther
          ? `"${text.split(/\s+/)[0]}" is not an ER diagram; only erDiagram sources are supported.`
          : "The source has no erDiagram header.",
        line: i + 1,
      },
    };
  }
  return {
    line: start + 1,
    error: {
      severity: "error",
      code: "empty-source",
      message: "The source is empty.",
      line: start + 1,
    },
  };
}

/** Map one two-character Mermaid marker token to a cardinality. */
function cardinalityOf(token: string): ErCardinality | null {
  const many: boolean = token.includes("{") || token.includes("}");
  const zero: boolean = token.includes("o");
  const bar: boolean = token.includes("|");
  if (many && zero) {
    return "zero-or-more";
  }
  if (many && bar) {
    return "one-or-more";
  }
  if (many) {
    return "one-or-more";
  }
  if (zero) {
    return "zero-or-one";
  }
  if (bar) {
    return "exactly-one";
  }
  return null;
}

function readAlias(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed: string = raw.trim();
  if (trimmed === "") {
    return null;
  }
  return stripOuterQuotes(trimmed);
}

interface AttributeRead {
  readonly attribute: ErAttribute;
  readonly warnings: readonly { readonly code: string; readonly message: string }[];
}

function parseAttribute(text: string, line: number): AttributeRead | null {
  const trimmed: string = text.trim();
  const head: RegExpMatchArray | null = /^(\S+)\s+(\S+)([\s\S]*)$/.exec(trimmed);
  if (head === null) {
    return null;
  }
  const type: string = head[1];
  const name: string = head[2];
  const rest: string = head[3] ?? "";
  const keys: ErKey[] = [];
  const warnings: { code: string; message: string }[] = [];
  let commentRaw: string | null = null;

  let i: number = 0;
  while (i < rest.length) {
    while (i < rest.length && (rest[i] === " " || rest[i] === "\t" || rest[i] === ",")) {
      i += 1;
    }
    if (i >= rest.length) {
      break;
    }
    if (rest[i] === '"') {
      const quoted: QuotedRead = readQuoted(rest, i);
      commentRaw = quoted.value;
      if (!quoted.terminated) {
        warnings.push({
          code: "unterminated-comment",
          message: "The attribute comment has no closing quote.",
        });
      }
      const trailing: string = rest.slice(quoted.next).trim();
      if (trailing !== "") {
        warnings.push({
          code: "trailing-content",
          message: `Ignored "${trailing}" after the attribute comment.`,
        });
      }
      break;
    }
    const word: RegExpMatchArray | null = /^[A-Za-z]+/.exec(rest.slice(i));
    if (word !== null) {
      const upper: string = word[0].toUpperCase();
      const key: ErKey | undefined = KEY_NAMES.find(
        (candidate: ErKey): boolean => candidate === upper,
      );
      if (key !== undefined) {
        if (!keys.includes(key)) {
          keys.push(key);
        }
        i += word[0].length;
        continue;
      }
    }
    commentRaw = rest.slice(i).trim();
    break;
  }

  const normalizedComment: readonly string[] =
    commentRaw === null ? [] : normalizeLabel(commentRaw);
  const commentLines: readonly string[] = normalizedComment.slice(
    0,
    ER_LIMITS.maxCommentLines,
  );
  if (normalizedComment.length > ER_LIMITS.maxCommentLines) {
    warnings.push({
      code: "comment-limit",
      message: `The attribute comment is limited to ${ER_LIMITS.maxCommentLines} lines.`,
    });
  }

  return {
    attribute: {
      name,
      type,
      keys,
      comment: commentRaw,
      commentLines,
      line,
    },
    warnings,
  };
}

function readRelationshipLabel(
  raw: string | undefined,
  line: number,
  issues: ErIssue[],
): LabelRead {
  if (raw === undefined) {
    return { label: null, lines: [] };
  }
  const trimmed: string = raw.trim();
  if (trimmed === "") {
    return { label: null, lines: [] };
  }
  if (trimmed.startsWith('"')) {
    const quoted: QuotedRead = readQuoted(trimmed, 0);
    if (!quoted.terminated) {
      issue(
        issues,
        "warning",
        "unterminated-label",
        "The relationship label has no closing quote.",
        line,
      );
    }
    const trailing: string = trimmed.slice(quoted.next).trim();
    if (trailing !== "") {
      issue(
        issues,
        "warning",
        "trailing-content",
        `Ignored "${trailing}" after the relationship label.`,
        line,
      );
    }
    return { label: quoted.value, lines: normalizeLabel(quoted.value) };
  }
  return { label: trimmed, lines: normalizeLabel(trimmed) };
}

/**
 * Parse Mermaid ER source into the app model plus issues.
 * Errors (no header, another diagram type, broken frontmatter) return
 * `document: null`; everything else degrades to a warning and a usable model.
 */
export function parseMermaidEr(source: string): ErParseResult {
  const issues: ErIssue[] = [];
  const lines: readonly string[] = source.replace(/^\uFEFF/, "").split(/\r?\n/);

  const frontmatter: FrontmatterRead = readFrontmatter(lines);
  if (frontmatter.error !== null) {
    return { document: null, issues: [frontmatter.error] };
  }

  const header: HeaderRead = readHeader(lines, frontmatter.next);
  if (header.error !== null) {
    return { document: null, issues: [header.error] };
  }

  const entities: MutableEntity[] = [];
  const entityById: Map<string, MutableEntity> = new Map<string, MutableEntity>();
  const relationships: ErRelationship[] = [];
  const capped: Set<string> = new Set<string>();

  const warnCap = (code: string, message: string, line: number): void => {
    if (capped.has(code)) {
      return;
    }
    capped.add(code);
    issue(issues, "warning", code, message, line);
  };

  const ensureEntity = (
    id: string,
    alias: string | null,
    line: number,
  ): MutableEntity | null => {
    const existing: MutableEntity | undefined = entityById.get(id);
    if (existing !== undefined) {
      if (alias !== null) {
        existing.name = alias;
      }
      return existing;
    }
    if (entities.length >= ER_LIMITS.maxEntities) {
      warnCap(
        "entity-limit",
        `Only the first ${ER_LIMITS.maxEntities} entities are kept.`,
        line,
      );
      return null;
    }
    const created: MutableEntity = {
      id,
      name: alias ?? id,
      attributes: [],
      line,
    };
    entityById.set(id, created);
    entities.push(created);
    return created;
  };

  let openEntity: MutableEntity | null = null;
  let openLine: number = 0;
  let relationshipCounter: number = 0;

  for (let i: number = header.line; i < lines.length; i += 1) {
    const lineNumber: number = i + 1;
    const text: string = stripComment(lines[i]);
    const trimmed: string = text.trim();
    if (trimmed === "") {
      continue;
    }

    if (openEntity !== null) {
      if (trimmed === "}") {
        openEntity = null;
        continue;
      }
      const nested: RegExpMatchArray | null = trimmed.match(ENTITY_START);
      if (nested !== null) {
        issue(
          issues,
          "warning",
          "unterminated-entity",
          `The entity block opened on line ${openLine} was not closed before "${nested[1]}"; it is closed now.`,
          lineNumber,
        );
        openEntity = ensureEntity(nested[1], readAlias(nested[2]), lineNumber);
        openLine = lineNumber;
        continue;
      }
      if (openEntity.attributes.length >= ER_LIMITS.maxAttributesPerEntity) {
        warnCap(
          "attribute-limit",
          `Only the first ${ER_LIMITS.maxAttributesPerEntity} attributes per entity are kept.`,
          lineNumber,
        );
        continue;
      }
      const parsed: AttributeRead | null = parseAttribute(text, lineNumber);
      if (parsed === null) {
        issue(
          issues,
          "warning",
          "malformed-attribute",
          `Could not read the attribute "${trimmed}".`,
          lineNumber,
        );
        continue;
      }
      for (const warning of parsed.warnings) {
        issue(issues, "warning", warning.code, warning.message, lineNumber);
      }
      openEntity.attributes.push(parsed.attribute);
      continue;
    }

    if (trimmed === "}") {
      issue(issues, "warning", "unexpected-brace", "Found } without an open entity block.", lineNumber);
      continue;
    }

    const entityStart: RegExpMatchArray | null = trimmed.match(ENTITY_START);
    if (entityStart !== null) {
      const existing: MutableEntity | undefined = entityById.get(entityStart[1]);
      if (existing !== undefined) {
        issue(
          issues,
          "warning",
          "duplicate-entity",
          `Entity "${entityStart[1]}" is declared more than once; its attributes are merged.`,
          lineNumber,
        );
      }
      const entity: MutableEntity | null = ensureEntity(
        entityStart[1],
        readAlias(entityStart[2]),
        lineNumber,
      );
      if (entity !== null) {
        openEntity = entity;
        openLine = lineNumber;
      }
      continue;
    }

    const relationshipMatch: RegExpMatchArray | null = trimmed.match(RELATIONSHIP);
    if (relationshipMatch !== null) {
      const leftToken: string = relationshipMatch[3];
      const separator: string = relationshipMatch[4];
      const rightToken: string = relationshipMatch[5];
      const leftCardinality: ErCardinality | null = cardinalityOf(leftToken);
      const rightCardinality: ErCardinality | null = cardinalityOf(rightToken);
      if (leftCardinality === null || rightCardinality === null) {
        issue(
          issues,
          "warning",
          "malformed-relationship",
          `Could not read the relationship "${trimmed}".`,
          lineNumber,
        );
        continue;
      }
      if (relationships.length >= ER_LIMITS.maxRelationships) {
        warnCap(
          "relationship-limit",
          `Only the first ${ER_LIMITS.maxRelationships} relationships are kept.`,
          lineNumber,
        );
        continue;
      }
      const leftEntity: MutableEntity | null = ensureEntity(
        relationshipMatch[1],
        readAlias(relationshipMatch[2]),
        lineNumber,
      );
      const rightEntity: MutableEntity | null = ensureEntity(
        relationshipMatch[6],
        readAlias(relationshipMatch[7]),
        lineNumber,
      );
      if (leftEntity === null || rightEntity === null) {
        continue;
      }
      const label: LabelRead = readRelationshipLabel(
        relationshipMatch[8],
        lineNumber,
        issues,
      );
      const lineStyle: ErLineStyle =
        separator === ".." ? "non-identifying" : "identifying";
      relationships.push({
        id: `r${relationshipCounter}`,
        left: leftEntity.id,
        right: rightEntity.id,
        leftCardinality,
        rightCardinality,
        lineStyle,
        label: label.label,
        labelLines: label.lines,
        line: lineNumber,
      });
      relationshipCounter += 1;
      continue;
    }

    const entityOnly: RegExpMatchArray | null = trimmed.match(ENTITY_ONLY);
    if (entityOnly !== null) {
      ensureEntity(entityOnly[1], readAlias(entityOnly[2]), lineNumber);
      continue;
    }

    const keyword: string = trimmed.split(/\s+/)[0].toLowerCase();
    if (
      SKIPPED_KEYWORDS.some((entry: string): boolean => entry === keyword)
    ) {
      issue(
        issues,
        "warning",
        "unsupported-statement",
        `"${keyword}" is not supported yet and was ignored.`,
        lineNumber,
      );
      continue;
    }

    if (trimmed.includes("--") || trimmed.includes("..")) {
      issue(
        issues,
        "warning",
        "malformed-relationship",
        `Could not read the relationship "${trimmed}".`,
        lineNumber,
      );
      continue;
    }

    issue(
      issues,
      "warning",
      "unparsed-statement",
      `Could not read "${trimmed}".`,
      lineNumber,
    );
  }

  if (openEntity !== null) {
    issue(
      issues,
      "warning",
      "unterminated-entity",
      `The entity block opened on line ${openLine} has no closing }.`,
      lines.length,
    );
  }

  const document: ErDocument = {
    title: frontmatter.title,
    entities: entities.map(
      (entity: MutableEntity): ErEntity => ({
        id: entity.id,
        name: entity.name,
        attributes: entity.attributes,
        line: entity.line,
      }),
    ),
    relationships,
  };

  return { document, issues };
}
