import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import ArchitectureView from "./ArchitectureView";
import { layoutArchitecture } from "../lib/architecture/layout";
import { DEFAULT_ARCHITECTURE_METRICS } from "../lib/architecture/metrics";
import { parseMermaidArchitecture } from "../lib/architecture/parse-mermaid";
import type {
  ArchitectureLayout,
  ArchitectureParseResult,
  ArchitecturePositionedEdge,
} from "../lib/architecture/types";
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
): ReturnType<typeof render> {
  return render(() => (
    <ArchitectureView layout={layout} title={title} slug={slug} />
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

  test("masks every group title band before the icon and the text", () => {
    const layout: ArchitectureLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const titleGroups: Element[] = Array.from(svg.querySelectorAll("g")).filter(
      (element: Element): boolean => element.id === style.groupTitle,
    );
    expect(titleGroups).toHaveLength(layout.groups.length);

    layout.groups.forEach((group, index) => {
      const titleGroup: Element = titleGroups[index];
      const children: Element[] = Array.from(titleGroup.children);
      const underlayIndex: number = children.findIndex(
        (child: Element): boolean => child.id === style.groupTitleUnderlay,
      );
      const bandIndex: number = children.findIndex(
        (child: Element): boolean => child.id === style.groupTitleBand,
      );
      const textIndex: number = children.findIndex(
        (child: Element): boolean => child.id === style.groupTitleText,
      );
      const iconIndex: number = children.findIndex(
        (child: Element): boolean => child.tagName.toLowerCase() === "g",
      );

      expect(underlayIndex).toBe(0);
      expect(bandIndex).toBe(1);
      expect(textIndex).toBeGreaterThan(bandIndex);
      if (iconIndex !== -1) {
        expect(iconIndex).toBeGreaterThan(bandIndex);
        expect(iconIndex).toBeLessThan(textIndex);
      }

      const underlay: Element = children[underlayIndex];
      expect(underlay.tagName.toLowerCase()).toBe("rect");
      expect(underlay.getAttribute("data-underlay")).toBe("true");
      expect(Number(underlay.getAttribute("x"))).toBeCloseTo(group.x + 1, 3);
      expect(Number(underlay.getAttribute("y"))).toBeCloseTo(group.y + 1, 3);
      expect(Number(underlay.getAttribute("width"))).toBeCloseTo(
        group.width - 2,
        3,
      );
      expect(Number(underlay.getAttribute("height"))).toBeCloseTo(
        DEFAULT_ARCHITECTURE_METRICS.groupTitleHeight - 1,
        3,
      );

      const band: Element = children[bandIndex];
      expect(band.tagName.toLowerCase()).toBe("rect");
      expect(band.getAttribute("x")).toBe(underlay.getAttribute("x"));
      expect(band.getAttribute("y")).toBe(underlay.getAttribute("y"));
      expect(band.getAttribute("width")).toBe(underlay.getAttribute("width"));
      expect(band.getAttribute("height")).toBe(underlay.getAttribute("height"));
    });
  });

  test("keeps the full group title on the region while the band text truncates", () => {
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

  test("binds distinct module ids for the title band layers", () => {
    expect(style.groupTitleUnderlay).not.toBe(style.groupTitleBand);
    expect(style.groupTitleUnderlay).not.toBe(style.groupTitleText);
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
    const rendered: Element[] = Array.from(svg.querySelectorAll("path"));
    const edgeElements: Element[] = rendered.filter(
      (element: Element): boolean =>
        element.getAttribute("marker-start") !== null ||
        element.getAttribute("marker-end") !== null ||
        paths.some(
          (edge: ArchitecturePositionedEdge): boolean =>
            edge.path === element.getAttribute("d"),
        ),
    );
    expect(edgeElements.length).toBe(paths.length);

    const withEnd: number = paths.filter(
      (edge: ArchitecturePositionedEdge): boolean => edge.endArrow,
    ).length;
    const withStart: number = paths.filter(
      (edge: ArchitecturePositionedEdge): boolean => edge.startArrow,
    ).length;
    expect(
      svg.querySelectorAll('path[marker-end]').length,
    ).toBe(withEnd);
    expect(
      svg.querySelectorAll('path[marker-start]').length,
    ).toBe(withStart);
    expect(withEnd).toBeGreaterThan(0);
    expect(withStart).toBeGreaterThan(0);
  });

  test("draws the junction as a dot", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelectorAll("circle").length).toBe(1);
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
