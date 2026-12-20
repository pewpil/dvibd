import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, fireEvent, render, within } from "@solidjs/testing-library";
import { readFileSync } from "node:fs";
import {
  createSignal,
  flush,
  type Accessor,
  type Setter,
} from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import GraphNavigation from "./GraphNavigation";
import { fromArchitectureDocument } from "../lib/navigation/architecture";
import { fromErDocument } from "../lib/navigation/er";
import { fromFlowDocument } from "../lib/navigation/flow";
import { fromStateDocument } from "../lib/navigation/state";
import type {
  GraphSelection,
  GraphViewModel,
} from "../lib/navigation/types";
import { parseMermaidArchitecture } from "../lib/architecture/parse-mermaid";
import { parseMermaidEr } from "../lib/er/parse-mermaid";
import type { ErDocument } from "../lib/er/types";
import type { FlowDocument } from "../lib/flowchart/types";
import { parseMermaidState } from "../lib/state/parse-mermaid";
import style from "../styles/components/GraphNavigation.module.css";

interface Harness {
  readonly result: ReturnType<typeof render>;
  readonly selection: Accessor<GraphSelection>;
  readonly setSelection: Setter<GraphSelection>;
}

function renderPanel(model: GraphViewModel, idPrefix: string = "nav-test"): Harness {
  const [selection, setSelection] = createSignal<GraphSelection>({
    kind: "none",
  });
  const result: ReturnType<typeof render> = render(() => (
    <GraphNavigation
      model={model}
      selection={selection()}
      idPrefix={idPrefix}
      variant="aside"
      onActivateNode={(id: string) => setSelection({ kind: "node", id })}
      onActivateEdge={(id: string) => setSelection({ kind: "edge", id })}
      onClear={() => setSelection({ kind: "none" })}
    />
  ));
  flush();
  return { result, selection, setSelection };
}

const FLOW_DOCUMENT: FlowDocument = {
  direction: "TB",
  title: null,
  nodes: [
    { id: "A", label: "Start", lines: ["Start"], shape: "rectangle", groupId: null },
    { id: "B", label: "Decide", lines: ["Decide"], shape: "diamond", groupId: null },
    { id: "C", label: "Store", lines: ["Store"], shape: "cylinder", groupId: null },
    { id: "I", label: "Isolated", lines: ["Isolated"], shape: "rectangle", groupId: null },
  ],
  edges: [
    {
      id: "e0",
      from: { kind: "node", id: "A" },
      to: { kind: "node", id: "B" },
      label: "go",
      lines: ["go"],
      line: "solid",
      arrow: true,
    },
    {
      id: "e1",
      from: { kind: "node", id: "B" },
      to: { kind: "node", id: "C" },
      label: null,
      lines: [],
      line: "dotted",
      arrow: false,
    },
    {
      id: "e2",
      from: { kind: "node", id: "B" },
      to: { kind: "node", id: "B" },
      label: null,
      lines: [],
      line: "solid",
      arrow: true,
    },
    {
      id: "e3",
      from: { kind: "node", id: "C" },
      to: { kind: "node", id: "B" },
      label: null,
      lines: [],
      line: "solid",
      arrow: true,
    },
    {
      id: "e4",
      from: { kind: "node", id: "A" },
      to: { kind: "group", id: "G" },
      label: null,
      lines: [],
      line: "solid",
      arrow: true,
    },
    {
      id: "e5",
      from: { kind: "node", id: "A" },
      to: { kind: "node", id: "B" },
      label: null,
      lines: [],
      line: "solid",
      arrow: true,
    },
  ],
  groups: [
    { id: "G", label: "Group One", lines: ["Group One"], parentId: null },
  ],
};

function flowModel(): GraphViewModel {
  return fromFlowDocument(FLOW_DOCUMENT);
}

const ER_SOURCE: string = [
  "erDiagram",
  "  User {",
  "    String id PK",
  "  }",
  "  Post {",
  "    String id PK",
  "    String authorId FK",
  "    String parentId FK",
  "  }",
  '  User ||--o{ Post : "Post.authorId"',
  '  Post |o--o{ Post : "Post.parentId"',
].join("\n");

