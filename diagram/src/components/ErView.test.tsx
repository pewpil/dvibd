import { existsSync, readFileSync } from "node:fs";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import ErView from "./ErView";
import { layoutEr } from "../lib/er/layout";
import { DEFAULT_ER_METRICS } from "../lib/er/metrics";
import { parseMermaidEr } from "../lib/er/parse-mermaid";
import type {
  ErDocument,
  ErLayout,
  ErParseResult,
  ErPositionedEntity,
  ErPositionedRelationship,
} from "../lib/er/types";
import type { GraphSelection } from "../lib/navigation/types";
import style from "../styles/components/ErView.module.css";

const REAL_SOURCE: string = "../docs/diagrams/mermaid/src/shared-data-model.mmd";

const SOURCE: string = [
  "erDiagram",
  "  User {",
  '    String id PK "cuid"',
  '    String email UK "unique"',
  '    String role FK "optional <script>alert(1)</script>"',
  "  }",
  "  Post {",
  "    String id PK,FK",
  "  }",
  '  User ||--o{ Post : "Post.authorId"',
  '  User |o..o| Post : "optional link"',
].join("\n");

/** Three relationships: two converge on User.id, the third shares the trunk. */
const CONVERGING_SOURCE: string = [
  "erDiagram",
  "  User {",
  "    String id PK",
  "  }",
  "  Notification {",
  "    String recipientId FK",
  "    String actorId FK",
  "  }",
  "  Post {",
  "    String authorId FK",
  "  }",
  '  User ||--o{ Notification : "Notification.recipientId"',
  '  User ||--o{ Notification : "Notification.actorId"',
  '  User ||--o{ Post : "Post.authorId"',
].join("\n");

function documentOf(source: string): ErDocument {
  const result: ErParseResult = parseMermaidEr(source);
  if (result.document === null) {
    throw new Error(`Expected a parsed document; issues: ${JSON.stringify(result.issues)}`);
  }
  return result.document;
}

function layoutOf(source: string): ErLayout {
  return layoutEr(documentOf(source), DEFAULT_ER_METRICS);
}

function realLayout(): ErLayout | null {
  if (!existsSync(REAL_SOURCE)) {
    return null;
  }
  return layoutOf(readFileSync(REAL_SOURCE, "utf8"));
}

