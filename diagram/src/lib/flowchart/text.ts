/**
 * Deterministic, DOM-free text handling for labels.
 *
 * Everything here is pure: entity decoding, fixed `<br>` splitting, width
 * estimation from a glyph heuristic, and word wrapping. The same input always
 * produces the same output on the server and in the browser, so server markup
 * and hydration agree.
 */

export interface TextBlock {
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
}

export interface TextWrapOptions {
  readonly maxWidth: number;
  readonly fontSize: number;
  readonly charWidth: number;
}

export interface TextLayoutOptions extends TextWrapOptions {
  readonly lineHeight: number;
}

const NAMED_ENTITIES: Record<string, string> = {
  quot: '"',
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: "\u00a0",
  apos: "'",
};

const NARROW_GLYPHS: string = "il.,'!:;|`";
const WIDE_GLYPHS: string = "mwMW@%";

/** Decode one entity body (`quot`, `#123`, `#x1f600`) or return null. */
function decodeEntityBody(body: string): string | null {
  // Iterative and linear: a hostile source can carry thousands of leading #.
  const value: string = body.replace(/^#+/, "");
  if (/^x[0-9a-fA-F]+$/.test(value)) {
    const code: number = Number.parseInt(value.slice(1), 16);
    return isRenderableCodePoint(code) ? String.fromCodePoint(code) : null;
  }
  if (/^[0-9]+$/.test(value)) {
    const code: number = Number.parseInt(value, 10);
    return isRenderableCodePoint(code) ? String.fromCodePoint(code) : null;
  }
  if (!Object.hasOwn(NAMED_ENTITIES, value)) {
    return null;
  }
  return NAMED_ENTITIES[value];
}

function isRenderableCodePoint(code: number): boolean {
  return (
    Number.isFinite(code) &&
    code > 0 &&
    code <= 0x10ffff &&
    !(code >= 0xd800 && code <= 0xdfff)
  );
}

/**
 * Decode the entity forms Mermaid accepts: `&quot;` style HTML entities and
 * `#quot;` style Mermaid entities, including numeric `&#123;` and `&#x1f;`.
 * Unknown entities stay literal. The result is plain text, never HTML, so it
 * is safe to render through a text binding.
 */
export function decodeMermaidEntities(input: string): string {
  return input.replace(
    /&([^;]+);|#([^;]+);/g,
    (match: string, htmlBody: string | undefined, mermaidBody: string | undefined): string => {
      const body: string | undefined = htmlBody ?? mermaidBody;
      if (body === undefined) {
        return match;
      }
      return decodeEntityBody(body) ?? match;
    },
  );
}

/** Split on the fixed line-break tags Mermaid allows. */
export function splitLineBreaks(input: string): readonly string[] {
  return input.split(/<br\s*\/?>/i);
}

/**
 * Decode a raw Mermaid label into display lines: fixed `<br>` tags become line
 * breaks, entities decode, and each line is trimmed. Leading and trailing empty
 * lines are dropped; interior empty lines are kept.
 */
export function normalizeLabel(raw: string): readonly string[] {
  const decoded: readonly string[] = splitLineBreaks(raw).map(
    (piece: string): string => decodeMermaidEntities(piece).trim(),
  );
  let start: number = 0;
  let end: number = decoded.length;
  while (start < end && decoded[start] === "") {
    start += 1;
  }
  while (end > start && decoded[end - 1] === "") {
    end -= 1;
  }
  return decoded.slice(start, end);
}

function glyphWidth(char: string, fontSize: number, charWidth: number): number {
  const base: number = fontSize * charWidth;
  if (char === " " || char === "\t" || char === "\u00a0") {
    return base * 0.55;
  }
  if (NARROW_GLYPHS.includes(char)) {
    return base * 0.5;
  }
  if (WIDE_GLYPHS.includes(char)) {
    return base * 1.55;
  }
  if (char >= "A" && char <= "Z") {
    return base * 1.15;
  }
  if (char >= "0" && char <= "9") {
    return base * 1.05;
  }
  return base;
}

/** Estimated width of one line, in layout units. */
export function measureLineWidth(
  line: string,
  fontSize: number,
  charWidth: number,
): number {
  let width: number = 0;
  for (const char of line) {
    width += glyphWidth(char, fontSize, charWidth);
  }
  return width;
}

/**
 * Trim a single line to a width with an ellipsis. Used for one-line SVG group
 * titles; the full text stays available to the renderer as the group label.
 */
export function truncateText(
  line: string,
  maxWidth: number,
  fontSize: number,
  charWidth: number,
): string {
  if (maxWidth <= 0 || measureLineWidth(line, fontSize, charWidth) <= maxWidth) {
    return line;
  }
  const ellipsis: string = "\u2026";
  let result: string = "";
  for (const char of line) {
    if (measureLineWidth(result + char + ellipsis, fontSize, charWidth) > maxWidth) {
      break;
    }
    result += char;
  }
  return result === "" ? ellipsis : `${result}${ellipsis}`;
}

function breakWord(
  word: string,
  options: TextWrapOptions,
): readonly string[] {
  if (measureLineWidth(word, options.fontSize, options.charWidth) <= options.maxWidth) {
    return [word];
  }
  const chunks: string[] = [];
  let chunk: string = "";
  for (const char of word) {
    const candidate: string = chunk + char;
    if (
      chunk !== "" &&
      measureLineWidth(candidate, options.fontSize, options.charWidth) >
        options.maxWidth
    ) {
      chunks.push(chunk);
      chunk = char;
    } else {
      chunk = candidate;
    }
  }
  if (chunk !== "") {
    chunks.push(chunk);
  }
  return chunks;
}

/**
 * Greedy word wrap for one line. Words are split on regular spaces and tabs
 * only, so a decoded non-breaking space keeps its words together. A token
 * wider than the limit is broken by character.
 */
export function wrapLine(
  line: string,
  options: TextWrapOptions,
): readonly string[] {
  if (line === "" || options.maxWidth <= 0) {
    return [line];
  }
  const words: readonly string[] = line
    .split(/[ \t]+/)
    .filter((word: string): boolean => word !== "");
  if (words.length === 0) {
    return [""];
  }
  const output: string[] = [];
  let current: string = "";
  for (const word of words) {
    const pieces: readonly string[] = breakWord(word, options);
    for (const piece of pieces) {
      if (current === "") {
        current = piece;
        continue;
      }
      const candidate: string = `${current} ${piece}`;
      if (
        measureLineWidth(candidate, options.fontSize, options.charWidth) <=
        options.maxWidth
      ) {
        current = candidate;
      } else {
        output.push(current);
        current = piece;
      }
    }
  }
  if (current !== "") {
    output.push(current);
  }
  return output;
}

/** Wrap every fixed line independently. */
export function wrapLines(
  lines: readonly string[],
  options: TextWrapOptions,
): readonly string[] {
  const output: string[] = [];
  for (const line of lines) {
    for (const wrapped of wrapLine(line, options)) {
      output.push(wrapped);
    }
  }
  return output.length > 0 ? output : [""];
}

/** Measure wrapped lines into a text block. */
export function measureBlock(
  lines: readonly string[],
  fontSize: number,
  lineHeight: number,
  charWidth: number,
): TextBlock {
  let width: number = 0;
  for (const line of lines) {
    width = Math.max(width, measureLineWidth(line, fontSize, charWidth));
  }
  return { lines, width, height: lines.length * lineHeight };
}

/** Normalize, wrap, and measure a raw label in one deterministic step. */
export function layoutText(
  raw: string,
  options: TextLayoutOptions,
): TextBlock {
  const normalized: readonly string[] = normalizeLabel(raw);
  const lines: readonly string[] = wrapLines(
    normalized.length > 0 ? normalized : [raw],
    { maxWidth: options.maxWidth, fontSize: options.fontSize, charWidth: options.charWidth },
  );
  return measureBlock(
    lines,
    options.fontSize,
    options.lineHeight,
    options.charWidth,
  );
}
