import { describe, expect, test } from "vitest";
import {
  decodeMermaidEntities,
  layoutText,
  measureBlock,
  measureLineWidth,
  normalizeLabel,
  splitLineBreaks,
  wrapLine,
  wrapLines,
  type TextBlock,
  type TextWrapOptions,
} from "./text";

const WRAP: TextWrapOptions = { maxWidth: 40, fontSize: 10, charWidth: 1 };

const NARROW: TextWrapOptions = { maxWidth: 25, fontSize: 10, charWidth: 1 };

const ROOMY: TextWrapOptions = { maxWidth: 200, fontSize: 10, charWidth: 1 };

describe("decodeMermaidEntities", () => {
  test("decodes HTML-style named entities", () => {
    expect(decodeMermaidEntities("&quot; &amp; &lt; &gt; &apos;")).toBe(
      `" & < > '`,
    );
    expect(decodeMermaidEntities("a&nbsp;b")).toBe("a\u00a0b");
  });

  test("decodes Mermaid-style entities without the ampersand", () => {
    expect(decodeMermaidEntities("#quot;x#quot;")).toBe('"x"');
    expect(decodeMermaidEntities("#amp;")).toBe("&");
  });

  test("decodes decimal and hexadecimal numeric entities", () => {
    expect(decodeMermaidEntities("&#169;")).toBe("\u00a9");
    expect(decodeMermaidEntities("&#xA9;")).toBe("\u00a9");
    expect(decodeMermaidEntities("&#x1f600;")).toBe("\u{1f600}");
  });

  test("leaves unknown entities and bare ampersands literal", () => {
    expect(decodeMermaidEntities("&bogus; &copy;")).toBe("&bogus; &copy;");
    expect(decodeMermaidEntities("a & b")).toBe("a & b");
  });

  test("keeps prototype property names literal as entity bodies", () => {
    /*
     * The named-entity table is a plain object, so a lookup without an own
     * property check would resolve `constructor`, `toString`, or
     * `hasOwnProperty` to inherited functions and splice their source into the
     * label. Only own entries decode; everything else stays literal.
     */
    for (const name of [
      "constructor",
      "toString",
      "hasOwnProperty",
      "valueOf",
      "__proto__",
    ]) {
      expect(decodeMermaidEntities(`&${name};`)).toBe(`&${name};`);
      expect(decodeMermaidEntities(`#${name};`)).toBe(`#${name};`);
    }
  });

  test("leaves unrenderable code points literal", () => {
    expect(decodeMermaidEntities("&#0;")).toBe("&#0;");
    expect(decodeMermaidEntities("&#xD800;")).toBe("&#xD800;");
  });

  test("returns markup as plain text, never HTML", () => {
    const decoded: string = decodeMermaidEntities(
      "&lt;img src=x onerror=alert(1)&gt;",
    );
    expect(decoded).toBe("<img src=x onerror=alert(1)>");

    const container: HTMLDivElement = document.createElement("div");
    container.textContent = decoded;
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("decodeMermaidEntities hostile bodies", () => {
  const HASHES: string = "#".repeat(50_000);

  test("keeps a 50,000-hash entity literal without throwing", () => {
    const source: string = `&${HASHES};`;

    expect(() => decodeMermaidEntities(source)).not.toThrow();
    // Unknown after the hashes are stripped, so the match stays literal.
    expect(decodeMermaidEntities(source)).toBe(source);
  });

  test("decodes a hex entity behind 50,000 leading hashes iteratively", () => {
    const startedAt: number = performance.now();
    const htmlStyle: string = decodeMermaidEntities(`&${HASHES}x41;`);
    const mermaidStyle: string = decodeMermaidEntities(`${HASHES}x41;`);
    const duration: number = performance.now() - startedAt;

    expect(htmlStyle).toBe("A");
    expect(mermaidStyle).toBe("A");
    // Linear scanning, not one recursion per leading hash.
    expect(duration).toBeLessThan(1_000);
  });

  test("keeps an unrenderable 50,000-digit code point literal", () => {
    const source: string = `&#${"9".repeat(50_000)};`;

    expect(() => decodeMermaidEntities(source)).not.toThrow();
    expect(decodeMermaidEntities(source)).toBe(source);
  });
});

describe("splitLineBreaks", () => {
  test("splits every <br> spelling case-insensitively", () => {
    expect(splitLineBreaks("a<br>b<br/>c<br />d<BR>e")).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });

  test("keeps text without a break as one piece", () => {
    expect(splitLineBreaks("plain text")).toEqual(["plain text"]);
  });
});

describe("normalizeLabel", () => {
  test("decodes entities, splits breaks, and trims each line", () => {
    expect(normalizeLabel("  one &amp; two <br> three  ")).toEqual([
      "one & two",
      "three",
    ]);
  });

  test("drops leading and trailing empty lines but keeps interior ones", () => {
    expect(normalizeLabel("<br>a<br><br>b<br>")).toEqual(["a", "", "b"]);
  });

  test("returns no lines for empty or whitespace-only labels", () => {
    expect(normalizeLabel("")).toEqual([]);
    expect(normalizeLabel("  <br>  ")).toEqual([]);
  });
});

describe("measureLineWidth", () => {
  test("is deterministic and finite for every line", () => {
    const first: number = measureLineWidth("deterministic", 14, 0.56);
    const second: number = measureLineWidth("deterministic", 14, 0.56);
    expect(first).toBe(second);
    expect(Number.isFinite(first)).toBe(true);
    expect(first).toBeGreaterThan(0);
  });

  test("returns zero for an empty line", () => {
    expect(measureLineWidth("", 14, 0.56)).toBe(0);
  });

  test("grows with the number of glyphs and weights narrow below wide", () => {
    expect(measureLineWidth("abc", 10, 1)).toBeGreaterThan(
      measureLineWidth("ab", 10, 1),
    );
    expect(measureLineWidth("i", 10, 1)).toBeLessThan(
      measureLineWidth("m", 10, 1),
    );
  });
});

describe("wrapLine", () => {
  test("wraps at word boundaries within the maximum width", () => {
    expect(wrapLine("aaa bbb ccc", WRAP)).toEqual(["aaa", "bbb", "ccc"]);
  });

  test("breaks a token that is wider than the maximum", () => {
    expect(wrapLine("abcdef", NARROW)).toEqual(["ab", "cd", "ef"]);
  });

  test("does not split on a decoded non-breaking space", () => {
    expect(wrapLine("a\u00a0b c", { ...WRAP, maxWidth: 30 })).toEqual([
      "a\u00a0b",
      "c",
    ]);
  });

  test("returns the line unchanged when there is nothing to wrap", () => {
    expect(wrapLine("", WRAP)).toEqual([""]);
    expect(wrapLine("kept as is", { ...WRAP, maxWidth: 0 })).toEqual([
      "kept as is",
    ]);
  });

  test("is deterministic for repeated input", () => {
    const input: string = "alpha beta gamma delta epsilon";
    expect(wrapLine(input, WRAP)).toEqual(wrapLine(input, WRAP));
  });

  test("never emits a line wider than the limit", () => {
    const lines: readonly string[] = wrapLine(
      "supercalifragilisticexpialidocious",
      WRAP,
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(
        measureLineWidth(line, WRAP.fontSize, WRAP.charWidth),
      ).toBeLessThanOrEqual(WRAP.maxWidth + 1e-9);
    }
  });
});

describe("wrapLines", () => {
  test("wraps each fixed line independently and concatenates the result", () => {
    expect(wrapLines(["aaa bbb ccc", "ok"], WRAP)).toEqual([
      "aaa",
      "bbb",
      "ccc",
      "ok",
    ]);
  });

  test("returns one empty line for no input", () => {
    expect(wrapLines([], WRAP)).toEqual([""]);
  });
});

describe("measureBlock", () => {
  test("takes the widest line and counts line heights", () => {
    const block: TextBlock = measureBlock(["aa", "aaaa", "a"], 10, 16, 1);
    expect(block.lines).toEqual(["aa", "aaaa", "a"]);
    expect(block.width).toBe(measureLineWidth("aaaa", 10, 1));
    expect(block.height).toBe(48);
  });
});

describe("layoutText", () => {
  test("normalizes breaks before wrapping and measuring", () => {
    const block: TextBlock = layoutText("first<br>second", {
      ...ROOMY,
      lineHeight: 16,
    });
    expect(block.lines).toEqual(["first", "second"]);
    expect(block.height).toBe(32);
  });

  test("keeps markdown markers literal", () => {
    expect(
      layoutText("**bold** and _em_", { ...ROOMY, lineHeight: 16 }).lines,
    ).toEqual(["**bold** and _em_"]);
  });

  test("handles an empty label as one empty line", () => {
    const block: TextBlock = layoutText("", { ...ROOMY, lineHeight: 16 });
    expect(block.lines).toEqual([""]);
    expect(block.width).toBe(0);
    expect(block.height).toBe(16);
  });

  test("is deterministic for repeated input", () => {
    const options = { ...ROOMY, lineHeight: 16 };
    expect(layoutText("a<br>b", options)).toEqual(layoutText("a<br>b", options));
  });
});
