import { describe, expect, test } from "vitest";
import {
  DIAGRAMS,
  filterDiagrams,
  groupDiagrams,
  MERMAID_CATEGORIES,
  MERMAID_VERSION,
  SOURCE_LABELS,
  type CategoryGroup,
  type DiagramEntry,
  type DiagramSource,
  type SourceGroup,
} from "./diagrams";

function entry(source: DiagramSource, slug: string): DiagramEntry {
  const found: DiagramEntry | undefined = DIAGRAMS.find(
    (diagram: DiagramEntry): boolean =>
      diagram.source === source && diagram.slug === slug,
  );
  if (found === undefined) {
    throw new Error(`Expected a ${source} diagram with slug ${slug}`);
  }
  return found;
}

function mermaidGroup(): SourceGroup {
  const group: SourceGroup | undefined = groupDiagrams(DIAGRAMS).find(
    (candidate: SourceGroup): boolean => candidate.source === "mermaid",
  );
  if (group === undefined) {
    throw new Error("Expected the Mermaid group");
  }
  return group;
}

describe("diagram catalog", () => {
  test("catalogs the whole manifest set with unique slugs per source", () => {
    expect(DIAGRAMS).toHaveLength(24);
    expect(
      DIAGRAMS.filter((diagram: DiagramEntry): boolean => diagram.source === "mermaid"),
    ).toHaveLength(18);
    expect(
      DIAGRAMS.filter((diagram: DiagramEntry): boolean => diagram.source === "archify"),
    ).toHaveLength(6);
    expect(MERMAID_VERSION).toBe("12.4.1");
    expect(SOURCE_LABELS).toEqual({ mermaid: "Mermaid", archify: "Archify" });

    for (const source of ["mermaid", "archify"] as const) {
      const slugs: readonly string[] = DIAGRAMS.filter(
        (diagram: DiagramEntry): boolean => diagram.source === source,
      ).map((diagram: DiagramEntry): string => diagram.slug);
      expect(new Set<string>(slugs).size).toBe(slugs.length);
    }

    for (const diagram of DIAGRAMS) {
      expect(diagram.title.length).toBeGreaterThan(0);
      expect(diagram.type.length).toBeGreaterThan(0);
      expect(diagram.typeLabel.length).toBeGreaterThan(0);
      expect(diagram.use.length).toBeGreaterThan(0);
    }
  });

  test("groups Mermaid by manifest category order and counts", () => {
    const groups: readonly SourceGroup[] = groupDiagrams(DIAGRAMS);
    expect(groups).toHaveLength(2);

    const mermaid: SourceGroup = mermaidGroup();
    expect(mermaid.diagrams).toHaveLength(18);
    expect(
      mermaid.categories.map((category: CategoryGroup): string => category.name),
    ).toEqual([...MERMAID_CATEGORIES]);
    expect(
      mermaid.categories.map(
        (category: CategoryGroup): number => category.diagrams.length,
      ),
    ).toEqual([5, 2, 6, 5]);

    const archify: SourceGroup | undefined = groups.find(
      (group: SourceGroup): boolean => group.source === "archify",
    );
    if (archify === undefined) {
      throw new Error("Expected the Archify group");
    }
    expect(archify.label).toBe("Archify");
    expect(archify.diagrams).toHaveLength(6);
    expect(archify.categories).toHaveLength(0);
  });

  test("maps manifest types to readable labels", () => {
    expect(entry("mermaid", "system-topology").typeLabel).toBe("Flowchart");
    expect(entry("mermaid", "request-lifecycle").typeLabel).toBe("Sequence");
    expect(entry("mermaid", "message-realtime-sse").typeLabel).toBe("State");
    expect(entry("mermaid", "shared-data-model").typeLabel).toBe("ER diagram");
    expect(entry("archify", "apps-architecture").typeLabel).toBe("Architecture");
    expect(entry("archify", "social-api").typeLabel).toBe("Sequence");
    expect(entry("archify", "shared-data-model").typeLabel).toBe("ER diagram");
  });

  test("includes the diagram app entries and the retitled topology", () => {
    const topology: DiagramEntry = entry("mermaid", "system-topology");
    expect(topology.title).toBe(
      "System topology for dvibd, social, message, and diagram",
    );

    const routeStates: DiagramEntry = entry("mermaid", "diagram-route-states");
    expect(routeStates.title).toBe(
      "Diagram app routes, reader, and surface states",
    );
    expect(routeStates.use).toContain("flowchart reader");
    expect(routeStates.typeLabel).toBe("Flowchart");
    expect(routeStates.category).toBe("Routes and UI states");

    const app: DiagramEntry = entry("archify", "diagram-app");
    expect(app.title).toBe("Diagram app architecture");
    expect(app.typeLabel).toBe("Architecture");
    expect(app.category).toBeNull();
  });

  test("filters case-insensitively across title, category, use, and type label", () => {
    expect(filterDiagrams(DIAGRAMS, "")).toHaveLength(24);
    expect(filterDiagrams(DIAGRAMS, "   ")).toHaveLength(24);

    const social: readonly DiagramEntry[] = filterDiagrams(DIAGRAMS, "  SOCIAL ");
    expect(social).toHaveLength(6);

    const flowcharts: readonly DiagramEntry[] = filterDiagrams(
      DIAGRAMS,
      "flowchart",
    );
    // The filter contract: title, category, use, and type label are searched.
    const expectedFlowcharts: readonly string[] = DIAGRAMS.filter(
      (diagram: DiagramEntry): boolean =>
        [
          diagram.title,
          diagram.category ?? "",
          diagram.use,
          diagram.typeLabel,
        ].some((value: string): boolean =>
          value.toLowerCase().includes("flowchart"),
        ),
    ).map((diagram: DiagramEntry): string => diagram.slug);
    expect(flowcharts.map((diagram: DiagramEntry): string => diagram.slug)).toEqual(
      expectedFlowcharts,
    );
    // The request-lifecycle use mentions the flowchart reader, so a Sequence
    // entry is a real match, not a type-label-only result.
    expect(
      flowcharts.some(
        (diagram: DiagramEntry): boolean => diagram.slug === "request-lifecycle",
      ),
    ).toBe(true);
    expect(
      flowcharts.some(
        (diagram: DiagramEntry): boolean => diagram.typeLabel === "Sequence",
      ),
    ).toBe(true);

    const routes: readonly DiagramEntry[] = filterDiagrams(
      DIAGRAMS,
      "routes and ui states",
    );
    expect(routes).toHaveLength(5);
    for (const diagram of routes) {
      expect(diagram.category).toBe("Routes and UI states");
    }

    expect(filterDiagrams(DIAGRAMS, "graphql")).toHaveLength(0);
  });

  test("omits empty sources and categories from a filtered grouping", () => {
    const archifyOnly: readonly SourceGroup[] = groupDiagrams(
      filterDiagrams(DIAGRAMS, "apps architecture"),
    );
    expect(archifyOnly).toHaveLength(1);
    expect(archifyOnly[0]?.source).toBe("archify");

    const social: readonly SourceGroup[] = groupDiagrams(
      filterDiagrams(DIAGRAMS, "social"),
    );
    const mermaid: SourceGroup | undefined = social.find(
      (group: SourceGroup): boolean => group.source === "mermaid",
    );
    if (mermaid === undefined) {
      throw new Error("Expected the filtered Mermaid group");
    }
    expect(
      mermaid.categories.map((category: CategoryGroup): string => category.name),
    ).toEqual([
      "Architecture and delivery",
      "Auth, APIs, realtime, and storage",
      "Routes and UI states",
    ]);

    expect(groupDiagrams([])).toHaveLength(0);
  });
});
