import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { readFileSync } from "node:fs";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import SequenceView, {
  stickyAltStack,
  stickyGeometry,
  type SequenceStickyAltUnit,
  type SequenceStickyGeometry,
} from "./SequenceView";
import { layoutSequence } from "../lib/sequence/layout";
import { DEFAULT_SEQUENCE_METRICS } from "../lib/sequence/metrics";
import { parseMermaidSequence } from "../lib/sequence/parse-mermaid";
import type {
  SequenceLayout,
  SequenceParseResult,
  SequencePositionedBlock,
  SequencePositionedDivider,
  SequencePositionedMessage,
  SequencePositionedParticipant,
} from "../lib/sequence/types";
import type { GraphSelection } from "../lib/navigation/types";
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

const STICKY_SOURCE: string = [
  "sequenceDiagram",
  "  participant A",
  "  participant B",
  "  A->>B: before",
  "  alt first branch",
  "    A->>B: one",
  "  else second branch",
  "    A->>B: two",
  "  else third branch",
  "    A->>B: three",
  "  end",
  "  A->>B: after",
].join("\n");

function dividerOf(
  overrides: Partial<SequencePositionedDivider> & { readonly y: number },
): SequencePositionedDivider {
  return {
    id: `d-${overrides.y}`,
    blockId: "b0",
    tag: "ELSE",
    label: "",
    lines: [],
    x1: 0,
    x2: 300,
    labelX: 20,
    labelFirstLineY: overrides.y + 10,
    ...overrides,
  };
}

function blockOf(
  overrides: Partial<SequencePositionedBlock> & {
    readonly id: string;
    readonly y: number;
    readonly height: number;
  },
): SequencePositionedBlock {
  return {
    kind: "alt",
    tag: "ALT",
    label: "",
    lines: [],
    depth: 0,
    parentId: null,
    x: 0,
    width: 300,
    headerHeight: 26,
    labelX: 20,
    labelFirstLineY: 10,
    dividers: [],
    ...overrides,
  };
}

interface ViewportOptions {
  readonly scrollTop?: number;
  readonly scale?: number;
  readonly viewportHeight?: number;
  readonly selection?: GraphSelection;
}

interface ViewportRender {
  readonly result: ReturnType<typeof render>;
  readonly viewport: HTMLElement;
  readonly svg: SVGSVGElement;
}

/**
 * Renders the view inside a fake scroll viewport and reports a canvas zoom
 * through the SVG bounding rect, which jsdom otherwise leaves at zero.
 */
