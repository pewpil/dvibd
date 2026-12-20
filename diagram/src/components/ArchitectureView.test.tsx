import { readFileSync } from "node:fs";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import ArchitectureView from "./ArchitectureView";
import { layoutArchitecture } from "../lib/architecture/layout";
import { parseMermaidArchitecture } from "../lib/architecture/parse-mermaid";
import type {
  ArchitectureLayout,
  ArchitectureParseResult,
  ArchitecturePositionedEdge,
} from "../lib/architecture/types";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/ArchitectureView.module.css";

const SOURCE: string = [
  "architecture-beta",
  "  group dev(server)[Development]",
  "  group prod(cloud)[Production]",
  "  service web(internet)[Web app] in dev",
  "  service api(server)[API] in dev",
  "  service cache(disk)[Cache] in dev",
  "  service db(database)[Database] in prod",
  "  service weird(widget)[Widget service] in prod",
  "  service plain[Plain card]",
  "  junction hub in dev",
  "  web:R -- L:api",
  "  api:B --> T:db",
  "  cache:L <-- R:hub",
  "  hub:T <--> B:weird",
].join("\n");

function layoutOf(source: string): ArchitectureLayout {
  const result: ArchitectureParseResult = parseMermaidArchitecture(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return layoutArchitecture(result.document);
}

function renderView(
  layout: ArchitectureLayout = layoutOf(SOURCE),
  slug: string = "test-slug",
  title: string = "Test architecture",
  selection?: GraphSelection,
): ReturnType<typeof render> {
  return render(() => (
    <ArchitectureView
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
    throw new Error("Expected the architecture SVG");
  }
  return svg;
}

afterEach(() => {
  cleanup();
});

describe("ArchitectureView", () => {
  test("renders an accessible image with a title and a summary description", () => {
    const layout: ArchitectureLayout = layoutOf(SOURCE);
    const { getByRole } = renderView(layout);
    const image: SVGSVGElement = getByRole("img", {
      name: "Test architecture",
    }) as unknown as SVGSVGElement;

    expect(image.tagName.toLowerCase()).toBe("svg");
    expect(image).toHaveAttribute("width", String(layout.width));
    expect(image).toHaveAttribute("height", String(layout.height));
    expect(image).toHaveAttribute(
      "viewBox",
      `0 0 ${layout.width} ${layout.height}`,
    );
    expect(image.querySelector("title")).toHaveTextContent("Test architecture");
    expect(image.querySelector("desc")).toHaveTextContent(
      `Architecture diagram with ${layout.groups.length} groups, ${layout.services.length} services, and ${layout.edges.length} connections, rendered from Mermaid source.`,
    );
  });

  test("draws labelled group regions and service cards", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);

    const regions: Element[] = Array.from(svg.querySelectorAll('g[role="group"]'));
    expect(regions.length).toBe(2);
    const labels: readonly (string | null)[] = regions.map(
      (region: Element): string | null => region.getAttribute("aria-label"),
    );
    expect(labels).toEqual(["Development", "Production"]);

    const frames: NodeListOf<Element> = svg.querySelectorAll("rect");
    expect(frames.length).toBeGreaterThanOrEqual(2);

    for (const title of [
      "Development",
      "Production",
      "Web app",
      "API",
      "Cache",
      "Database",
      "Widget service",
      "Plain card",
    ]) {
      expect(svg.textContent).toContain(title);
    }
  });

  test("keeps group titles above edges and below services", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const layers: string[] = Array.from(svg.children)
      .filter(
        (child: Element): boolean => child.tagName.toLowerCase() === "g",
      )
      .map((child: Element): string => child.id);

    const edges: number = layers.indexOf(style.edges);
    const titles: number = layers.indexOf(style.groupTitles);
    const services: number = layers.indexOf(style.services);

    expect(edges).toBeGreaterThanOrEqual(0);
    expect(edges).toBeLessThan(titles);
    expect(titles).toBeLessThan(services);
  });

  test("renders plain group titles with no band, halo, or stroke", () => {
    const layout: ArchitectureLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const titleGroups: Element[] = Array.from(svg.querySelectorAll("g")).filter(
      (element: Element): boolean => element.id === style.groupTitle,
    );
    expect(titleGroups).toHaveLength(layout.groups.length);

    for (const titleGroup of titleGroups) {
      // No rect may blank or back the title row: edges stay visible there.
      expect(titleGroup.querySelectorAll("rect")).toHaveLength(0);
      const children: Element[] = Array.from(titleGroup.children);
      const textIndex: number = children.findIndex(
        (child: Element): boolean => child.id === style.groupTitleText,
      );
      const iconIndex: number = children.findIndex(
        (child: Element): boolean => child.tagName.toLowerCase() === "g",
      );
      expect(textIndex).toBeGreaterThanOrEqual(0);
      if (iconIndex !== -1) {
        expect(iconIndex).toBeLessThan(textIndex);
      }
    }

    // The title is plain ink-soft text: no halo stroke or paint order.
    const css: string = readFileSync(
      "src/styles/components/ArchitectureView.module.css",
      "utf8",
    );
    const start: number = css.indexOf("text#groupTitleText");
    expect(start).toBeGreaterThanOrEqual(0);
    const block: string = css.slice(start, css.indexOf("}", start));
    expect(block).toContain("fill: var(--ink-soft)");
    expect(block).not.toContain("paint-order");
    expect(block).not.toContain("stroke");
    expect(css).not.toContain("groupTitleUnderlay");
    expect(css).not.toContain("groupTitleBand");
  });

  test("keeps the full group title on the region while the title text truncates", () => {
    const source: string =
      "architecture-beta\n  group g(cloud)[A very long group title that cannot fit inside the minimum group width at all]\n";
    const layout: ArchitectureLayout = layoutOf(source);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const titleText: Element | undefined = Array.from(
      svg.querySelectorAll("text"),
    ).find((element: Element): boolean => element.id === style.groupTitleText);

    expect(titleText).toBeDefined();
    expect(titleText?.textContent).toContain("\u2026");
    expect((titleText?.textContent ?? "").length).toBeLessThan(
      layout.groups[0].title.length,
    );
    expect(svg.querySelector('g[role="group"]')).toHaveAttribute(
      "aria-label",
      layout.groups[0].title,
    );
  });

  test("renders one icon per icon-bearing item and the unknown fallback", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const icons: string[] = Array.from(
      svg.querySelectorAll("[data-icon]"),
    ).map((element: Element): string => element.getAttribute("data-icon") ?? "");
    // Five service icons plus the two group title icons.
    expect(icons).toHaveLength(7);
    const counts: Map<string, number> = new Map<string, number>();
    for (const icon of icons) {
      counts.set(icon, (counts.get(icon) ?? 0) + 1);
    }
    expect(icons).toContain("unknown");
    expect(counts.get("internet")).toBe(1);
    expect(counts.get("server")).toBe(2);
    expect(counts.get("disk")).toBe(1);
    expect(counts.get("database")).toBe(1);
    expect(counts.get("cloud")).toBe(1);
    expect(counts.get("unknown")).toBe(1);
  });

  test("binds arrow markers to the routed edges", () => {
    const layout: ArchitectureLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const paths: ArchitecturePositionedEdge[] = [...layout.edges];
    const rendered: Element[] = Array.from(
      svg.querySelectorAll(`path[id="${style.edge}"]`),
    );
    expect(rendered.length).toBe(paths.length);

    const withEnd: number = paths.filter(
      (edge: ArchitecturePositionedEdge): boolean => edge.endArrow,
    ).length;
    const withStart: number = paths.filter(
      (edge: ArchitecturePositionedEdge): boolean => edge.startArrow,
    ).length;
    expect(
      svg.querySelectorAll(`path[id="${style.edge}"][marker-end]`).length,
    ).toBe(withEnd);
    expect(
      svg.querySelectorAll(`path[id="${style.edge}"][marker-start]`).length,
    ).toBe(withStart);
    expect(withEnd).toBeGreaterThan(0);
    expect(withStart).toBeGreaterThan(0);
  });

  test("draws the junction as a dot with a wide hit target", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    expect(
      svg.querySelectorAll(`circle[id="${style.junction}"]`).length,
    ).toBe(1);
    expect(
      svg.querySelectorAll(`circle[id="${style.junctionHit}"]`).length,
    ).toBe(1);
  });

  test("addresses services, junctions, and edges with data ids and hit paths", () => {
    const layout: ArchitectureLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    for (const service of layout.services) {
      expect(svg.querySelector(`[data-node-id="${service.id}"]`)).not.toBeNull();
    }
    for (const junction of layout.junctions) {
      expect(svg.querySelector(`[data-node-id="${junction.id}"]`)).not.toBeNull();
    }
    for (const edge of layout.edges) {
      const group: Element | null = svg.querySelector(
        `[data-edge-id="${edge.id}"]`,
      );
      expect(group).not.toBeNull();
      expect(group?.querySelector(`path[id="${style.edgeHit}"]`)).not.toBeNull();
    }
  });

  test("marks a selected service, junction, and edge", () => {
    const layout: ArchitectureLayout = layoutOf(SOURCE);
    const service = layout.services[0];
    const serviceRender = renderView(layout, "sel", "Selected", {
      kind: "node",
      id: service.id,
    });
    const serviceGroup: Element | null = serviceRender.container.querySelector(
      `[data-node-id="${service.id}"]`,
    );
    expect(serviceGroup?.getAttribute("data-selected")).toBe("true");
    expect(
      serviceGroup?.classList.contains(style.serviceSelected),
    ).toBe(true);

    const junction = layout.junctions[0];
    const junctionRender = renderView(layout, "sel", "Selected", {
      kind: "node",
      id: junction.id,
    });
    const junctionGroup: Element | null =
      junctionRender.container.querySelector(`[data-node-id="${junction.id}"]`);
    expect(junctionGroup?.getAttribute("data-selected")).toBe("true");
    expect(
      junctionGroup?.classList.contains(style.junctionSelected),
    ).toBe(true);

    const edge = layout.edges.find(
      (candidate): boolean => candidate.startArrow || candidate.endArrow,
    );
    if (edge === undefined) {
      throw new Error("Expected an arrowed architecture edge");
    }
    const edgeRender = renderView(layout, "sel", "Selected", {
      kind: "edge",
      id: edge.id,
    });
    const edgeGroup: Element | null = edgeRender.container.querySelector(
      `[data-edge-id="${edge.id}"]`,
    );
    expect(edgeGroup?.getAttribute("data-selected")).toBe("true");
    const path: Element | null | undefined = edgeGroup?.querySelector(
      `path[id="${style.edge}"]`,
    );
    expect(path?.classList.contains(style.edgeSelected)).toBe(true);
    expect(
      `${path?.getAttribute("marker-start") ?? ""}${path?.getAttribute("marker-end") ?? ""}`,
    ).toContain("accent");
  });

  test("keeps the SVG non-focusable", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    for (const element of Array.from(svg.querySelectorAll("*"))) {
      expect(element.hasAttribute("tabindex")).toBe(false);
      expect(element.tagName.toLowerCase()).not.toBe("a");
    }
  });

  test("renders a safe empty canvas for an empty layout", () => {
    const layout: ArchitectureLayout = layoutOf("architecture-beta");
    const { container } = renderView(layout, "empty-slug", "Empty architecture");
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.getAttribute("data-empty")).toBe("true");
    expect(svg.querySelectorAll('g[role="group"]').length).toBe(0);
    expect(svg.querySelectorAll("circle").length).toBe(0);
    expect(svg.textContent).toContain("Empty architecture");
  });

  test("never injects markup from a title or a label", () => {
    const hostile: string = '<script>alert("x")</script><img src=x onerror=alert(1)>';
    const source: string = [
      "architecture-beta",
      "  group g(cloud)[Group]",
      `  service a(server)[${hostile}] in g`,
    ].join("\n");
    const layout: ArchitectureLayout = layoutOf(source);
    const { container, getByRole } = renderView(layout, "hostile", hostile);
    expect(getByRole("img", { name: hostile })).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain(hostile);
  });

  test("rendering produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderView();
        flush();
      },
      { scenario: "architecture-view", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
