import { describe, expect, test } from "vitest";
import {
  DIAGRAMS,
  filterDiagrams,
  groupDiagrams,
  isReadableEntry,
  MERMAID_CATEGORIES,
  MERMAID_VERSION,
  READABLE_TYPES,
  SOURCE_LABELS,
  type CategoryGroup,
  type DiagramEntry,
  type SourceGroup,
} from "./diagrams";

function entry(slug: string): DiagramEntry {
  const found: DiagramEntry | undefined = DIAGRAMS.find(
    (diagram: DiagramEntry): boolean => diagram.slug === slug,
  );
  if (found === undefined) {
    throw new Error(`Expected a diagram with slug ${slug}`);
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
  test("catalogs the whole manifest set with unique slugs", () => {
    expect(DIAGRAMS).toHaveLength(18);
    expect(
      DIAGRAMS.every(
        (diagram: DiagramEntry): boolean => diagram.source === "mermaid",
      ),
    ).toBe(true);
    expect(MERMAID_VERSION).toBe("12.4.1");
    expect(SOURCE_LABELS).toEqual({ mermaid: "Mermaid" });

    const slugs: readonly string[] = DIAGRAMS.map(
      (diagram: DiagramEntry): string => diagram.slug,
    );
    expect(new Set<string>(slugs).size).toBe(slugs.length);

    for (const diagram of DIAGRAMS) {
      expect(diagram.title.length).toBeGreaterThan(0);
      expect(diagram.type.length).toBeGreaterThan(0);
      expect(diagram.typeLabel.length).toBeGreaterThan(0);
      expect(diagram.use.length).toBeGreaterThan(0);
    }
  });

  test("groups Mermaid by manifest category order and counts", () => {
    const groups: readonly SourceGroup[] = groupDiagrams(DIAGRAMS);
    expect(groups).toHaveLength(1);

    const mermaid: SourceGroup = mermaidGroup();
    expect(mermaid.label).toBe("Mermaid");
    expect(mermaid.diagrams).toHaveLength(18);
    expect(
      mermaid.categories.map((category: CategoryGroup): string => category.name),
    ).toEqual([...MERMAID_CATEGORIES]);
    expect(
      mermaid.categories.map(
        (category: CategoryGroup): number => category.diagrams.length,
      ),
    ).toEqual([5, 2, 6, 5]);
  });

  test("maps manifest types to readable labels", () => {
    expect(entry("system-topology").type).toBe("architecture-beta");
    expect(entry("system-topology").typeLabel).toBe("Architecture");
    expect(entry("request-lifecycle").typeLabel).toBe("Sequence");
    expect(entry("message-realtime-sse").typeLabel).toBe("State");
    expect(entry("shared-data-model").typeLabel).toBe("ER diagram");
  });

  test("marks every catalog Mermaid type as readable", () => {
    for (const type of [
      "flowchart",
      "architecture-beta",
      "sequenceDiagram",
      "stateDiagram-v2",
      "erDiagram",
    ] as const) {
      expect(READABLE_TYPES.has(type)).toBe(true);
    }

    expect(isReadableEntry(entry("system-topology"))).toBe(true);
    expect(isReadableEntry(entry("verification-workflow"))).toBe(true);
    const sequenceSlugs: readonly string[] = DIAGRAMS.filter(
      (diagram: DiagramEntry): boolean => diagram.type === "sequenceDiagram",
    ).map((diagram: DiagramEntry): string => diagram.slug);
    expect(sequenceSlugs).toHaveLength(5);
    for (const slug of sequenceSlugs) {
      expect(isReadableEntry(entry(slug))).toBe(true);
    }
    expect(isReadableEntry(entry("message-realtime-sse"))).toBe(true);
    expect(isReadableEntry(entry("shared-data-model"))).toBe(true);
    for (const diagram of DIAGRAMS) {
      expect(isReadableEntry(diagram), diagram.slug).toBe(true);
    }
  });

  test("includes the diagram app entries and the retitled topology", () => {
    const topology: DiagramEntry = entry("system-topology");
    expect(topology.title).toBe(
      "System topology for dvibd, social, message, and diagram",
    );

    const routeStates: DiagramEntry = entry("diagram-route-states");
    expect(routeStates.title).toBe(
      "Diagram app routes, reader, and surface states",
    );
    expect(routeStates.use).toContain("flowchart reader");
    expect(routeStates.typeLabel).toBe("Flowchart");
    expect(routeStates.category).toBe("Routes and UI states");
  });

  test("filters case-insensitively across title, category, use, and type label", () => {
    expect(filterDiagrams(DIAGRAMS, "")).toHaveLength(18);
    expect(filterDiagrams(DIAGRAMS, "   ")).toHaveLength(18);

    const social: readonly DiagramEntry[] = filterDiagrams(DIAGRAMS, "  SOCIAL ");
    expect(social).toHaveLength(4);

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
    const social: readonly SourceGroup[] = groupDiagrams(
      filterDiagrams(DIAGRAMS, "social"),
    );
    expect(social).toHaveLength(1);
    expect(social[0]?.source).toBe("mermaid");
    expect(
      social[0]?.categories.map(
        (category: CategoryGroup): string => category.name,
      ),
    ).toEqual([
      "Architecture and delivery",
      "Auth, APIs, realtime, and storage",
      "Routes and UI states",
    ]);

    expect(groupDiagrams([])).toHaveLength(0);
  });
});