function renderInViewport(
  layout: SequenceLayout,
  options: ViewportOptions = {},
): ViewportRender {
  const result: ReturnType<typeof render> = render(() => (
    <div data-diagram-viewport="true">
      <SequenceView
        layout={layout}
        title="Sticky sequence"
        slug="sticky"
        selection={options.selection}
      />
    </div>
  ));
  flush();
  const viewport: HTMLElement | null = result.container.querySelector<HTMLElement>(
    '[data-diagram-viewport="true"]',
  );
  if (viewport === null) {
    throw new Error("Expected the scroll viewport");
  }
  Object.defineProperty(viewport, "clientHeight", {
    configurable: true,
    value: options.viewportHeight ?? 400,
  });
  const svg: SVGSVGElement | null = viewport.querySelector<SVGSVGElement>("svg");
  if (svg === null) {
    throw new Error("Expected the sequence SVG");
  }
  const scale: number = options.scale ?? 1;
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, layout.width * scale, layout.height * scale),
  );
  viewport.scrollTop = options.scrollTop ?? 0;
  fireEvent.scroll(viewport);
  flush();
  return { result, viewport, svg };
}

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
      layer(svg, style.stickyAlts),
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
      "seq-arrow-solid-accent-alpha",
      "seq-arrow-open-accent-alpha",
    ]);
    expect(secondMarkers).toEqual([
      "seq-arrow-solid-beta",
      "seq-arrow-open-beta",
      "seq-arrow-solid-accent-beta",
      "seq-arrow-open-accent-beta",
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

  test("marks a selected participant header and keeps sticky clones aria-hidden", () => {
    const layout: SequenceLayout = layoutOf(STICKY_SOURCE);
    const participant: SequencePositionedParticipant = layout.participants[0];
    const { result } = renderInViewport(layout, {
      scrollTop: 200,
      scale: 2,
      selection: { kind: "node", id: participant.id },
    });

    const header: Element | null = result.container.querySelector(
      `g[data-node-id="${participant.id}"]`,
    );
    expect(header).not.toBeNull();
    expect(header?.getAttribute("data-selected")).toBe("true");
    expect(header?.classList.contains(style.participantSelected)).toBe(true);
    // The selected group is the translated header group itself.
    expect(
      result.container
        .querySelector(`g[id="${style.participants}"]`)
        ?.getAttribute("transform"),
    ).toBe("translate(0 56)");
    expect(
      result.container
        .querySelector(`g[id="${style.stickyAlts}"]`)
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  test("marks a selected message with a hit path and an accent arrowhead", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const message: SequencePositionedMessage | undefined = layout.messages.find(
      (candidate: SequencePositionedMessage): boolean =>
        candidate.arrow && !candidate.self,
    );
    if (message === undefined) {
      throw new Error("Expected an arrowed non-self message");
    }
    const { container } = render(() => (
      <SequenceView
        layout={layout}
        title="Selected sequence"
        slug="selected"
        selection={{ kind: "edge", id: message.id }}
      />
    ));
    const group: Element | null = container.querySelector(
      `g[data-edge-id="${message.id}"]`,
    );
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-selected")).toBe("true");
    expect(group?.classList.contains(style.messageSelected)).toBe(true);

    const hit: Element | null | undefined = group?.querySelector(
      `path[id="${style.messageHit}"]`,
    );
    expect(hit?.getAttribute("d")).toBe(message.path);
    const line: Element | null | undefined = group?.querySelector(
      `path[id="${style.messageLine}"]`,
    );
    const marker: string = line?.getAttribute("marker-end") ?? "";
    expect(marker).toContain("accent");
    expect(marker).toContain(message.line === "dashed" ? "open" : "solid");

    // Nothing in the SVG becomes focusable.
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelectorAll("[tabindex]")).toHaveLength(0);
  });

  test("makes each message label part of its message hit target", () => {
    const layout: SequenceLayout = layoutOf(SOURCE);
    const { container } = render(() => (
      <SequenceView layout={layout} title="Label sequence" slug="labels" />
    ));
    const svg: SVGSVGElement = svgOf(container);
    const groups: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.message}"]`),
    );
    expect(groups.length).toBeGreaterThan(0);

    for (const group of groups) {
      expect(group.getAttribute("data-edge-id")).not.toBeNull();
      const label: Element | null = group.querySelector(
        `text[id="${style.messageLabel}"]`,
      );
      expect(label).not.toBeNull();
      expect(label?.closest("[data-edge-id]")).toBe(group);
    }
  });

  test("keeps the non-scaling hit target and accent selection in the CSS contract", () => {
    const css: string = readFileSync(
      "src/styles/components/SequenceView.module.css",
      "utf8",
    );
    expect(css).toMatch(
      /& > path#messageHit \{[\s\S]*?stroke-width: 12;[\s\S]*?pointer-events: stroke;[\s\S]*?vector-effect: non-scaling-stroke;/,
    );
    expect(css).toMatch(
      /@media \(pointer: coarse\) \{[\s\S]*?path#messageHit \{[\s\S]*?stroke-width: 24;/,
    );
    expect(css).toMatch(
      /&\.messageSelected > path#messageLine \{[\s\S]*?stroke: var\(--accent\);[\s\S]*?stroke-width: 2;/,
    );
    expect(css).toMatch(
      /&:hover:not\(\.messageSelected\) > path#messageLine \{[\s\S]*?stroke: var\(--ink\);/,
    );
    expect(css).toMatch(
      /&\.participantSelected > rect#participantBox \{[\s\S]*?stroke: var\(--accent\);[\s\S]*?stroke-width: 2;/,
    );
    expect(css).toMatch(
      /& > g#messages > g#message \{[\s\S]*?& > text#messageLabel \{[\s\S]*?pointer-events: auto;/,
    );
  });

  test("selection changes render without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        const layout: SequenceLayout = layoutOf(SOURCE);
        const [selection, setSelection] = createSignal<GraphSelection>({
          kind: "none",
        });
        render(() => (
          <SequenceView
            layout={layout}
            title="Selection sequence"
            slug="selection"
            selection={selection()}
          />
        ));
        setSelection({ kind: "node", id: layout.participants[0].id });
        flush();
        const message: SequencePositionedMessage | undefined = layout.messages[0];
        if (message !== undefined) {
          setSelection({ kind: "edge", id: message.id });
          flush();
        }
      },
      { scenario: "sequence-selection", attribution: false },
    );

    expectNoDiagnostics(artifact);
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

describe("stickyGeometry", () => {
  test("never translates the participant row at the top", () => {
    const geometry: SequenceStickyGeometry = stickyGeometry({
      scrollTop: 0,
      viewportHeight: 400,
      scale: 2,
      naturalHeaderTop: 48,
      headerHeight: 36,
    });
    expect(geometry.participantOffset).toBe(0);
    expect(geometry.participantTop).toBe(48);
    expect(geometry.anchor).toBe(48 + 36 + 4);
    expect(geometry.visibleTop).toBe(0);
    expect(geometry.visibleBottom).toBe(200);
  });

  test("pins the row at the screen inset once scrolled", () => {
    const geometry: SequenceStickyGeometry = stickyGeometry({
      scrollTop: 200,
      viewportHeight: 400,
      scale: 2,
      naturalHeaderTop: 48,
      headerHeight: 36,
    });
    expect(geometry.visibleTop).toBe(100);
    expect(geometry.participantTop).toBe(104);
    expect(geometry.participantOffset).toBe(56);
    expect(geometry.anchor).toBe(104 + 36 + 4);
  });

  test("normalizes non-finite input", () => {
    for (const scale of [0, Number.NaN, -2]) {
      const geometry: SequenceStickyGeometry = stickyGeometry({
        scrollTop: Number.NaN,
        viewportHeight: Number.NaN,
        scale,
        naturalHeaderTop: 10,
        headerHeight: Number.NaN,
      });
      expect(geometry.visibleTop).toBe(0);
      expect(geometry.participantOffset).toBe(0);
      expect(geometry.anchor).toBe(18);
      for (const value of Object.values(geometry)) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  });
});

describe("stickyAltStack", () => {
  const stack = (
    blocks: readonly SequencePositionedBlock[],
    anchor: number,
    scrollTop: number = 200,
  ): readonly SequenceStickyAltUnit[] =>
    stickyAltStack({
      blocks,
      anchor,
      gap: 8,
      scrollTop,
      metrics: DEFAULT_SEQUENCE_METRICS,
    });

  test("returns nothing at the top or for a non-alt block", () => {
    const alt: SequencePositionedBlock = blockOf({ id: "b0", y: 100, height: 400 });
    expect(stack([alt], 200, 0)).toEqual([]);
    expect(
      stack(
        [blockOf({ id: "b1", y: 100, height: 400, kind: "opt", tag: "OPT" })],
        200,
      ),
    ).toEqual([]);
  });

  test("pins an alt before its first else", () => {
    const alt: SequencePositionedBlock = blockOf({
      id: "b0",
      y: 100,
      height: 400,
      dividers: [dividerOf({ y: 250 })],
    });
    const units: readonly SequenceStickyAltUnit[] = stack([alt], 200);
    expect(units).toHaveLength(1);
    expect(units[0].blockId).toBe("b0");
    expect(units[0].y).toBe(200);
    expect(units[0].divider).toBeNull();
    expect(units[0].height).toBe(26);
  });

  test("selects the last reached else and pins it under the alt", () => {
    const first: SequencePositionedDivider = dividerOf({
      y: 250,
      label: "first",
      lines: ["first"],
    });
    const second: SequencePositionedDivider = dividerOf({
      y: 350,
      label: "second",
      lines: ["second"],
    });
    const alt: SequencePositionedBlock = blockOf({
      id: "b0",
      y: 100,
      height: 500,
      dividers: [first, second],
    });

    const before: readonly SequenceStickyAltUnit[] = stack([alt], 260);
    expect(before[0].divider?.label).toBe("first");

    const after: readonly SequenceStickyAltUnit[] = stack([alt], 360);
    expect(after[0].divider?.label).toBe("second");
    expect(after[0].dividerY).toBe(after[0].y + after[0].headerHeight);
    expect(after[0].height).toBeGreaterThan(after[0].headerHeight);
  });

  test("stacks nested alts outer to inner", () => {
    const outer: SequencePositionedBlock = blockOf({
      id: "outer",
      y: 100,
      height: 600,
      depth: 0,
    });
    const inner: SequencePositionedBlock = blockOf({
      id: "inner",
      y: 180,
      height: 400,
      depth: 1,
      parentId: "outer",
    });
    const units: readonly SequenceStickyAltUnit[] = stack([inner, outer], 200);
    expect(units.map((unit: SequenceStickyAltUnit): string => unit.blockId)).toEqual([
      "outer",
      "inner",
    ]);
    expect(units[1].y).toBe(units[0].y + units[0].height + 8);
  });

  test("clamps to the block bottom and drops once the block is passed", () => {
    const alt: SequencePositionedBlock = blockOf({ id: "b0", y: 100, height: 200 });
    expect(stack([alt], 290)[0].y).toBe(274);
    expect(stack([alt], 300)).toEqual([]);
  });
});

describe("SequenceView sticky headers", () => {
  test("keeps the natural layout at scrollTop 0", () => {
    const layout: SequenceLayout = layoutOf(STICKY_SOURCE);
    const { result } = renderInViewport(layout, { scrollTop: 0, scale: 2 });
    const participants: Element | null = result.container.querySelector(
      `g[id="${style.participants}"]`,
    );
    expect(participants?.getAttribute("transform")).toBeNull();
    expect(
      result.container.querySelectorAll(`g[id="${style.stickyAlt}"]`),
    ).toHaveLength(0);
  });

  test("pins the participant row with an opaque underlay while scrolled", () => {
    const layout: SequenceLayout = layoutOf(STICKY_SOURCE);
    const { result } = renderInViewport(layout, { scrollTop: 200, scale: 2 });
    const participants: Element | null = result.container.querySelector(
      `g[id="${style.participants}"]`,
    );
    expect(participants?.getAttribute("transform")).toBe("translate(0 56)");
    expect(
      result.container.querySelectorAll(`rect[id="${style.participantUnderlay}"]`),
    ).toHaveLength(layout.participants.length);
  });

  test("pins the alt header with its active else row, then scrolls out", () => {
    const layout: SequenceLayout = layoutOf(STICKY_SOURCE);
    const alt: SequencePositionedBlock | undefined = layout.blocks.find(
      (block: SequencePositionedBlock): boolean => block.kind === "alt",
    );
    if (alt === undefined) {
      throw new Error("Expected an alt block");
    }
    const { result, viewport } = renderInViewport(layout, { scale: 1 });

    // With one 36-high participant row and an 8 gap, anchor = scrollTop + 52.
    const scrollToAnchor = (anchor: number): void => {
      viewport.scrollTop = Math.max(1, anchor - 52);
      fireEvent.scroll(viewport);
      flush();
    };

    scrollToAnchor(alt.dividers[0].y + 1);
    let clones: NodeListOf<Element> = result.container.querySelectorAll(
      `g[id="${style.stickyAlt}"]`,
    );
    expect(clones).toHaveLength(1);
    expect(
      clones[0].querySelector(`g[id="${style.stickyDivider}"]`),
    ).not.toBeNull();
    expect(clones[0].textContent).toContain(alt.dividers[0].label);
    expect(
      result.container.querySelector(`g[id="${style.blockTag}"]`)?.textContent,
    ).toContain(alt.label);
    expect(
      result.container
        .querySelector(`g[id="${style.stickyAlts}"]`)
        ?.getAttribute("aria-hidden"),
    ).toBe("true");

    const lastDivider: SequencePositionedDivider =
      alt.dividers[alt.dividers.length - 1];
    scrollToAnchor(lastDivider.y + 1);
    clones = result.container.querySelectorAll(`g[id="${style.stickyAlt}"]`);
    expect(clones).toHaveLength(1);
    expect(clones[0].textContent).toContain(lastDivider.label);
    expect(clones[0].textContent).not.toContain(alt.dividers[0].label);

    viewport.scrollTop = alt.y + alt.height + 100;
    fireEvent.scroll(viewport);
    flush();
    expect(
      result.container.querySelectorAll(`g[id="${style.stickyAlt}"]`),
    ).toHaveLength(0);
    expect(
      result.container
        .querySelector(`g[id="${style.participants}"]`)
        ?.getAttribute("transform"),
    ).not.toBeNull();
  });

  test("recalculates the sticky offset when the canvas zoom changes", async () => {
    const layout: SequenceLayout = layoutOf(STICKY_SOURCE);
    const { result, svg } = renderInViewport(layout, {
      scrollTop: 200,
      scale: 2,
    });
    const participants: Element | null = result.container.querySelector(
      `g[id="${style.participants}"]`,
    );
    expect(participants?.getAttribute("transform")).toBe("translate(0 56)");

    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, layout.width, layout.height),
    );
    const scaler: HTMLElement | null = svg.parentElement?.parentElement ?? null;
    if (scaler === null) {
      throw new Error("Expected the scaler");
    }
    scaler.style.transform = "scale(1)";

    await vi.waitFor(() =>
      expect(participants?.getAttribute("transform")).toBe("translate(0 160)"),
    );
  });

  test("sticky scrolling produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        const layout: SequenceLayout = layoutOf(STICKY_SOURCE);
        const { viewport } = renderInViewport(layout, {
          scrollTop: 200,
          scale: 2,
        });
        const alt: SequencePositionedBlock | undefined = layout.blocks.find(
          (block: SequencePositionedBlock): boolean => block.kind === "alt",
        );
        if (alt !== undefined) {
          viewport.scrollTop = alt.dividers[0]?.y ?? 300;
          fireEvent.scroll(viewport);
          flush();
        }
      },
      { scenario: "sequence-sticky", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