function erModel(source: string = ER_SOURCE): GraphViewModel {
  const parsed = parseMermaidEr(source);
  if (parsed.document === null) {
    throw new Error("Expected a parsed ER document");
  }
  return fromErDocument(parsed.document as ErDocument);
}

const STATE_SOURCE: string = [
  "stateDiagram-v2",
  "  [*] --> Idle",
  "  Idle --> Busy: event arrives",
  "  Busy --> [*]",
].join("\n");

function stateModel(): GraphViewModel {
  const parsed = parseMermaidState(STATE_SOURCE);
  if (parsed.document === null) {
    throw new Error("Expected a parsed state diagram");
  }
  return fromStateDocument(parsed.document);
}

const ARCHITECTURE_SOURCE: string = [
  "architecture-beta",
  "  group dev(server)[Development]",
  "  service web(internet)[Web app] in dev",
  "  service api(server)[API] in dev",
  "  service lone(cloud)[Lone service]",
  "  junction hub in dev",
  "  web:R -- L:api",
  "  api:B --> T:hub",
].join("\n");

function architectureModel(): GraphViewModel {
  const parsed = parseMermaidArchitecture(ARCHITECTURE_SOURCE);
  if (parsed.document === null) {
    throw new Error("Expected a parsed architecture diagram");
  }
  return fromArchitectureDocument(parsed.document);
}

function connectionIds(container: HTMLElement): readonly (string | null)[] {
  const list: Element | null = container.querySelector(
    `ul[id="${style.connectionList}"]`,
  );
  if (list === null) {
    return [];
  }
  return Array.from(list.querySelectorAll("[data-edge-id]")).map(
    (row: Element): string | null => row.getAttribute("data-edge-id"),
  );
}

/** The preview section, so outline rows with the same text do not collide. */
function previewOf(container: HTMLElement): HTMLElement {
  const section: HTMLElement | null = container.querySelector<HTMLElement>(
    `section[id="${style.preview}"]`,
  );
  if (section === null) {
    throw new Error("Expected a preview section");
  }
  return section;
}

/** The preview card only, without the connection rows that share its badges. */
function previewCardOf(container: HTMLElement): HTMLElement {
  const card: HTMLElement | null = container.querySelector<HTMLElement>(
    `div[id="${style.previewCard}"]`,
  );
  if (card === null) {
    throw new Error("Expected a preview card");
  }
  return card;
}

afterEach(() => {
  cleanup();
});

