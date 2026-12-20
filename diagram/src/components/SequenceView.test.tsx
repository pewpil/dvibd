import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import SequenceView from "./SequenceView";
import { layoutSequence } from "../lib/sequence/layout";
import { DEFAULT_SEQUENCE_METRICS } from "../lib/sequence/metrics";
import { parseMermaidSequence } from "../lib/sequence/parse-mermaid";
import type {
  SequenceLayout,
  SequenceParseResult,
  SequencePositionedMessage,
} from "../lib/sequence/types";
import style from "../styles/components/SequenceView.module.css";

const SOURCE: string = [
  "sequenceDiagram",
  "  autonumber",
  "  actor Browser",
  "  participant Server as Application server<br/>handles requests",
  "  participant DB as PostgreSQL",
  "  Browser->>Server: GET /items",
  "  Server->>DB: select items",
  "  DB-->>Server: rows",
  "  Server-->>Browser: 200 OK",
  "  Server->>Server: serialize",
  "  Note over Browser,Server: One request",
  "  alt cache hit",
  "    Server-->>Browser: cached",
  "  else cache miss",
  "    Server->>DB: query again",
  "    opt slow query",
  "      Note over DB: retry",
  "    end",
  "  end",
  "  rect rgb(1,2,3)",
  "    Browser->>Server: next",
  "  end",
].join("\n");

const INJECTION: string = [
  "sequenceDiagram",
  "  participant P as <img>",
  '  P->>Q: <script>alert(1)</script> & "quoted"',
].join("\n");

