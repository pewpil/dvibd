import { describe, expect, test } from "vitest";
import { layoutArchitecture } from "../architecture/layout";
import { parseMermaidArchitecture } from "../architecture/parse-mermaid";
import type {
  ArchitectureDocument,
  ArchitectureLayout,
} from "../architecture/types";
import { layoutEr } from "../er/layout";
import { DEFAULT_ER_METRICS } from "../er/metrics";
import { parseMermaidEr } from "../er/parse-mermaid";
import type { ErDocument, ErLayout } from "../er/types";
import { layoutFlowchart } from "../flowchart/layout";
import { DEFAULT_FLOW_METRICS } from "../flowchart/metrics";
import { parseMermaidFlowchart } from "../flowchart/parse-mermaid";
import type {
  FlowDocument,
  FlowLayout,
  FlowPositionedEdge,
  FlowPositionedNode,
} from "../flowchart/types";
import { layoutState } from "../state/layout";
import type { StateLayout } from "../state/layout";
import { parseMermaidState } from "../state/parse-mermaid";
import type { StateDocument } from "../state/types";
import {
  architectureSelectionBox,
  erSelectionBox,
  flowSelectionBox,
  stateSelectionBox,
  unionBoxes,
} from "./boxes";
import { centeredScroll } from "./center";
import { fromArchitectureDocument } from "./architecture";
import { fromErDocument } from "./er";
import { fromFlowDocument } from "./flow";
import { fromStateDocument, markerNodeId, stateNodeId } from "./state";
import {
  cardinalityLabel,
  cardinalitySummary,
  connectionDirection,
  endpointDescriptor,
  incidentEdges,
  isEdgeSelected,
  isNodeSelected,
  lineStyleLabel,
  shapeLabel,
} from "./types";

const FLOW_SOURCE: string = [
  "flowchart TB",
  "  subgraph one[Group One]",
  "    A[Start] -->|go| B{Decide}",
  "  end",
  "  B --> C[(Store)]",
  "  B -.-> D[Done]",
].join("\n");

function flowDocument(): FlowDocument {
  const result = parseMermaidFlowchart(FLOW_SOURCE);
  if (result.document === null) {
    throw new Error("Expected a parsed flowchart");
  }
  return result.document;
}

const STATE_SOURCE: string = [
  "stateDiagram-v2",
  "  [*] --> Idle",
  "  Idle --> Busy: event arrives",
  "  Busy --> Busy: retry",
  "  Busy --> [*]",
  "  note right of Busy",
  "    Stream stays open",
  "  end note",
].join("\n");