describe("GraphNavigation default state", () => {
  test("renders a labelled landmark, the hint, and collapsed outline disclosures", () => {
    const { result } = renderPanel(flowModel());
    const panel: HTMLElement = result.getByRole("complementary", {
      name: "Navigation",
    });
    expect(panel).toBeInTheDocument();
    expect(
      result.getByText("Select a node or edge to preview it here."),
    ).toBeInTheDocument();

    const nodes: HTMLElement = result.getByText("Nodes");
    const summary: HTMLElement | null = nodes.closest("summary");
    expect(summary).not.toBeNull();
    expect(summary?.closest("details")?.hasAttribute("open")).toBe(false);
    expect(result.getByText("Edges")).toBeInTheDocument();
    expect(nodes.parentElement?.textContent).toContain("4");
  });

  test("lists every node and edge as a real button", () => {
    const { result } = renderPanel(flowModel());
    expect(result.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(result.getByRole("button", { name: "Store" })).toBeInTheDocument();
    const edges: readonly HTMLElement[] = result.getAllByRole("button", {
      name: /^go,/,
    });
    expect(edges).toHaveLength(1);
  });

  test("marks only flowchart outline rows for the stacked layout", () => {
    const flow = renderPanel(flowModel());
    const flowOutline: Element | null = flow.result.container.querySelector(
      `div[id="${style.outline}"]`,
    );
    expect(flowOutline?.getAttribute("data-model-kind")).toBe("flow");
    const flowRows: readonly Element[] = Array.from(
      flow.result.container.querySelectorAll(
        `button[id="${style.outlineRow}"]`,
      ),
    );
    expect(flowRows.length).toBeGreaterThan(0);
    for (const row of flowRows) {
      expect(row.classList.contains(style.flowRow)).toBe(true);
    }

    const state = renderPanel(stateModel());
    expect(
      state.result.container
        .querySelector(`div[id="${style.outline}"]`)
        ?.getAttribute("data-model-kind"),
    ).toBe("state");
    expect(
      state.result.container.querySelector(`.${style.flowRow}`),
    ).toBeNull();

    const er = renderPanel(erModel());
    expect(
      er.result.container
        .querySelector(`div[id="${style.outline}"]`)
        ?.getAttribute("data-model-kind"),
    ).toBe("er");
    expect(er.result.container.querySelector(`.${style.flowRow}`)).toBeNull();
  });

  test("stacks a flow node row as badge then label, and an edge row as style, label, endpoints", () => {
    const { result } = renderPanel(flowModel());
    const rows: readonly HTMLElement[] = Array.from(
      result.container.querySelectorAll<HTMLElement>(
        `button[id="${style.outlineRow}"]`,
      ),
    );

    const nodeRow: HTMLElement | undefined = rows.find(
      (row: HTMLElement): boolean => row.querySelector("span[data-kind]") !== null,
    );
    if (nodeRow === undefined) {
      throw new Error("Expected a node outline row");
    }
    const nodeBadge: Element | null = nodeRow.querySelector("span[data-kind]");
    const nodeLabel: Element | null = nodeRow.querySelector(
      `span[id="${style.outlineLabel}"]`,
    );
    if (nodeBadge === null || nodeLabel === null) {
      throw new Error("Expected a node badge and label");
    }
    expect(
      nodeBadge.compareDocumentPosition(nodeLabel) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const edgeRow: HTMLElement | undefined = rows.find(
      (row: HTMLElement): boolean =>
        row.querySelector(`span[id="${style.outlineEdgeStyle}"]`) !== null,
    );
    if (edgeRow === undefined) {
      throw new Error("Expected an edge outline row");
    }
    const edgeStyle: Element | null = edgeRow.querySelector(
      `span[id="${style.outlineEdgeStyle}"]`,
    );
    const edgeLabel: Element | null = edgeRow.querySelector(
      `span[id="${style.outlineLabel}"]`,
    );
    const edgeEnds: Element | null = edgeRow.querySelector(
      `span[id="${style.outlineEdgeEnds}"]`,
    );
    if (edgeStyle === null || edgeLabel === null || edgeEnds === null) {
      throw new Error("Expected edge style, label, and endpoints");
    }
    const children: readonly Element[] = Array.from(edgeRow.children);
    expect(children.indexOf(edgeStyle)).toBeLessThan(
      children.indexOf(edgeLabel),
    );
    expect(children.indexOf(edgeLabel)).toBeLessThan(
      children.indexOf(edgeEnds),
    );
    // No inline truncation or title fallback; the endpoint chain wraps in CSS.
    expect(edgeEnds.getAttribute("style")).toBeNull();
    expect(edgeEnds.getAttribute("title")).toBeNull();
    expect(edgeEnds.textContent).toContain("→");
  });

  test("outlines architecture services and connections and previews them", () => {
    const { result, setSelection } = renderPanel(architectureModel());
    expect(
      result.container
        .querySelector(`div[id="${style.outline}"]`)
        ?.getAttribute("data-model-kind"),
    ).toBe("architecture");
    expect(result.getByText("Services")).toBeInTheDocument();
    expect(result.getByText("Connections")).toBeInTheDocument();
    // The stacked flow layout stays flowchart-only.
    expect(result.container.querySelector(`.${style.flowRow}`)).toBeNull();

    fireEvent.click(result.getByRole("button", { name: "Web app" }));
    flush();
    const card: HTMLElement = previewCardOf(result.container);
    expect(within(card).getByText("Service")).toBeInTheDocument();
    expect(within(card).getByText("Group: Development")).toBeInTheDocument();

    setSelection({ kind: "node", id: "lone" });
    flush();
    expect(
      within(previewOf(result.container)).getByText(
        "This node has no connections.",
      ),
    ).toBeInTheDocument();

    setSelection({ kind: "edge", id: "e0" });
    flush();
    expect(
      within(previewOf(result.container)).getByText("Endpoints"),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "From Web app" }),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "To API" }),
    ).toBeInTheDocument();
  });

  test("stacks ER Relationships outline rows but leaves Tables rows flat", () => {
    const { result } = renderPanel(erModel());
    const tables: HTMLElement = result.getByText("Tables").closest(
      "details",
    ) as HTMLElement;
    const tableRows: readonly HTMLElement[] = Array.from(
      tables.querySelectorAll<HTMLElement>("ul li button"),
    );
    expect(tableRows.length).toBeGreaterThan(0);
    for (const row of tableRows) {
      expect(row.classList.contains(style.erRelationshipRow)).toBe(false);
    }

    const relationships: HTMLElement = result.getByText("Relationships").closest(
      "details",
    ) as HTMLElement;
    const rows: readonly HTMLElement[] = Array.from(
      relationships.querySelectorAll<HTMLElement>("ul li button"),
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.classList.contains(style.erRelationshipRow)).toBe(true);
      expect(row.classList.contains(style.flowRow)).toBe(false);
    }

    const first: HTMLElement = rows[0];
    expect(
      Array.from(first.children).map((child: Element): string => child.id),
    ).toEqual([
      style.outlineEdgeStyle,
      style.outlineLabel,
      style.outlineEdgeEnds,
    ]);
    const ends: HTMLElement = first.querySelector(
      `span[id="${style.outlineEdgeEnds}"]`,
    ) as HTMLElement;
    expect(ends.textContent).toBe("User.id → Post.authorId");
    expect(ends.getAttribute("style")).toBeNull();
    expect(ends.getAttribute("title")).toBeNull();
    expect(first.querySelector('[style*="line-clamp"]')).toBeNull();
  });

  test("shows the empty-graph copy instead of the outline", () => {
    const empty: GraphViewModel = fromFlowDocument({
      direction: "TB",
      title: null,
      nodes: [],
      edges: [],
      groups: [],
    });
    const { result } = renderPanel(empty);
    expect(result.getByText("Nothing to navigate")).toBeInTheDocument();
    expect(
      result.getByText("This diagram has no nodes or edges."),
    ).toBeInTheDocument();
    expect(result.queryByText("Nodes")).toBeNull();
  });

  test("shows the ER empty-graph copy", () => {
    const { result } = renderPanel(
      fromErDocument({ title: null, entities: [], relationships: [] }),
    );
    expect(result.getByText("No entities yet")).toBeInTheDocument();
    expect(
      result.getByText("Entity blocks in this ER diagram will show up here."),
    ).toBeInTheDocument();
  });
});