function layoutOf(source: string): SequenceLayout {
  const result: SequenceParseResult = parseMermaidSequence(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return layoutSequence(result.document, DEFAULT_SEQUENCE_METRICS);
}

function renderView(
  layout: SequenceLayout = layoutOf(SOURCE),
  slug: string = "test-slug",
  title: string = "Test sequence",
): ReturnType<typeof render> {
  return render(() => (
    <SequenceView layout={layout} title={title} slug={slug} />
  ));
}

function svgOf(container: HTMLElement): SVGSVGElement {
  const svg: SVGSVGElement | null = container.querySelector("svg");
  if (svg === null) {
    throw new Error("Expected the sequence SVG");
  }
  return svg;
}

function layer(svg: SVGSVGElement, id: string): SVGGElement {
  const found: SVGGElement | null = svg.querySelector<SVGGElement>(
    `g[id="${id}"]`,
  );
  if (found === null) {
    throw new Error(`Expected the ${id} layer`);
  }
  return found;
}

afterEach(() => {
  cleanup();
});

describe("SequenceView", () => {
  test("renders an accessible image with a title and a summary description", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const { getByRole } = renderView(layout, "test-slug", "Test sequence");

    const image: SVGSVGElement = getByRole("img", {
      name: "Test sequence",
    }) as unknown as SVGSVGElement;

    expect(image.tagName.toLowerCase()).toBe("svg");
    expect(image).toHaveAttribute("width", String(layout.width));
    expect(image).toHaveAttribute("height", String(layout.height));
    expect(image).toHaveAttribute("role", "img");
    expect(image.querySelector("title")).toHaveTextContent("Test sequence");
    const desc: string = image.querySelector("desc")?.textContent ?? "";
    expect(desc).toContain("Sequence diagram with 3 participants");
    expect(desc).toContain("Alt: cache hit");
  });

  test("paints layers in reading order", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const order: readonly SVGGElement[] = [
      layer(svg, style.rects),
      layer(svg, style.blocks),
      layer(svg, style.lifelines),
      layer(svg, style.blockLabels),
      layer(svg, style.notes),
      layer(svg, style.messages),
      layer(svg, style.participants),
    ];
    for (let index: number = 1; index < order.length; index += 1) {
      expect(
        order[index - 1].compareDocumentPosition(order[index]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test("distinguishes solid and dashed messages", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const byPath: Map<string, SequencePositionedMessage> = new Map<
      string,
      SequencePositionedMessage
    >();
    for (const message of layout.messages) {
      byPath.set(message.path, message);
    }
    const paths: readonly SVGPathElement[] = Array.from(
      svg.querySelectorAll<SVGPathElement>(`path[id="${style.messageLine}"]`),
    );
    expect(paths).toHaveLength(layout.messages.length);
    for (const path of paths) {
      const message: SequencePositionedMessage | undefined = byPath.get(
        path.getAttribute("d") ?? "",
      );
      expect(message).toBeDefined();
      expect(path.classList.contains(style.messageDashed)).toBe(
        message?.line === "dashed",
      );
    }
    expect(
      paths.filter((path: SVGPathElement): boolean =>
        path.classList.contains(style.messageDashed),
      ).length,
    ).toBeGreaterThan(0);
    expect(
      paths.filter((path: SVGPathElement): boolean =>
        path.classList.contains(style.messageDashed),
      ).length,
    ).toBeLessThan(paths.length);
  });

  test("marks a self message loop", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const self: SequencePositionedMessage | undefined = layout.messages.find(
      (message: SequencePositionedMessage): boolean => message.self,
    );
    if (self === undefined) {
      throw new Error("Expected a self message");
    }
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const path: SVGPathElement | null = svg.querySelector<SVGPathElement>(
      `path[d="${self.path}"]`,
    );
    expect(path).not.toBeNull();
    expect(path?.classList.contains(style.messageSelf)).toBe(true);
    expect(self.path).toContain("V");
  });

  test("renders notes, block tags, and rect bands from the layout", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelectorAll(`g[id="${style.note}"]`)).toHaveLength(
      layout.notes.length,
    );
    expect(svg.querySelectorAll(`g[id="${style.blockTag}"]`)).toHaveLength(
      layout.blocks.length,
    );
    expect(svg.querySelectorAll(`rect[id="${style.rectBand}"]`)).toHaveLength(
      layout.rects.length,
    );
    expect(svg.querySelectorAll(`g[id="${style.blockDivider}"]`).length).toBeGreaterThan(0);
  });

  test("renders participant headers and only actor glyphs for actors", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelectorAll(`g[id="${style.participant}"]`)).toHaveLength(
      layout.participants.length,
    );
    const actors: number = layout.participants.filter(
      (participant): boolean => participant.kind === "actor",
    ).length;
    expect(actors).toBe(1);
    expect(svg.querySelectorAll(`g[id="${style.actorGlyph}"]`)).toHaveLength(
      actors,
    );
    expect(
      svg.querySelector(`g[id="${style.actorGlyph}"]`)?.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  test("renders a number badge for every autonumbered message", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const badges: readonly Element[] = Array.from(
      svg.querySelectorAll(`g[id="${style.numberBadge}"]`),
    );
    expect(badges).toHaveLength(
      layout.messages.filter(
        (message: SequencePositionedMessage): boolean => message.number !== null,
      ).length,
    );
    expect(
      badges.map((badge: Element): string | null =>
        badge.querySelector(`text[id="${style.numberBadgeText}"]`)?.textContent ?? null,
      ),
    ).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  test("uses stable marker and title ids per slug", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const first = renderView(layout, "alpha", "Alpha");
    const second = renderView(layout, "beta", "Beta");
    const firstSvg: SVGSVGElement = svgOf(first.container);
    const secondSvg: SVGSVGElement = svgOf(second.container);
    const firstMarkers: readonly string[] = Array.from(
      firstSvg.querySelectorAll("marker"),
    ).map((marker: Element): string => marker.id);
    const secondMarkers: readonly string[] = Array.from(
      secondSvg.querySelectorAll("marker"),
    ).map((marker: Element): string => marker.id);
    expect(firstMarkers).toEqual([
      "seq-arrow-solid-alpha",
      "seq-arrow-open-alpha",
    ]);
    expect(secondMarkers).toEqual([
      "seq-arrow-solid-beta",
      "seq-arrow-open-beta",
    ]);
    expect(firstSvg.querySelector("title")?.id).toBe("seq-title-alpha");
    expect(secondSvg.querySelector("title")?.id).toBe("seq-title-beta");
    expect(firstSvg.querySelector("desc")?.id).toBe("seq-desc-alpha");
    expect(secondSvg.querySelector("desc")?.id).toBe("seq-desc-beta");
  });

  test("renders labels as text, never as markup", () => {
    const layout: SequenceLayout = layoutOf(INJECTION);
    const { container } = renderView(layout);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain("<img>");
  });

  test("writes no raw colour attributes", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    for (const element of Array.from(svg.querySelectorAll("*"))) {
      for (const attribute of ["fill", "stroke", "color"]) {
        const value: string | null = element.getAttribute(attribute);
        if (value !== null) {
          expect(value).not.toMatch(/#[0-9a-f]{3,8}/i);
        }
      }
    }
  });

  test("renders an empty sequence without rows", () => {
    const layout: SequenceLayout = layoutOf("sequenceDiagram");
    const { container, getByRole } = renderView(layout, "empty", "Empty");
    expect(getByRole("img", { name: "Empty" })).toBeDefined();
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelectorAll(`g[id="${style.message}"]`)).toHaveLength(0);
    expect(svg.querySelectorAll(`g[id="${style.participant}"]`)).toHaveLength(0);
    expect(svg.querySelector("desc")).toHaveTextContent(
      "0 participants, 0 messages",
    );
  });

  test("renders without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderView();
        flush();
      },
      { scenario: "sequence-view", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