function stateDocument(): StateDocument {
  const result = parseMermaidState(STATE_SOURCE);
  if (result.document === null) {
    throw new Error("Expected a parsed state diagram");
  }
  return result.document;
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

function erDocument(): ErDocument {
  const result = parseMermaidEr(ER_SOURCE);
  if (result.document === null) {
    throw new Error("Expected a parsed ER diagram");
  }
  return result.document;
}

const ARCHITECTURE_SOURCE: string = [
  "architecture-beta",
  "  group dev(server)[Development]",
  "  service web(internet)[Web app] in dev",
  "  service api(server)[API] in dev",
  "  junction hub in dev",
  "  web:R -- L:api",
  "  api:B --> T:hub",
  "  web:B <-- R:hub",
].join("\n");

function architectureDocument(): ArchitectureDocument {
  const result = parseMermaidArchitecture(ARCHITECTURE_SOURCE);
  if (result.document === null) {
    throw new Error("Expected a parsed architecture diagram");
  }
  return result.document;
}

describe("graph view adapters", () => {
  test("maps flowchart nodes, groups, shapes, and line styles", () => {
    const model = fromFlowDocument(flowDocument());
    expect(model.kind).toBe("flow");
    expect(model.nodes).toHaveLength(4);
    const start = model.nodes.find((node) => node.id === "A");
    const decision = model.nodes.find((node) => node.id === "B");
    const database = model.nodes.find((node) => node.id === "C");
    expect(start?.kind).toBe("process");
    expect(start?.group).toBe("Group One");
    expect(decision?.kind).toBe("decision");
    expect(database?.kind).toBe("database");
    const dotted = model.edges.find((edge) => edge.to === "D");
    expect(dotted?.line).toBe("dashed");
    expect(model.groups.get("one")).toBe("Group One");
    expect(model.copy.hint).toBe("Select a node or edge to preview it here.");
  });

  test("maps state nodes and markers to one navigable namespace", () => {
    const document: StateDocument = stateDocument();
    const model = fromStateDocument(document);
    expect(model.kind).toBe("state");
    expect(model.nodes.some((node) => node.id === stateNodeId("Idle"))).toBe(
      true,
    );
    const starts = model.nodes.filter((node) => node.kind === "start");
    const ends = model.nodes.filter((node) => node.kind === "end");
    expect(starts).toHaveLength(1);
    expect(ends).toHaveLength(1);
    expect(starts[0].labelLines).toEqual(["Start"]);
    expect(ends[0].labelLines).toEqual(["End"]);
    expect(model.nodes.some((node) => node.id === markerNodeId(document.markers[0].id))).toBe(true);
    // Notes are annotations, not nodes.
    expect(model.nodes.some((node) => node.labelLines.includes("Stream stays open"))).toBe(false);
    const first = model.edges[0];
    expect(first.from.startsWith("marker:")).toBe(true);
    expect(first.to).toBe(stateNodeId("Idle"));
  });

  test("maps ER entities and relationships with resolved fields", () => {
    const model = fromErDocument(erDocument());
    expect(model.kind).toBe("er");
    expect(model.nodes).toHaveLength(2);
    expect(model.nodes[0].kind).toBe("table");
    expect(model.nodes[1].meta?.[0]).toBe("3 fields");
    const author = model.edges[0];
    expect(author.from).toBe("User");
    expect(author.to).toBe("Post");
    expect(author.fieldFrom).toBe("User.id");
    expect(author.fieldTo).toBe("Post.authorId");
    expect(author.cardinalityFrom).toBe("exactly-one");
    expect(author.cardinalityTo).toBe("zero-or-more");
    expect(model.copy.nodeSection).toBe("Tables");
    expect(model.copy.edgeSection).toBe("Relationships");
  });

  test("maps architecture services, junctions, groups, and connections", () => {
    const model = fromArchitectureDocument(architectureDocument());
    expect(model.kind).toBe("architecture");
    expect(model.nodes).toHaveLength(3);
    const web = model.nodes.find((node) => node.id === "web");
    const hub = model.nodes.find((node) => node.id === "hub");
    expect(web?.kind).toBe("service");
    expect(web?.group).toBe("Development");
    expect(hub?.kind).toBe("junction");
    expect(model.groups.get("dev")).toBe("Development");
    expect(model.copy.hint).toBe(
      "Select a service or connection to preview it here.",
    );
    expect(model.copy.nodeSection).toBe("Services");
    expect(model.copy.edgeSection).toBe("Connections");
    expect(model.copy.emptyBody).toBe(
      "This diagram has no services or connections.",
    );
    expect(model.edges).toHaveLength(3);
    const first = model.edges[0];
    expect(first.from).toBe("web");
    expect(first.to).toBe("api");
    expect(first.line).toBe("solid");
    expect(first.arrow).toBe(false);
    expect(model.edges.some((edge) => edge.arrow)).toBe(true);
  });
});

describe("navigation rows", () => {
  const edge = (id: string, from: string, to: string) => ({
    id,
    from,
    to,
    line: "solid" as const,
    arrow: true,
  });

  test("orders outgoing, incoming, then self-loops with source order inside each", () => {
    const model = {
      kind: "flow" as const,
      nodes: [],
      edges: [
        edge("in-1", "X", "A"),
        edge("out-1", "A", "Y"),
        edge("self", "A", "A"),
        edge("in-2", "Z", "A"),
        edge("out-2", "A", "W"),
        edge("parallel", "X", "A"),
      ],
      groups: new Map<string, string>(),
      copy: fromFlowDocument(flowDocument()).copy,
    };
    expect(incidentEdges(model, "A").map((item) => item.edge.id)).toEqual([
      "out-1",
      "out-2",
      "in-1",
      "in-2",
      "parallel",
      "self",
    ]);
    expect(connectionDirection(model.edges[0], "A")).toBe("incoming");
    expect(connectionDirection(model.edges[1], "A")).toBe("outgoing");
    expect(connectionDirection(model.edges[2], "A")).toBe("self");
  });

  test("summarizes cardinality and line style per kind", () => {
    expect(cardinalityLabel("exactly-one")).toBe("Exactly one");
    expect(cardinalityLabel("zero-or-more")).toBe("Zero or more");
    const summary = cardinalitySummary({
      id: "r",
      from: "A",
      to: "B",
      line: "solid",
      arrow: false,
      cardinalityFrom: "exactly-one",
      cardinalityTo: "one-or-more",
    });
    expect(summary).toBe("Exactly one to one or more");
    expect(
      lineStyleLabel(
        { id: "r", from: "A", to: "B", line: "dashed", arrow: false },
        "er",
      ),
    ).toBe("Non-identifying");
  });

  test("resolves group endpoints as informational and missing endpoints as missing", () => {
    const model = fromFlowDocument(flowDocument());
    const group = endpointDescriptor(model, "one", "group");
    expect(group.kind).toBe("group");
    expect(group.label).toBe("Group One");
    const missing = endpointDescriptor(model, "not-there", undefined);
    expect(missing.kind).toBe("missing");
    const node = endpointDescriptor(model, "A", "node");
    expect(node.kind).toBe("node");
    expect(shapeLabel(node.badge)).toBe("Process");
  });

  test("matches only the selected kind and id", () => {
    const node = { kind: "node" as const, id: "A" };
    expect(isNodeSelected(node, "A")).toBe(true);
    expect(isEdgeSelected(node, "A")).toBe(false);
    expect(isNodeSelected({ kind: "none" }, "A")).toBe(false);
  });
});

describe("selection boxes and centring", () => {
  test("unions points and labels into one flow edge box", () => {
    const layout: FlowLayout = layoutFlowchart(
      flowDocument(),
      DEFAULT_FLOW_METRICS,
    );
    const node: FlowPositionedNode = layout.nodes[0];
    const nodeBox = flowSelectionBox(layout, { kind: "node", id: node.id });
    expect(nodeBox).toEqual({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    });

    const edge: FlowPositionedEdge = layout.edges.find(
      (candidate) => candidate.label !== null,
    ) as FlowPositionedEdge;
    const edgeBox = flowSelectionBox(layout, { kind: "edge", id: edge.id });
    expect(edgeBox).not.toBeNull();
    const minX = Math.min(...edge.points.map((point) => point.x));
    const maxY = Math.max(...edge.points.map((point) => point.y));
    expect(edgeBox?.x).toBeLessThanOrEqual(minX);
    expect((edgeBox?.y ?? 0) + (edgeBox?.height ?? 0)).toBeGreaterThanOrEqual(maxY);
    expect(flowSelectionBox(layout, { kind: "edge", id: "nope" })).toBeNull();
  });

  test("boxes architecture services, junctions, and connections", () => {
    const document: ArchitectureDocument = architectureDocument();
    const layout: ArchitectureLayout = layoutArchitecture(document);
    const service = layout.services[0];
    expect(
      architectureSelectionBox(layout, { kind: "node", id: service.id }),
    ).toEqual({
      x: service.x,
      y: service.y,
      width: service.width,
      height: service.height,
    });
    const junction = layout.junctions[0];
    expect(
      architectureSelectionBox(layout, { kind: "node", id: junction.id }),
    ).toEqual({
      x: junction.x,
      y: junction.y,
      width: junction.width,
      height: junction.height,
    });
    const edge = layout.edges[0];
    const box = architectureSelectionBox(layout, {
      kind: "edge",
      id: edge.id,
    });
    expect(box).not.toBeNull();
    const minX: number = Math.min(...edge.points.map((point) => point.x));
    expect(box?.x).toBeCloseTo(minX, 6);
    expect(
      architectureSelectionBox(layout, { kind: "node", id: "missing" }),
    ).toBeNull();
    expect(
      architectureSelectionBox(layout, { kind: "edge", id: "missing" }),
    ).toBeNull();
  });

  test("boxes state markers and transitions by their prefixed ids", () => {
    const document = stateDocument();
    const layout: StateLayout = layoutState(document);
    const marker = layout.markers[0];
    const markerBox = stateSelectionBox(layout, {
      kind: "node",
      id: markerNodeId(marker.id),
    });
    expect(markerBox).toEqual({
      x: marker.x,
      y: marker.y,
      width: marker.width,
      height: marker.height,
    });
    const transition = layout.transitions[0];
    const transitionBox = stateSelectionBox(layout, {
      kind: "edge",
      id: transition.id,
    });
    expect(transitionBox).not.toBeNull();
    expect(
      stateSelectionBox(layout, { kind: "node", id: stateNodeId("Idle") }),
    ).not.toBeNull();
  });

  test("offsets ER boxes by the layout viewBox origin", () => {
    const layout: ErLayout = layoutEr(erDocument(), DEFAULT_ER_METRICS);
    const entity = layout.entities[0];
    const box = erSelectionBox(layout, { kind: "node", id: entity.id });
    expect(box?.x).toBeCloseTo(entity.x - layout.bounds.minX, 6);
    expect(box?.y).toBeCloseTo(entity.y - layout.bounds.minY, 6);

    const relationship = layout.relationships[0];
    const edgeBox = erSelectionBox(layout, {
      kind: "edge",
      id: relationship.id,
    });
    expect(edgeBox).not.toBeNull();
    expect(edgeBox?.width).toBeGreaterThan(0);
  });

  test("clamps the centred scroll to the scrollable room", () => {
    const viewport = {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 400,
      clientHeight: 300,
      scrollWidth: 2000,
      scrollHeight: 1000,
    };
    const target = centeredScroll(
      { x: 900, y: 500, width: 200, height: 100 },
      1,
      viewport,
    );
    expect(target.left).toBe(1000 - 200);
    expect(target.top).toBe(550 - 150);

    const small = centeredScroll(
      { x: 10, y: 10, width: 100, height: 100 },
      1,
      { ...viewport, scrollWidth: 300, scrollHeight: 200 },
    );
    expect(small).toEqual({ left: 0, top: 0 });

    const clamped = centeredScroll(
      { x: 1900, y: 950, width: 100, height: 50 },
      1,
      viewport,
    );
    expect(clamped.left).toBe(2000 - 400);
    expect(clamped.top).toBe(1000 - 300);

    const zoomed = centeredScroll(
      { x: 400, y: 200, width: 100, height: 100 },
      2,
      viewport,
    );
    expect(zoomed.left).toBe(900 - 200);
    expect(zoomed.top).toBe(500 - 150);
    expect(
      unionBoxes([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 20, y: 30, width: 5, height: 5 },
      ]),
    ).toEqual({ x: 0, y: 0, width: 25, height: 35 });
  });
});