describe("GraphNavigation node preview", () => {
  test("selecting a node shows its badge, label, and connection count", () => {
    const { result } = renderPanel(flowModel());
    fireEvent.click(result.getByRole("button", { name: "Start" }));
    flush();

    const preview: HTMLElement = previewOf(result.container);
    expect(within(preview).getByText("Preview")).toBeInTheDocument();
    expect(within(preview).getByText("Process")).toBeInTheDocument();
    expect(within(preview).getByText("3 connections")).toBeInTheDocument();
    expect(
      result.queryByText("Select a node or edge to preview it here."),
    ).toBeNull();
  });

  test("orders connection rows outgoing, incoming, self and keeps parallels", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "node", id: "B" });
    flush();
    expect(connectionIds(result.container)).toEqual([
      "e1",
      "e0",
      "e3",
      "e5",
      "e2",
    ]);

    expect(result.getByText("Outgoing")).toBeInTheDocument();
    expect(result.getAllByText("Incoming")).toHaveLength(3);
    expect(result.getByText("Self-loop")).toBeInTheDocument();
    // A self-loop is one row, and two parallel edges are two rows.
    expect(
      result.container.querySelectorAll('[data-edge-id="e2"]'),
    ).toHaveLength(1);
    expect(
      result.container.querySelectorAll('[data-edge-id="e0"]'),
    ).toHaveLength(1);
    expect(
      result.container.querySelectorAll('[data-edge-id="e5"]'),
    ).toHaveLength(1);
  });

  test("keeps group endpoint rows informational and non-focusable", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "node", id: "A" });
    flush();
    const group: HTMLElement = result.getByText("Group One").closest(
      '[data-edge-id="e4"]',
    ) as HTMLElement;
    expect(group.tagName.toLowerCase()).toBe("div");
    expect(group).toHaveAttribute("aria-disabled", "true");
    expect(group.tagName.toLowerCase()).not.toBe("button");
  });

  test("shows No connections for an isolated node", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "node", id: "I" });
    flush();
    expect(result.getByText("No connections")).toBeInTheDocument();
    expect(
      result.getByText("This node is not connected to any edge."),
    ).toBeInTheDocument();
  });

  test("activating a connection row re-roots the panel and focuses the heading", () => {
    const { result } = renderPanel(flowModel());
    fireEvent.click(result.getByRole("button", { name: "Start" }));
    flush();
    fireEvent.click(result.container.querySelector('[data-edge-id="e0"]') as HTMLElement);
    flush();

    const card: HTMLElement = previewCardOf(result.container);
    expect(within(card).getByText("Decision")).toBeInTheDocument();
    expect(within(card).getByText("Decide")).toBeInTheDocument();
    const heading: HTMLElement = result.getByRole("heading", {
      name: "Navigation",
    });
    expect(document.activeElement).toBe(heading);
  });

  test("Back to overview clears the selection", () => {
    const { result } = renderPanel(flowModel());
    fireEvent.click(result.getByRole("button", { name: "Start" }));
    flush();
    fireEvent.click(result.getByRole("button", { name: "Back to overview" }));
    flush();
    expect(
      result.getByText("Select a node or edge to preview it here."),
    ).toBeInTheDocument();
    expect(result.queryByText("Preview")).toBeNull();
  });
});

