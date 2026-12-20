/**
 * Deterministic, DOM-free text handling for architecture labels.
 *
 * Architecture titles are plain bracket text: Mermaid does not run the
 * flowchart entity or `<br>` pipeline here, so the text is normalized (runs of
 * whitespace collapse to one space) and then measured, wrapped, or truncated
 * with the same glyph heuristic the flowchart renderer uses. The same input
 * always produces the same output on the server and in the browser.
 */

export interface ArchitectureTextBlock {
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
}

const NARROW_GLYPHS: string = "il.,'!:;|`";
const WIDE_GLYPHS: string = "mwMW@%";

/** Collapse whitespace runs and trim. Never returns null. */
export function normalizeArchitectureTitle(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function glyphWidth(char: string, fontSize: number, charWidth: number): number {
  const base: number = fontSize * charWidth;
  if (char === " " || char === "\u00a0") {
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
export function measureArchitectureText(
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

function breakWord(
  word: string,
  maxWidth: number,
  fontSize: number,
  charWidth: number,
): readonly string[] {
  if (measureArchitectureText(word, fontSize, charWidth) <= maxWidth) {
    return [word];
  }
  const chunks: string[] = [];
  let chunk: string = "";
  for (const char of word) {
    const candidate: string = chunk + char;
    if (
      chunk !== "" &&
      measureArchitectureText(candidate, fontSize, charWidth) > maxWidth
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

/** Greedy word wrap for one line; an over-long word is broken by character. */
export function wrapArchitectureText(
  line: string,
  maxWidth: number,
  fontSize: number,
  charWidth: number,
): readonly string[] {
  if (line === "" || maxWidth <= 0) {
    return [line];
  }
  const words: readonly string[] = line
    .split(" ")
    .filter((word: string): boolean => word !== "");
  if (words.length === 0) {
    return [""];
  }
  const output: string[] = [];
  let current: string = "";
  for (const word of words) {
    const pieces: readonly string[] = breakWord(word, maxWidth, fontSize, charWidth);
    for (const piece of pieces) {
      if (current === "") {
        current = piece;
        continue;
      }
      const candidate: string = `${current} ${piece}`;
      if (
        measureArchitectureText(candidate, fontSize, charWidth) <= maxWidth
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

/** Trim one line to a width with an ellipsis (group titles are one line). */
export function truncateArchitectureText(
  line: string,
  maxWidth: number,
  fontSize: number,
  charWidth: number,
): string {
  if (
    maxWidth <= 0 ||
    measureArchitectureText(line, fontSize, charWidth) <= maxWidth
  ) {
    return line;
  }
  const ellipsis: string = "\u2026";
  let result: string = "";
  for (const char of line) {
    if (
      measureArchitectureText(result + char + ellipsis, fontSize, charWidth) >
      maxWidth
    ) {
      break;
    }
    result += char;
  }
  return result === "" ? ellipsis : `${result}${ellipsis}`;
}

/**
 * Normalize, wrap, and measure a service label. `maxLines` bounds a hostile
 * source: the last kept line is ellipsized instead of growing the card without
 * limit.
 */
export function layoutArchitectureLabel(
  raw: string,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
  charWidth: number,
  maxLines: number,
): ArchitectureTextBlock {
  const normalized: string = normalizeArchitectureTitle(raw);
  const wrapped: readonly string[] = wrapArchitectureText(
    normalized,
    maxWidth,
    fontSize,
    charWidth,
  );
  const lines: string[] =
    wrapped.length === 0 ? [""] : wrapped.slice(0, Math.max(1, maxLines));
  if (wrapped.length > lines.length) {
    const last: number = lines.length - 1;
    lines[last] = truncateArchitectureText(
      `${lines[last]} \u2026`,
      maxWidth,
      fontSize,
      charWidth,
    );
  }
  let width: number = 0;
  for (const line of lines) {
    width = Math.max(width, measureArchitectureText(line, fontSize, charWidth));
  }
  return { lines, width, height: lines.length * lineHeight };
}
