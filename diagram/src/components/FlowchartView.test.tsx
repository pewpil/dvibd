import { readFileSync } from "node:fs";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import FlowchartView from "./FlowchartView";
import { layoutFlowchart } from "../lib/flowchart/layout";
import { DEFAULT_FLOW_METRICS } from "../lib/flowchart/metrics";
import { parseMermaidFlowchart } from "../lib/flowchart/parse-mermaid";
import type {
  FlowDocument,
  FlowLayout,
  FlowParseResult,
  FlowPositionedEdge,
  FlowPositionedNode,
} from "../lib/flowchart/types";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/FlowchartView.module.css";

const SOURCE: string = [
  "flowchart TB",
  "  subgraph one[Group One]",
  "    A[Start] --> B{Decision}",
  "  end",
  "  B -->|yes| C[(Database)]",
  "  B -.-> D[Done]",
].join("\n");

function layoutOf(source: string): FlowLayout {
  const result: FlowParseResult = parseMermaidFlowchart(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return layoutFlowchart(result.document, DEFAULT_FLOW_METRICS);
}

function renderView(
  layout: FlowLayout = layoutOf(SOURCE),
  slug: string = "test-slug",
  title: string = "Test diagram",
  selection?: GraphSelection,
): ReturnType<typeof render> {
  return render(() => (
    <FlowchartView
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
    throw new Error("Expected the flowchart SVG");
  }
  return svg;
}

function groupFor(svg: SVGSVGElement, label: string): SVGGElement {
  const text: SVGTextElement | undefined = Array.from(
    svg.querySelectorAll("text"),
  ).find((candidate: SVGTextElement): boolean =>
    (candidate.textContent ?? "").includes(label),
  );
  if (text === undefined) {
    throw new Error(`Expected a text node for ${label}`);
  }
  const group: SVGGElement | null = text.closest("g");
  if (group === null) {
    throw new Error(`Expected a group around ${label}`);
  }
  return group;
}

function foreground(group: SVGGElement, selector: string): Element[] {
  return Array.from(group.querySelectorAll(selector)).filter(
    (element: Element): boolean =>
      element.getAttribute("data-underlay") !== "true",
  );
}

afterEach(() => {
  cleanup();
});

describe("FlowchartView", () => {
  test("renders an accessible image with a title and a summary description", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const { getByRole } = renderView(layout);

    const image: SVGSVGElement = getByRole("img", {
      name: "Test diagram",
    }) as unknown as SVGSVGElement;

    expect(image.tagName.toLowerCase()).toBe("svg");
    expect(image).toHaveAttribute("width", String(layout.width));
    expect(image).toHaveAttribute("height", String(layout.height));
    expect(image.querySelector("title")).toHaveTextContent("Test diagram");
    expect(image.querySelector("desc")).toHaveTextContent(
      `Flowchart with ${layout.nodes.length} nodes and ${layout.edges.length} edges, rendered from Mermaid source.`,
    );
  });

  test("draws rectangle, diamond, and cylinder node shapes", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const nodeOf = (id: string): FlowPositionedNode => {
      const node: FlowPositionedNode | undefined = layout.nodes.find(
        (candidate: FlowPositionedNode): boolean => candidate.id === id,
      );
      if (node === undefined) {
        throw new Error(`Expected a positioned node ${id}`);
      }
      return node;
    };
    const underlayOf = (group: SVGGElement): SVGElement => {
      const underlay: SVGElement | null = group.querySelector<SVGElement>(
        '[data-underlay="true"]',
      );
      if (underlay === null) {
        throw new Error("Expected an opaque underlay");
      }
      return underlay;
    };

    const start: FlowPositionedNode = nodeOf("A");
    const process: SVGGElement = groupFor(svg, "Start");
    const processRects: Element[] = foreground(process, "rect");
    expect(processRects).toHaveLength(1);
    expect(foreground(process, "polygon")).toHaveLength(0);
    const processRect: Element = processRects[0];
    expect(processRect.id).toBe(style.nodeProcess);
    expect(Number(processRect.getAttribute("x"))).toBeCloseTo(start.x, 6);
    expect(Number(processRect.getAttribute("y"))).toBeCloseTo(start.y, 6);
    expect(Number(processRect.getAttribute("width"))).toBeCloseTo(start.width, 6);
    expect(Number(processRect.getAttribute("height"))).toBeCloseTo(start.height, 6);
    const processUnderlay: SVGElement = underlayOf(process);
    expect(processUnderlay.id).toBe(style.nodeUnderlay);
    expect(processUnderlay.getAttribute("width")).toBe(
      processRect.getAttribute("width"),
    );
    expect(processUnderlay.getAttribute("height")).toBe(
      processRect.getAttribute("height"),
    );

    const decisionNode: FlowPositionedNode = nodeOf("B");
    const decision: SVGGElement = groupFor(svg, "Decision");
    const decisionPolygons: Element[] = foreground(decision, "polygon");
    expect(decisionPolygons).toHaveLength(1);
    expect(foreground(decision, "rect")).toHaveLength(0);
    const decisionPolygon: Element = decisionPolygons[0];
    expect(decisionPolygon.id).toBe(style.nodeDecision);
    const diamondXs: number[] = (decisionPolygon.getAttribute("points") ?? "")
      .trim()
      .split(/\s+/)
      .map((pair: string): number => Number(pair.split(",")[0]));
    const diamondYs: number[] = (decisionPolygon.getAttribute("points") ?? "")
      .trim()
      .split(/\s+/)
      .map((pair: string): number => Number(pair.split(",")[1]));
    expect(Math.min(...diamondXs)).toBeCloseTo(decisionNode.x, 6);
    expect(Math.max(...diamondXs)).toBeCloseTo(decisionNode.x + decisionNode.width, 6);
    expect(Math.min(...diamondYs)).toBeCloseTo(decisionNode.y, 6);
    expect(Math.max(...diamondYs)).toBeCloseTo(decisionNode.y + decisionNode.height, 6);
    expect(underlayOf(decision).getAttribute("points")).toBe(
      decisionPolygon.getAttribute("points"),
    );

    const database: SVGGElement = groupFor(svg, "Database");
    const databasePaths: Element[] = foreground(database, "path");
    expect(databasePaths).toHaveLength(2);
    expect(databasePaths[0].id).toBe(style.nodeDatabase);
    expect(databasePaths[1].id).toBe(style.nodeDatabaseRim);
    const body: string = databasePaths[0].getAttribute("d") ?? "";
    expect(body.startsWith("M ")).toBe(true);
    expect(body).toContain("A ");
    expect(body).not.toContain("NaN");
    expect(databasePaths[1].getAttribute("d")).not.toBe(body);
    expect(underlayOf(database).getAttribute("d")).toBe(body);
  });

  test("draws a circle node as a round shape with a centred label", () => {
    // The flowchart parser still degrades `(( ))` to a rectangle, so the
    // circle is exercised through the app model directly.
    const document: FlowDocument = {
      direction: "TB",
      title: null,
      nodes: [
        {
          id: "A",
          label: "Round",
          lines: ["Round"],
          shape: "circle",
          groupId: null,
        },
        {
          id: "B",
          label: "Done",
          lines: ["Done"],
          shape: "rectangle",
          groupId: null,
        },
      ],
      edges: [
        {
          id: "e0",
          from: { kind: "node", id: "A" },
          to: { kind: "node", id: "B" },
          label: null,
          lines: [],
          line: "solid",
          arrow: true,
        },
      ],
      groups: [],
    };
    const layout: FlowLayout = layoutFlowchart(document, DEFAULT_FLOW_METRICS);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const node: FlowPositionedNode | undefined = layout.nodes.find(
      (candidate: FlowPositionedNode): boolean => candidate.id === "A",
    );
    if (node === undefined) {
      throw new Error("Expected a positioned node A");
    }

    const group: SVGGElement = groupFor(svg, "Round");
    const rounds: Element[] = foreground(group, "rect");
    expect(rounds).toHaveLength(1);
    const round: Element = rounds[0];
    expect(round.id).toBe(style.nodeProcess);
    expect(Number(round.getAttribute("rx"))).toBeCloseTo(node.width / 2, 6);
    expect(Number(round.getAttribute("ry"))).toBeCloseTo(node.height / 2, 6);
    expect(node.width).toBeCloseTo(node.height, 6);
    const underlay: SVGElement | null = group.querySelector<SVGElement>(
      '[data-underlay="true"]',
    );
    expect(underlay?.getAttribute("rx")).toBe(round.getAttribute("rx"));

    // The transition leaves the drawn circle, not the square's corner.
    const edge: FlowPositionedEdge | undefined = layout.edges[0];
    if (edge === undefined || edge.points.length === 0) {
      throw new Error("Expected a routed edge");
    }
    const first = edge.points[0];
    const distance: number = Math.hypot(
      first.x - (node.x + node.width / 2),
      first.y - (node.y + node.height / 2),
    );
    expect(distance).toBeCloseTo(node.width / 2, 0);
  });

  test("renders node label lines from fixed breaks", () => {
    const layout: FlowLayout = layoutOf(
      "flowchart TB\n  A[Line one<br>Line two] --> B[Done]\n",
    );
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);

    const lines: string[] = Array.from(
      groupFor(svg, "Line one").querySelectorAll("tspan"),
    ).map((line: SVGTSpanElement): string => line.textContent ?? "");
    expect(lines).toEqual(["Line one", "Line two"]);
  });

  test("renders edge labels as chips", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);

    const label: SVGTextElement | undefined = Array.from(
      svg.querySelectorAll("text"),
    ).find((text: SVGTextElement): boolean => text.textContent === "yes");
    expect(label).toBeDefined();
    const group: SVGGElement | null = label?.closest("g") ?? null;
    expect(group?.querySelector("rect")).not.toBeNull();
  });

  test("carries the owning edge id on each label group", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const labelLayer: SVGGElement | null = svg.querySelector<SVGGElement>(
      `g[id="${style.edgeLabels}"]`,
    );
    if (labelLayer === null) {
      throw new Error("Expected the edge label layer");
    }
    const labelled: readonly FlowPositionedEdge[] = layout.edges.filter(
      (edge: FlowPositionedEdge): boolean => edge.label !== null,
    );
    expect(labelled.length).toBeGreaterThan(0);

    for (const edge of labelled) {
      const group: SVGGElement | null = labelLayer.querySelector<SVGGElement>(
        `g[data-edge-id="${edge.id}"]`,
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
    // Only a labelled edge adds a label group: no orphan hit target.
    expect(labelLayer.querySelectorAll("g[data-edge-id]")).toHaveLength(
      labelled.length,
    );
  });

  test("keeps label pointer events in the CSS contract", () => {
    const css: string = readFileSync(
      "src/styles/components/FlowchartView.module.css",
      "utf8",
    );
    expect(css).toMatch(/& > g#edgeLabels > g \{[\s\S]*?pointer-events: auto;/);
  });

  test("keeps solid and dotted edges distinct", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);

    const edges: SVGPathElement[] = Array.from(
      svg.querySelectorAll<SVGPathElement>("path[marker-end]"),
    );
    expect(edges).toHaveLength(3);
    expect(
      edges.filter((edge: SVGPathElement): boolean =>
        edge.classList.contains(style.edgeDotted),
      ),
    ).toHaveLength(1);
  });

  test("renders group frames and titles in their own layers", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);

    const frameLayer: SVGGElement | null = svg.querySelector<SVGGElement>(
      `g[id="${style.groups}"]`,
    );
    expect(frameLayer).not.toBeNull();
    expect(frameLayer?.querySelector("rect")).not.toBeNull();

    const titleLayer: SVGGElement | null = svg.querySelector<SVGGElement>(
      `g[id="${style.groupTitles}"]`,
    );
    expect(titleLayer).not.toBeNull();
    expect(titleLayer?.querySelector("text")).toHaveTextContent("Group One");

    const edgeLayer: SVGGElement | null = svg.querySelector<SVGGElement>(
      `g[id="${style.edges}"]`,
    );
    if (titleLayer === null || edgeLayer === null) {
      throw new Error("Expected the edge and group title layers");
    }
    expect(
      edgeLayer.compareDocumentPosition(titleLayer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test("paints edge labels above edges and below titles and nodes", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);

    const layerOf = (name: string): SVGGElement => {
      const layer: SVGGElement | null = svg.querySelector<SVGGElement>(
        `g[id="${name}"]`,
      );
      if (layer === null) {
        throw new Error(`Expected the ${name} layer`);
      }
      return layer;
    };
    const order: readonly SVGGElement[] = [
      layerOf(style.groups),
      layerOf(style.edges),
      layerOf(style.edgeLabels),
      layerOf(style.groupTitles),
      layerOf(style.nodes),
    ];
    for (let index: number = 1; index < order.length; index += 1) {
      expect(
        order[index - 1].compareDocumentPosition(order[index]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }

    // Each chip is the module-bound rect the stylesheet fills with --bg, so the
    // line under it is covered rather than drawn through the text.
    const chips: readonly SVGRectElement[] = Array.from(
      layerOf(style.edgeLabels).querySelectorAll<SVGRectElement>("rect"),
    );
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      expect(chip.id).toBe(style.edgeLabelChip);
    }
  });

  test("uses unique marker and title ids per slug", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const first = renderView(layout, "alpha", "Alpha");
    const second = renderView(layout, "beta", "Beta");

    const firstSvg: SVGSVGElement = svgOf(first.container);
    const secondSvg: SVGSVGElement = svgOf(second.container);
    expect(firstSvg.querySelector("marker")?.id).toBe("flow-arrow-alpha");
    expect(secondSvg.querySelector("marker")?.id).toBe("flow-arrow-beta");
    expect(
      firstSvg.querySelector("title")?.id,
    ).not.toBe(secondSvg.querySelector("title")?.id);
    expect(
      firstSvg.querySelector("desc")?.id,
    ).not.toBe(secondSvg.querySelector("desc")?.id);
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

  test("exposes selection data and accent styles on the selected node", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const node: FlowPositionedNode = layout.nodes[0];
    const { container } = renderView(layout, "selected", "Selected", {
      kind: "node",
      id: node.id,
    });
    const group: Element | null = container.querySelector(
      `[data-node-id="${node.id}"]`,
    );
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-selected")).toBe("true");
    expect(group?.classList.contains(style.nodeSelected)).toBe(true);
  });

  test("exposes selection data, an accent arrowhead, and a wide hit stroke on the selected edge", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const edge: FlowPositionedEdge = layout.edges[0];
    const { container } = renderView(layout, "selected", "Selected", {
      kind: "edge",
      id: edge.id,
    });
    const group: Element | null = container.querySelector(
      `[data-edge-id="${edge.id}"]`,
    );
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-selected")).toBe("true");
    const visible: Element | null | undefined = group?.querySelector(
      `path[id="${style.edge}"]`,
    );
    expect(visible?.classList.contains(style.edgeSelected)).toBe(true);
    expect(visible?.getAttribute("marker-end")).toContain("accent");
    expect(group?.querySelector(`path[id="${style.edgeHit}"]`)).not.toBeNull();
  });

  test("keeps every node and edge addressable by data id", () => {
    const layout: FlowLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    for (const node of layout.nodes) {
      expect(
        container.querySelector(`[data-node-id="${node.id}"]`),
      ).not.toBeNull();
    }
    for (const edge of layout.edges) {
      expect(
        container.querySelector(`[data-edge-id="${edge.id}"]`),
      ).not.toBeNull();
    }
  });

  test("renders without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderView();
        flush();
      },
      { scenario: "flowchart-view", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