describe("GraphNavigation edge preview", () => {
  test("shows label, line style, arrow, and from/to endpoint rows", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "edge", id: "e0" });
    flush();

    const preview: HTMLElement = previewOf(result.container);
    expect(within(preview).getByText("go")).toBeInTheDocument();
    expect(within(preview).getByText("Solid")).toBeInTheDocument();
    expect(within(preview).getByText("Arrow")).toBeInTheDocument();
    expect(within(preview).getByText("Endpoints")).toBeInTheDocument();
    expect(result.getByRole("button", { name: "From Start" })).toBeInTheDocument();
    expect(result.getByRole("button", { name: "To Decide" })).toBeInTheDocument();
  });

  test("shows No label, Dashed, and No arrow for a bare dotted edge", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "edge", id: "e1" });
    flush();
    const preview: HTMLElement = previewOf(result.container);
    expect(within(preview).getByText("No label")).toBeInTheDocument();
    expect(within(preview).getByText("Dashed")).toBeInTheDocument();
    expect(within(preview).getByText("No arrow")).toBeInTheDocument();
  });

  test("activating an endpoint row selects that entity", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "edge", id: "e0" });
    flush();
    fireEvent.click(result.getByRole("button", { name: "To Decide" }));
    flush();
    expect(
      within(previewCardOf(result.container)).getByText("Decision"),
    ).toBeInTheDocument();
  });
});

describe("GraphNavigation ER specifics", () => {
  test("a table preview lists fields and relationships and its rows carry fields", () => {
    const { result, setSelection } = renderPanel(erModel());
    setSelection({ kind: "node", id: "User" });
    flush();

    const preview: HTMLElement = previewOf(result.container);
    expect(within(preview).getByText("Table")).toBeInTheDocument();
    expect(within(preview).getByText("1 field")).toBeInTheDocument();
    expect(within(preview).getByText("1 relationship")).toBeInTheDocument();
    const row: HTMLElement = result.container.querySelector(
      '[data-edge-id="r0"]',
    ) as HTMLElement;
    expect(row.textContent).toContain("User.id");
    expect(row.textContent).toContain("Post.authorId");
    expect(row.querySelector("svg")).not.toBeNull();
  });

  test("reverses the ER row glyph when the selected table is the stored to", () => {
    const { result, setSelection } = renderPanel(erModel());
    setSelection({ kind: "node", id: "Post" });
    flush();
    const rows: readonly HTMLElement[] = Array.from(
      result.container.querySelectorAll<HTMLElement>("[data-edge-id]"),
    );
    const authorRow: HTMLElement = rows.find(
      (row: HTMLElement): boolean => row.getAttribute("data-edge-id") === "r0",
    ) as HTMLElement;
    expect(authorRow.textContent).toContain("Post.authorId");
    expect(authorRow.textContent).toContain("User.id");
    const rotated: Element | null = authorRow.querySelector(
      "svg > g[transform]",
    );
    expect(rotated?.getAttribute("transform")).toBe("rotate(180 32 8)");
  });

  test("activating an ER connection row selects and re-roots to the neighbour", () => {
    const { result, setSelection } = renderPanel(erModel());
    setSelection({ kind: "node", id: "User" });
    flush();
    fireEvent.click(result.container.querySelector('[data-edge-id="r0"]') as HTMLElement);
    flush();
    const preview: HTMLElement = previewOf(result.container);
    expect(within(preview).getByText("Post")).toBeInTheDocument();
    expect(within(preview).getByText("3 fields")).toBeInTheDocument();
  });

  test("a relationship preview shows identifying style, cardinality, and endpoint fields", () => {
    const { result, setSelection } = renderPanel(erModel());
    setSelection({ kind: "edge", id: "r0" });
    flush();

    expect(result.getByText("Identifying")).toBeInTheDocument();
    expect(result.getByText("Exactly one to zero or more")).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "From User.id" }),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "To Post.authorId" }),
    ).toBeInTheDocument();
  });

  test("a self-relation endpoints list has one row naming both fields", () => {
    const { result, setSelection } = renderPanel(erModel());
    setSelection({ kind: "edge", id: "r1" });
    flush();
    const rows: readonly HTMLElement[] = result.getAllByRole("button", {
      name: /Self-relation/,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAccessibleName(
      "Self-relation at Post Post.parentId to Post.id",
    );
  });
});