function renderView(
  layout: ErLayout = layoutOf(SOURCE),
  slug: string = "er-test",
  title: string = "Shared model",
  selection?: GraphSelection,
): ReturnType<typeof render> {
  return render(() => (
    <ErView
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
    throw new Error("Expected the ER SVG");
  }
  return svg;
}

function layerOf(svg: SVGSVGElement, name: string): SVGGElement {
  const layer: SVGGElement | null = svg.querySelector<SVGGElement>(`g[id="${name}"]`);
  if (layer === null) {
    throw new Error(`Expected the ${name} layer`);
  }
  return layer;
}

/** Relationship groups as painted, in DOM order. */
function relationshipGroups(svg: SVGSVGElement): readonly SVGGElement[] {
  return Array.from(
    layerOf(svg, style.relationships).querySelectorAll<SVGGElement>(
      `g[id="${style.relationshipGroup}"]`,
    ),
  );
}

function paintedEdgeIds(svg: SVGSVGElement): readonly (string | null)[] {
  return relationshipGroups(svg).map(
    (group: SVGGElement): string | null => group.getAttribute("data-edge-id"),
  );
}

afterEach(() => {
  cleanup();
});

describe("ErView", () => {
  test("renders an accessible image with a title and a described summary", () => {
    const layout: ErLayout = layoutOf(SOURCE);
    const { getByRole } = renderView(layout);
    const image: SVGSVGElement = getByRole("img", {
      name: "Shared model",
    }) as unknown as SVGSVGElement;

    expect(image.tagName.toLowerCase()).toBe("svg");
    expect(image).toHaveAttribute("width", String(layout.bounds.width));
    expect(image).toHaveAttribute("height", String(layout.bounds.height));
    expect(image.querySelector("title")).toHaveTextContent("Shared model");
    const description: string = image.querySelector("desc")?.textContent ?? "";
    expect(description).toContain("2 entities and 2 relationships");
    expect(description).toContain("PK is primary key");
    expect(description).toContain("User has zero or more Post (Post.authorId).");
  });

  test("uses unique title and description ids per slug", () => {
    const first = renderView(layoutOf(SOURCE), "alpha", "Alpha");
    const second = renderView(layoutOf(SOURCE), "beta", "Beta");
    const firstSvg: SVGSVGElement = svgOf(first.container);
    const secondSvg: SVGSVGElement = svgOf(second.container);
    expect(firstSvg.querySelector("title")?.id).toBe("er-title-alpha");
    expect(secondSvg.querySelector("title")?.id).toBe("er-title-beta");
    expect(firstSvg.querySelector("desc")?.id).not.toBe(secondSvg.querySelector("desc")?.id);
  });

  test("renders a figure root around the SVG", () => {
    const { container } = renderView();
    const figure: HTMLElement | null = container.querySelector("figure");
    expect(figure).not.toBeNull();
    expect(figure?.id).toBe(style.er);
    expect(figure?.querySelector(":scope > svg")).not.toBeNull();
  });

  test("paints relationships, markers, labels, and entities in that order", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const order: readonly SVGGElement[] = [
      layerOf(svg, style.relationships),
      layerOf(svg, style.markers),
      layerOf(svg, style.relationshipLabels),
      layerOf(svg, style.entities),
    ];
    for (let index: number = 1; index < order.length; index += 1) {
      expect(
        order[index - 1].compareDocumentPosition(order[index]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  test("renders entity headers, attributes, types, comments, and key badges", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const entities: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.entity}"]`),
    );
    expect(entities).toHaveLength(2);

    const user: SVGGElement = entities[0];
    expect(user.getAttribute("data-entity")).toBe("User");
    expect(user.textContent).toContain("User");
    expect(user.textContent).toContain("id");
    expect(user.textContent).toContain("String");
    expect(user.textContent).toContain("cuid");
    expect(user.textContent).toContain("PK");
    expect(user.textContent).toContain("FK");
    expect(user.textContent).toContain("UK");

    const pk: Element | null = user.querySelector(`g[data-key="PK"]`);
    const fk: Element | null = user.querySelector(`g[data-key="FK"]`);
    const uk: Element | null = user.querySelector(`g[data-key="UK"]`);
    expect(pk?.classList.contains(style.keyPk)).toBe(true);
    expect(fk?.classList.contains(style.keyFk)).toBe(true);
    expect(uk?.classList.contains(style.keyUk)).toBe(true);
    expect(pk?.querySelector("rect")?.id).toBe(style.keyBadgeBox);
    expect(pk?.querySelector("text")).toHaveTextContent("PK");
  });

  test("puts an opaque underlay behind every entity card", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const underlays: readonly Element[] = Array.from(
      svg.querySelectorAll('[data-underlay="true"]'),
    );
    expect(underlays).toHaveLength(2);
    for (const underlay of underlays) {
      expect(underlay.nextElementSibling?.id).toBe(style.entitySurface);
    }
  });

  test("renders multi-line comments as separate tspans", () => {
    const layout: ErLayout = layoutOf(
      ["erDiagram", "  A {", '    String id "first<br/>second"', "  }"].join("\n"),
    );
    const { container } = renderView(layout);
    const commentLines: readonly SVGTSpanElement[] = Array.from(
      svgOf(container).querySelectorAll<SVGTSpanElement>(
        `text[id="${style.attributeComment}"] tspan`,
      ),
    );
    expect(commentLines.map((line: SVGTSpanElement): string => line.textContent ?? "")).toEqual([
      "first",
      "second",
    ]);
  });

  test("renders comments as escaped text, never markup", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    expect(svg.querySelector("script")).toBeNull();
    const comments: readonly SVGTextElement[] = Array.from(
      svg.querySelectorAll<SVGTextElement>(`text[id="${style.attributeComment}"]`),
    );
    const escaped: SVGTextElement | undefined = comments.find(
      (comment: SVGTextElement): boolean =>
        (comment.textContent ?? "").includes("<script>"),
    );
    expect(escaped).toBeDefined();
    expect(escaped?.textContent).toContain("<script>alert(1)</script>");
  });

  test("renders one cardinality marker per distinct field anchor", () => {
    const layout: ErLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const markers: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.marker}"]`),
    );
    expect(markers).toHaveLength(layout.fieldAnchors.length);
    const anchorKeys: readonly string[] = markers.map(
      (marker: SVGGElement): string =>
        `${marker.getAttribute("data-field")}|${marker.getAttribute("data-role")}|${marker.getAttribute("data-kind")}`,
    );
    expect(new Set(anchorKeys).size).toBe(anchorKeys.length);
    const kinds: readonly (string | null)[] = markers.map(
      (marker: SVGGElement): string | null => marker.getAttribute("data-kind"),
    );
    expect(kinds).toContain("exactly-one");
    expect(kinds).toContain("zero-or-more");
    expect(kinds).toContain("zero-or-one");
    for (const marker of markers) {
      expect(marker.getAttribute("data-field")).toMatch(/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/);
      expect(marker.getAttribute("data-role")).toMatch(/^(from|to)$/);
    }
  });

  test("draws one marker for converged endpoints", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        "  User {",
        "    String id PK",
        "  }",
        "  Notification {",
        "    String recipientId FK",
        "    String actorId FK",
        "  }",
        '  User ||--o{ Notification : "Notification.recipientId"',
        '  User ||--o{ Notification : "Notification.actorId"',
      ].join("\n"),
    );
    const { container } = renderView(layout);
    const markers: readonly SVGGElement[] = Array.from(
      svgOf(container).querySelectorAll<SVGGElement>(`g[id="${style.marker}"]`),
    );
    expect(markers).toHaveLength(layout.fieldAnchors.length);
    expect(markers.length).toBeLessThan(layout.relationships.length * 2);
    expect(
      markers.filter(
        (marker: SVGGElement): boolean =>
          marker.getAttribute("data-field") === "User.id",
      ),
    ).toHaveLength(1);
  });

  test("anchors every endpoint on a field left border and grows the row", () => {
    const layout: ErLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    for (const relationship of layout.relationships) {
      for (const endpoint of [relationship.from, relationship.to]) {
        const entity: ErPositionedEntity | undefined = layout.entities.find(
          (candidate: ErPositionedEntity): boolean =>
            candidate.id === endpoint.entityId,
        );
        if (entity === undefined) {
          throw new Error(`Expected entity ${endpoint.entityId}`);
        }
        expect(endpoint.x).toBeCloseTo(entity.x, 6);
      }
    }
    const grown: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.attributeRow}"]`),
    ).filter(
      (row: SVGGElement): boolean => Number(row.getAttribute("data-anchors")) > 0,
    );
    expect(grown.length).toBeGreaterThan(0);
    for (const row of grown) {
      expect(Number(row.getAttribute("data-anchors"))).toBeGreaterThan(0);
    }
  });

  test("draws identifying lines solid and non-identifying lines dashed", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const paths: readonly SVGPathElement[] = Array.from(
      svg.querySelectorAll<SVGPathElement>(`path[id="${style.relationship}"]`),
    );
    expect(paths).toHaveLength(2);
    expect(paths[0].classList.contains(style.relationshipDashed)).toBe(false);
    expect(paths[1].classList.contains(style.relationshipDashed)).toBe(true);
  });

  test("renders relationship label chips with their text", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const labels: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.relationshipLabel}"]`),
    );
    expect(labels).toHaveLength(2);
    expect(labels[0].querySelector("rect")?.id).toBe(style.labelChip);
    expect(labels[0].textContent).toContain("Post.authorId");
    expect(labels[1].textContent).toContain("optional link");
  });

  test("carries the owning relationship id on each label chip", () => {
    const layout: ErLayout = layoutOf(SOURCE);
    const { container } = renderView(layout);
    const svg: SVGSVGElement = svgOf(container);
    const labelled: readonly ErPositionedRelationship[] =
      layout.relationships.filter(
        (relationship: ErPositionedRelationship): boolean =>
          relationship.label !== null,
      );
    expect(labelled.length).toBeGreaterThan(0);

    for (const relationship of labelled) {
      const group: SVGGElement | null = svg.querySelector<SVGGElement>(
        `g[id="${style.relationshipLabel}"][data-edge-id="${relationship.id}"]`,
      );
      expect(group).not.toBeNull();
      const chip: Element | null | undefined = group?.querySelector(
        `rect[id="${style.labelChip}"]`,
      );
      expect(chip?.closest("[data-edge-id]")).toBe(group);
      const text: Element | null | undefined = group?.querySelector(
        `text[id="${style.labelText}"]`,
      );
      expect(text?.closest("[data-edge-id]")).toBe(group);
    }
    expect(
      svg.querySelectorAll(
        `g[id="${style.relationshipLabel}"][data-edge-id]`,
      ),
    ).toHaveLength(labelled.length);
  });

  test("keeps label pointer events in the CSS contract", () => {
    const css: string = readFileSync(
      "src/styles/components/ErView.module.css",
      "utf8",
    );
    expect(css).toMatch(
      /& > g#relationshipLabels > g#relationshipLabel \{[\s\S]*?pointer-events: auto;/,
    );
  });

  test("renders only A from an A (B) label and describes A", () => {
    const layout: ErLayout = layoutOf(
      [
        "erDiagram",
        '  User ||--o{ Post : "Post.authorId (PostAuthor)"',
      ].join("\n"),
    );
    const { container } = renderView(layout, "er-ab", "Aliased model");
    const svg: SVGSVGElement = svgOf(container);
    const labels: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.relationshipLabel}"]`),
    );
    expect(labels).toHaveLength(1);
    expect(labels[0].textContent).toContain("Post.authorId");
    expect(labels[0].textContent).not.toContain("PostAuthor");
    const description: string = svg.querySelector("desc")?.textContent ?? "";
    expect(description).toContain("Post.authorId");
    expect(description).not.toContain("PostAuthor");
  });

  test("renders attribute rows without any event handlers", () => {
    const { container } = renderView();
    const svg: SVGSVGElement = svgOf(container);
    const rows: readonly SVGGElement[] = Array.from(
      svg.querySelectorAll<SVGGElement>(`g[id="${style.attributeRow}"]`),
    );
    expect(rows).toHaveLength(4);
    for (const element of Array.from(svg.querySelectorAll("*"))) {
      for (const attribute of Array.from(element.attributes)) {
        expect(attribute.name.startsWith("on")).toBe(false);
      }
    }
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

  test("marks a selected entity with an accent outline", () => {
    const layout: ErLayout = layoutOf(SOURCE);
    const entity: ErPositionedEntity = layout.entities[0];
    const { container } = renderView(layout, "er-test", "Shared model", {
      kind: "node",
      id: entity.id,
    });
    const group: Element | null = container.querySelector(
      `[data-node-id="${entity.id}"]`,
    );
    expect(group).not.toBeNull();
    expect(group?.getAttribute("data-selected")).toBe("true");
    expect(group?.classList.contains(style.entitySelected)).toBe(true);
  });

  test("marks a selected relationship, its markers, and its label chip", () => {
    const layout: ErLayout = layoutOf(SOURCE);
    const relationship = layout.relationships[0];
    const { container } = renderView(layout, "er-test", "Shared model", {
      kind: "edge",
      id: relationship.id,
    });
    const group: Element | null = container.querySelector(
      `[data-edge-id="${relationship.id}"]`,
    );
    expect(group).not.toBeNull();
    expect(
      group
        ?.querySelector(`path[id="${style.relationship}"]`)
        ?.classList.contains(style.relationshipSelected),
    ).toBe(true);
    expect(
      group?.querySelector(`path[id="${style.relationshipHit}"]`),
    ).not.toBeNull();
    expect(
      container.querySelectorAll(
        `g[id="${style.marker}"][data-selected="true"]`,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      container.querySelector(
        `rect[id="${style.labelChip}"].${style.labelChipSelected}`,
      ),
    ).not.toBeNull();
  });

  test("paints the selected relationship last and keeps the others in source order", () => {
    const layout: ErLayout = layoutOf(CONVERGING_SOURCE);
    expect(layout.relationships.length).toBeGreaterThanOrEqual(3);
    const first: ErPositionedRelationship = layout.relationships[0];
    const second: ErPositionedRelationship = layout.relationships[1];
    const third: ErPositionedRelationship = layout.relationships[2];
    const { container } = renderView(layout, "er-test", "Converging model", {
      kind: "edge",
      id: first.id,
    });
    const svg: SVGSVGElement = svgOf(container);

    expect(paintedEdgeIds(svg)).toEqual([second.id, third.id, first.id]);
    const groups: readonly SVGGElement[] = relationshipGroups(svg);
    const selected: SVGGElement = groups[groups.length - 1];
    expect(selected.getAttribute("data-edge-id")).toBe(first.id);
    expect(selected.getAttribute("data-selected")).toBe("true");
    expect(
      selected
        .querySelector(`path[id="${style.relationship}"]`)
        ?.classList.contains(style.relationshipSelected),
    ).toBe(true);
    for (let index: number = 0; index < groups.length - 1; index += 1) {
      expect(groups[index].getAttribute("data-selected")).toBeNull();
    }
  });

  test("paints relationships in source order without an edge selection", () => {
    const layout: ErLayout = layoutOf(CONVERGING_SOURCE);
    const sourceOrder: readonly string[] = layout.relationships.map(
      (relationship: ErPositionedRelationship): string => relationship.id,
    );

    const none = renderView(layout);
    expect(paintedEdgeIds(svgOf(none.container))).toEqual(sourceOrder);

    const node = renderView(layout, "er-test", "Converging model", {
      kind: "node",
      id: layout.entities[0].id,
    });
    expect(paintedEdgeIds(svgOf(node.container))).toEqual(sourceOrder);
  });

  test("reorders the selected relationship reactively without remounting", () => {
    const layout: ErLayout = layoutOf(CONVERGING_SOURCE);
    const first: ErPositionedRelationship = layout.relationships[0];
    const second: ErPositionedRelationship = layout.relationships[1];
    const third: ErPositionedRelationship = layout.relationships[2];
    const [selection, setSelection] = createSignal<GraphSelection>({
      kind: "edge",
      id: first.id,
    });
    const { container } = render(() => (
      <ErView
        layout={layout}
        title="Converging model"
        slug="er-test"
        selection={selection()}
      />
    ));
    const svg: SVGSVGElement = svgOf(container);
    expect(paintedEdgeIds(svg)).toEqual([second.id, third.id, first.id]);
    const secondGroup: SVGGElement = relationshipGroups(svg)[0];

    setSelection({ kind: "edge", id: second.id });
    flush();
    expect(paintedEdgeIds(svg)).toEqual([first.id, third.id, second.id]);
    expect(relationshipGroups(svg)[2]).toBe(secondGroup);

    setSelection({ kind: "none" });
    flush();
    expect(paintedEdgeIds(svg)).toEqual([first.id, second.id, third.id]);
  });

  test("renders the local shared data model when it is present", () => {
    const layout: ErLayout | null = realLayout();
    if (layout === null) {
      return;
    }
    const { container } = renderView(
      layout,
      "shared-data-model",
      "Shared 23-model Prisma data model",
    );
    const svg: SVGSVGElement = svgOf(container);
    expect(
      svg.querySelectorAll(`g[id="${style.entity}"]`),
    ).toHaveLength(23);
    expect(
      svg.querySelectorAll(`path[id="${style.relationship}"]`),
    ).toHaveLength(36);
    expect(
      svg.querySelectorAll(`g[id="${style.relationshipLabel}"]`),
    ).toHaveLength(
      layout.relationships.filter(
        (relationship): boolean => relationship.label !== null,
      ).length,
    );
    expect(
      svg.querySelectorAll(`g[id="${style.keyBadge}"]`).length,
    ).toBeGreaterThan(0);
  });

  test("renders without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderView();
        flush();
      },
      { scenario: "er-view", attribution: false },
    );
    expectNoDiagnostics(artifact);
  });
});
