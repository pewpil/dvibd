import { readFileSync } from "node:fs";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import StateView from "./StateView";
import { layoutState } from "../lib/state/layout";
import type { StateLayout, StatePositionedTransition } from "../lib/state/layout";
import { parseMermaidState } from "../lib/state/parse-mermaid";
import type { StateDocument, StateParseResult } from "../lib/state/types";
import { markerNodeId, stateNodeId } from "../lib/navigation/state";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/StateView.module.css";

const SOURCE: string = [
  "stateDiagram-v2",
  "  [*] --> Idle",
  '  state "Waiting for the next event" as Idle',
  '  state "Line one<br>Line two" as Multi',
  "  Idle --> Busy: event arrives",
  "  state Busy {",
  "    [*] --> Working",
  "    Working --> Done",
  "  }",
  "  Busy --> c",
  "  state c <<choice>>",
  "  c --> Idle: retry",
  "  c --> [*]: stop",
  "  state f <<fork>>",
  "  Idle --> f",
  "  state j <<join>>",
  "  f --> j",
  "  j --> Multi",
  "  note right of Busy",
  "    Stream stays open",
  "  end note",
  "  note left of Idle : Idle note",
].join("\n");

function documentOf(source: string): StateDocument {
  const result: StateParseResult = parseMermaidState(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function layoutOf(source: string = SOURCE): StateLayout {
  return layoutState(documentOf(source));
}

function renderView(
  layout: StateLayout = layoutOf(),
  slug: string = "test-slug",
  title: string = "Test state diagram",
  selection?: GraphSelection,
): ReturnType<typeof render> {
  return render(() => (
    <StateView
      layout={layout}
      title={title}
      slug={slug}
      selection={selection}
    />
  ));
}

function svgOf(container: HTMLElement): SVGSVGElement {
  const svg: SVGSVGElement | null = container.querySelector("svg");
  if (svg === null) {
    throw new Error("Expected the state SVG");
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

describe("StateView", () => {
  test("renders an accessible image with a title and a summary description", () => {
    const layout: StateLayout = layoutOf();
    const { getByRole } = renderView(layout);

    const image: SVGSVGElement = getByRole("img", {
      name: "Test state diagram",
    }) as unknown as SVGSVGElement;

    expect(image.tagName.toLowerCase()).toBe("svg");
    expect(image).toHaveAttribute("width", String(layout.width));
    expect(image).toHaveAttribute("height", String(layout.height));
    expect(image.querySelector("title")).toHaveTextContent(
      "Test state diagram",
    );
    const desc: string = image.querySelector("desc")?.textContent ?? "";
    expect(desc).toContain(
      `State diagram with ${layout.states.length} states, ${layout.transitions.length} transitions and ${layout.notes.length} notes`,
    );
    expect(desc).toContain("Starts at");
    expect(desc).toContain("Ends at c.");
  });

  test("paints edges, labels, notes, states and markers in that order", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const order: readonly SVGGElement[] = [
      layer(svg, style.edges),
      layer(svg, style.edgeLabels),
      layer(svg, style.notes),
      layer(svg, style.states),
      layer(svg, style.markers),
    ];
    for (let index: number = 1; index < order.length; index += 1) {
      expect(
        order[index - 1].compareDocumentPosition(order[index]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test("draws simple, choice, composite, and pseudo state shapes", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const states: SVGGElement = layer(svg, style.states);

    expect(
      states.querySelectorAll(`polygon[id="${style.stateChoice}"]`),
    ).toHaveLength(1);
    expect(
      states.querySelectorAll(`rect[id="${style.stateCard}"].${style.composite}`),
    ).toHaveLength(1);
    expect(
      states.querySelectorAll(`rect[id="${style.stateCard}"].${style.pseudo}`),
    ).toHaveLength(2);
    // Every state shape keeps an opaque underlay.
    const cards: readonly Element[] = Array.from(
      states.querySelectorAll(
        `rect[id="${style.stateCard}"], polygon[id="${style.stateChoice}"]`,
      ),
    );
    expect(cards.length).toBeGreaterThan(0);
    expect(
      states.querySelectorAll('[data-underlay="true"]'),
    ).toHaveLength(cards.length);
  });

  test("renders fixed label breaks as separate lines", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const lines: readonly string[] = Array.from(
      svg.querySelectorAll<SVGTSpanElement>(
        `text[id="${style.stateLabel}"] tspan`,
      ),
    ).map((line: SVGTSpanElement): string => line.textContent ?? "");
    expect(lines).toContain("Line one");
    expect(lines).toContain("Line two");
  });

  test("renders initial and final markers as accent shapes", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const markers: SVGGElement = layer(svg, style.markers);

    expect(
      markers.querySelectorAll(`circle[id="${style.markerInitial}"]`),
    ).toHaveLength(2);
    expect(
      markers.querySelectorAll(`circle[id="${style.markerFinalRing}"]`),
    ).toHaveLength(1);
    expect(
      markers.querySelectorAll(`circle[id="${style.markerFinalInner}"]`),
    ).toHaveLength(1);
    expect(markers.querySelector("g")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  test("renders transition chips and note cards with their targets", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);

    const chips: readonly Element[] = Array.from(
      svg.querySelectorAll(`rect[id="${style.edgeLabelChip}"]`),
    );
    expect(chips.length).toBeGreaterThan(0);
    const labels: readonly string[] = Array.from(
      svg.querySelectorAll<SVGTextElement>(
        `text[id="${style.edgeLabelText}"]`,
      ),
    ).map((text: SVGTextElement): string => text.textContent ?? "");
    expect(labels).toContain("event arrives");
    expect(labels).toContain("retry");

    const note: Element | null = svg.querySelector(
      `g[id="${style.note}"][data-target="Busy"]`,
    );
    expect(note).not.toBeNull();
    expect(note?.querySelector(`rect[id="${style.noteCard}"]`)).not.toBeNull();
    expect(note?.querySelector(`rect[id="${style.noteUnderlay}"]`)).not.toBeNull();
    expect(note?.textContent).toContain("Stream stays open");
  });

  test("carries the owning transition id on each label group", () => {
    const layout: StateLayout = layoutOf();
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const labelled: readonly StatePositionedTransition[] =
      layout.transitions.filter(
        (transition: StatePositionedTransition): boolean =>
          transition.label !== null,
      );
    expect(labelled.length).toBeGreaterThan(0);

    for (const transition of labelled) {
      const group: SVGGElement | null = svg.querySelector<SVGGElement>(
        `g[id="${style.edgeLabel}"][data-edge-id="${transition.id}"]`,
      );
      expect(group).not.toBeNull();
      const chip: Element | null | undefined = group?.querySelector(
        `rect[id="${style.edgeLabelChip}"]`,
      );
      expect(chip?.closest("[data-edge-id]")).toBe(group);
      const text: Element | null | undefined = group?.querySelector(
        `text[id="${style.edgeLabelText}"]`,
      );
      expect(text?.closest("[data-edge-id]")).toBe(group);
    }
    expect(
      svg.querySelectorAll(`g[id="${style.edgeLabel}"][data-edge-id]`),
    ).toHaveLength(labelled.length);
  });

  test("escapes hostile label text instead of rendering markup", () => {
    const layout: StateLayout = layoutOf(
      'stateDiagram-v2\n  state "Safe <script>alert(1)</script> text" as Hostile\n  Hostile --> Done\n',
    );
    const { container } = renderView(layout, "escape", "Escape");
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelector("script")).toBeNull();
    const pieces: string = Array.from(svg.querySelectorAll("tspan"))
      .map((line: SVGTSpanElement): string => line.textContent ?? "")
      .join(" ");
    expect(pieces).toContain("Safe <script>alert(1)</script> text");
  });

  test("uses unique marker and title ids per slug", () => {
    const layout: StateLayout = layoutOf();
    const first = renderView(layout, "alpha", "Alpha");
    const second = renderView(layout, "beta", "Beta");

    const firstSvg: SVGSVGElement = svgOf(first.container);
    const secondSvg: SVGSVGElement = svgOf(second.container);
    const firstMarker: Element | null = firstSvg.querySelector("marker");
    const secondMarker: Element | null = secondSvg.querySelector("marker");
    expect(firstMarker?.id).toBe("state-arrow-alpha");
    expect(secondMarker?.id).toBe("state-arrow-beta");
    expect(firstSvg.querySelector("title")?.id).toBe("state-title-alpha");
    expect(secondSvg.querySelector("title")?.id).toBe("state-title-beta");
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

  test("marks a selected state without changing its shape", () => {
    const layout: StateLayout = layoutOf();
    const { container } = renderView(
      layout,
      "selected",
      "Selected",
      { kind: "node", id: stateNodeId("Idle") },
    );
    const group: Element | null = container.querySelector(
      `[data-node-id="${stateNodeId("Idle")}"]`,
    );
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-selected")).toBe("true");
    expect(group?.classList.contains(style.stateSelected)).toBe(true);
  });

  test("marks a selected marker with an accent ring", () => {
    const layout: StateLayout = layoutOf();
    const marker = layout.markers[0];
    const { container } = renderView(
      layout,
      "selected",
      "Selected",
      { kind: "node", id: markerNodeId(marker.id) },
    );
    const group: Element | null = container.querySelector(
      `[data-node-id="${markerNodeId(marker.id)}"]`,
    );
    expect(group?.getAttribute("data-selected")).toBe("true");
    expect(
      group?.querySelector(`circle[id="${style.markerSelectionRing}"]`),
    ).not.toBeNull();
  });

  test("marks a selected transition with accent stroke and arrowhead", () => {
    const layout: StateLayout = layoutOf();
    const transition = layout.transitions[0];
    const { container } = renderView(
      layout,
      "selected",
      "Selected",
      { kind: "edge", id: transition.id },
    );
    const group: Element | null = container.querySelector(
      `[data-edge-id="${transition.id}"]`,
    );
    expect(group).not.toBeNull();
    const path: Element | null | undefined = group?.querySelector(
      `path[id="${style.edge}"]`,
    );
    expect(path?.classList.contains(style.edgeSelected)).toBe(true);
    expect(path?.getAttribute("marker-end")).toContain("accent");
    expect(group?.querySelector(`path[id="${style.edgeHit}"]`)).not.toBeNull();
  });

  test("keeps the stylesheet on tokens without raw colours", () => {
    const css: string = readFileSync(
      "src/styles/components/StateView.module.css",
      "utf8",
    );
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/i);
  });

  test("keeps label pointer events in the CSS contract", () => {
    const css: string = readFileSync(
      "src/styles/components/StateView.module.css",
      "utf8",
    );
    expect(css).toMatch(
      /& > g#edgeLabels > g#edgeLabel \{[\s\S]*?pointer-events: auto;/,
    );
  });

  test("renders without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderView();
        flush();
      },
      { scenario: "state-view", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