describe("GraphNavigation stacked rows", () => {
  test("stacks a flow connection row as chip, one metadata row, badge, and label", () => {
    const { result, setSelection } = renderPanel(flowModel());
    setSelection({ kind: "node", id: "A" });
    flush();
    const row: HTMLElement = result.container.querySelector(
      '[data-edge-id="e0"]',
    ) as HTMLElement;
    const content: HTMLElement = row.querySelector(
      `span[id="${style.rowContent}"]`,
    ) as HTMLElement;
    expect(
      Array.from(content.children).map((child: Element): string => child.id),
    ).toEqual([
      style.rowChip,
      style.rowMetaRow,
      style.rowNeighborBadge,
      style.rowNeighborLabel,
    ]);

    const meta: HTMLElement = content.querySelector(
      `span[id="${style.rowMetaRow}"]`,
    ) as HTMLElement;
    expect(
      Array.from(meta.children).map((child: Element): string => child.id),
    ).toEqual([style.directionWord, style.rowLine, style.rowArrow]);
    // Line and arrow are no longer their own top-level rows.
    expect(content.querySelector(`:scope > span[id="${style.rowLine}"]`)).toBeNull();
    expect(content.querySelector(`:scope > span[id="${style.rowArrow}"]`)).toBeNull();
    expect(
      content.querySelector(`span[id="${style.rowNeighborLabel}"]`)?.textContent,
    ).toBe("Decide");
  });

  test("renders a long neighbor label entirely with no truncation wrapper", () => {
    const longLabel: string =
      "A very long node label that must be shown entirely without any truncation or clamping, even when it wraps across several lines in the narrow navigation panel";
    const model = fromFlowDocument({
      direction: "TB",
      title: null,
      nodes: [
        { id: "A", label: "Start", lines: ["Start"], shape: "rectangle", groupId: null },
        { id: "L", label: longLabel, lines: [longLabel], shape: "rectangle", groupId: null },
      ],
      edges: [
        {
          id: "e0",
          from: { kind: "node", id: "A" },
          to: { kind: "node", id: "L" },
          label: null,
          lines: [],
          line: "solid",
          arrow: true,
        },
      ],
      groups: [],
    });
    const { result, setSelection } = renderPanel(model);
    setSelection({ kind: "node", id: "A" });
    flush();
    const label: HTMLElement = result.container.querySelector(
      `span[id="${style.rowNeighborLabel}"]`,
    ) as HTMLElement;
    expect(label.textContent).toBe(longLabel);
    expect(label.getAttribute("style")).toBeNull();
    expect(label.querySelector("*")).toBeNull();
  });

  test("keeps the ER connection row to a label row and one field/glyph/field row", () => {
    const { result, setSelection } = renderPanel(erModel());
    setSelection({ kind: "node", id: "User" });
    flush();
    const row: HTMLElement = result.container.querySelector(
      '[data-edge-id="r0"]',
    ) as HTMLElement;
    expect(row.classList.contains(style.erRow)).toBe(true);
    expect(row.classList.contains(style.stackedRow)).toBe(false);
    const children: readonly Element[] = Array.from(row.children);
    expect(children).toHaveLength(2);
    expect(children.map((child: Element): string => child.id)).toEqual([
      style.erLabelRow,
      style.erFieldRow,
    ]);

    const labelRow: Element = children[0];
    expect(
      labelRow.querySelector(`span[id="${style.rowChip}"]`)?.textContent,
    ).toBe("Post.authorId");

    const fieldRow: Element = children[1];
    expect(
      Array.from(fieldRow.children).map((child: Element): string => child.id),
    ).toEqual([style.erField, style.erGlyph, style.erField]);
    expect(
      fieldRow.querySelector(`span[id="${style.erGlyph}"] svg`),
    ).not.toBeNull();
    // The ER row keeps its field/glyph anatomy, not the neighbor-label row.
    expect(row.querySelector(`span[id="${style.rowNeighborLabel}"]`)).toBeNull();
  });

  test("shares one label-chip rule between ER and stacked connection rows", () => {
    const css: string = readFileSync(
      "src/styles/components/GraphNavigation.module.css",
      "utf8",
    );
    const start: number = css.indexOf("& > span#erLabelRow > span#rowChip,");
    expect(start).toBeGreaterThanOrEqual(0);
    const block: string = css.slice(start, css.indexOf("}", start));
    expect(block).toContain("&.stackedRow > span#rowContent > span#rowChip");
    expect(block).toContain("border-radius: var(--radius-pill)");
    expect(block).toContain("background: var(--bg)");
    expect(block).toContain("color: var(--ink-soft)");
    expect(block).toContain("overflow-wrap: anywhere");
  });

  test("marks flow, state, and architecture connection rows as stacked but not ER", () => {
    for (const model of [flowModel(), stateModel(), architectureModel()]) {
      const { result, setSelection } = renderPanel(model);
      const node = model.nodes.find(
        (candidate): boolean =>
          model.edges.some(
            (edge) => edge.from === candidate.id || edge.to === candidate.id,
          ),
      );
      if (node === undefined) {
        throw new Error("Expected a connected node");
      }
      setSelection({ kind: "node", id: node.id });
      flush();
      const row: HTMLElement = result.container.querySelector(
        "[data-edge-id]",
      ) as HTMLElement;
      expect(row.classList.contains(style.stackedRow)).toBe(true);
      expect(
        row.querySelector(`span[id="${style.rowNeighborLabel}"]`)?.getAttribute(
          "style",
        ),
      ).toBeNull();
    }

    const er = renderPanel(erModel());
    er.setSelection({ kind: "node", id: "User" });
    flush();
    expect(
      er.result.container
        .querySelector('[data-edge-id="r0"]')
        ?.classList.contains(style.stackedRow),
    ).toBe(false);
  });

  test("stacks endpoint rows as role, badge, full label", () => {
    const flow = renderPanel(flowModel());
    flow.setSelection({ kind: "edge", id: "e0" });
    flush();
    const from: HTMLElement = flow.result.getByRole("button", {
      name: "From Start",
    });
    expect(
      Array.from(from.children).map((child: Element): string => child.id),
    ).toEqual([style.endpointRole, style.endpointBadge, style.endpointLabel]);

    const er = renderPanel(erModel());
    er.setSelection({ kind: "edge", id: "r0" });
    flush();
    const erFrom: HTMLElement = er.result.getByRole("button", {
      name: "From User.id",
    });
    expect(
      Array.from(erFrom.children).map((child: Element): string => child.id),
    ).toEqual([style.endpointRole, style.endpointBadge, style.endpointLabel]);
    expect(erFrom.querySelector(`span[id="${style.endpointLabel}"]`)).toHaveTextContent(
      "User.id",
    );
  });
});

describe("GraphNavigation reactivity", () => {
  test("renders and re-roots without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        const { result, setSelection } = renderPanel(flowModel());
        setSelection({ kind: "node", id: "B" });
        flush();
        fireEvent.click(result.getByRole("button", { name: /^Outgoing, Store/ }));
        flush();
      },
      { scenario: "graph-navigation", attribution: false },
    );
    expectNoDiagnostics(artifact);
  });
});
