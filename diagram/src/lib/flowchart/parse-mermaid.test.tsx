import { describe, expect, test } from "vitest";
import { parseMermaidFlowchart } from "./parse-mermaid";
import type {
  FlowDirection,
  FlowDocument,
  FlowIssue,
  FlowNode,
  FlowParseResult,
} from "./types";

function parse(source: string): FlowParseResult {
  return parseMermaidFlowchart(source);
}

function documentOf(source: string): FlowDocument {
  const result: FlowParseResult = parseMermaidFlowchart(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function issueCodes(source: string): readonly string[] {
  return parse(source).issues.map((entry: FlowIssue): string => entry.code);
}

function node(document: FlowDocument, id: string): FlowNode {
  const found: FlowNode | undefined = document.nodes.find(
    (candidate: FlowNode): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a node ${id}`);
  }
  return found;
}

describe("parseMermaidFlowchart headers", () => {
  test("reads every flowchart and graph header direction", () => {
    const cases: readonly (readonly [string, FlowDirection])[] = [
      ["flowchart TB", "TB"],
      ["flowchart TD", "TD"],
      ["flowchart BT", "BT"],
      ["flowchart LR", "LR"],
      ["flowchart RL", "RL"],
      ["graph TB", "TB"],
      ["graph LR", "LR"],
      ["graph", "TB"],
      ["flowchart", "TB"],
      ["FLOWCHART LR", "LR"],
    ];
    for (const [source, direction] of cases) {
      expect(documentOf(source).direction).toBe(direction);
    }
  });

  test("parses a statement on the same line as the header", () => {
    const semicolon: FlowDocument = documentOf("flowchart LR; A --> B");
    expect(semicolon.direction).toBe("LR");
    expect(semicolon.nodes).toHaveLength(2);
    expect(semicolon.edges).toHaveLength(1);

    const inline: FlowDocument = documentOf("flowchart TB A --> B");
    expect(inline.direction).toBe("TB");
    expect(inline.nodes).toHaveLength(2);
    expect(inline.edges).toHaveLength(1);
  });

  test("parses semicolon-separated statements", () => {
    const document: FlowDocument = documentOf(
      "flowchart LR\n  A --> B; B --> C\n",
    );
    expect(document.direction).toBe("LR");
    expect(document.nodes).toHaveLength(3);
    expect(document.edges).toHaveLength(2);
  });

  test("strips a leading byte order mark", () => {
    expect(documentOf("\uFEFFflowchart BT\n  A --> B").direction).toBe("BT");
  });

  test("accepts a header with no statements", () => {
    const document: FlowDocument = documentOf("flowchart TB");
    expect(document.nodes).toEqual([]);
    expect(document.edges).toEqual([]);
    expect(document.groups).toEqual([]);
  });
});

describe("parseMermaidFlowchart frontmatter", () => {
  test("reads the title and ignores other metadata", () => {
    const document: FlowDocument = documentOf(
      "---\ntitle: Deployment map\nconfig:\n  theme: dark\n---\nflowchart LR\n  A --> B\n",
    );
    expect(document.title).toBe("Deployment map");
    expect(document.direction).toBe("LR");
    expect(document.nodes).toHaveLength(2);
    expect(document.edges).toHaveLength(1);
  });

  test("strips quotes around the title", () => {
    expect(
      documentOf('---\ntitle: "Quoted title"\n---\nflowchart TB\n  A\n').title,
    ).toBe("Quoted title");
  });

  test("errors on unterminated frontmatter", () => {
    const result: FlowParseResult = parse("---\ntitle: x\nflowchart TB\n");
    expect(result.document).toBeNull();
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "unterminated-frontmatter",
      line: 1,
    });
  });

  test("has no title when there is no frontmatter", () => {
    expect(documentOf("flowchart TB\n  A\n").title).toBeNull();
  });
});

describe("parseMermaidFlowchart errors", () => {
  test("rejects a non-flowchart diagram type", () => {
    const result: FlowParseResult = parse("sequenceDiagram\n  Alice->>Bob: Hi");
    expect(result.document).toBeNull();
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "unsupported-diagram-type",
      line: 1,
    });
  });

  test("rejects a source without a flowchart header", () => {
    const result: FlowParseResult = parse("A --> B");
    expect(result.document).toBeNull();
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "missing-header",
      line: 1,
    });
  });

  test("rejects an empty source", () => {
    for (const source of ["", "   \n\t", "%% only a comment"]) {
      const result: FlowParseResult = parse(source);
      expect(result.document).toBeNull();
      expect(result.issues[0]).toMatchObject({
        severity: "error",
        code: "empty-source",
      });
    }
  });
});

describe("parseMermaidFlowchart nodes", () => {
  test("reads rectangle, diamond, and cylinder shapes", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  A[Rectangle]\n  B{Diamond}\n  C[(Cylinder)]\n",
    );

    expect(node(document, "A").shape).toBe("rectangle");
    expect(node(document, "A").label).toBe("Rectangle");
    expect(node(document, "B").shape).toBe("diamond");
    expect(node(document, "B").label).toBe("Diamond");
    expect(node(document, "C").shape).toBe("cylinder");
    expect(node(document, "C").label).toBe("Cylinder");
  });

  test("keeps quoted labels verbatim", () => {
    const document: FlowDocument = documentOf(
      'flowchart TB\n  A["Quoted label"]\n',
    );
    expect(node(document, "A").label).toBe("Quoted label");
    expect(node(document, "A").lines).toEqual(["Quoted label"]);
  });

  test("decodes entities and breaks for the label lines", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  A[Line one<br>Line &amp; two]\n",
    );
    const first: FlowNode = node(document, "A");
    expect(first.label).toBe("Line one<br>Line &amp; two");
    expect(first.lines).toEqual(["Line one", "Line & two"]);
  });

  test("falls back to the node id when there is no label", () => {
    const document: FlowDocument = documentOf("flowchart TB\n  plain\n");
    expect(node(document, "plain").label).toBe("plain");
    expect(node(document, "plain").lines).toEqual(["plain"]);
  });

  test("upgrades an implicit node when it is declared later", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  A --> B\n  B[Labeled] --> C\n",
    );
    expect(document.nodes.map((entry: FlowNode): string => entry.id)).toEqual([
      "A",
      "B",
      "C",
    ]);
    expect(node(document, "A").label).toBe("A");
    expect(node(document, "B").label).toBe("Labeled");
    expect(node(document, "C").label).toBe("C");
  });

  test("upgrades an implicit node's shape", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  A --> B\n  A{Decision}\n",
    );
    expect(node(document, "A").shape).toBe("diamond");
    expect(node(document, "A").label).toBe("Decision");
  });
});

describe("parseMermaidFlowchart edges", () => {
  test("records solid and dotted edges with arrows", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  A --> B\n  B -.-> C\n",
    );

    expect(document.edges).toHaveLength(2);
    expect(document.edges[0]).toMatchObject({
      line: "solid",
      arrow: true,
      label: null,
    });
    expect(document.edges[0].from).toEqual({ kind: "node", id: "A" });
    expect(document.edges[0].to).toEqual({ kind: "node", id: "B" });
    expect(document.edges[1].line).toBe("dotted");
    expect(document.edges[1].arrow).toBe(true);
  });

  test("reads pipe and inline edge labels", () => {
    const document: FlowDocument = documentOf(
      'flowchart TB\n  A -->|pipe label| B\n  B -- inline --> C\n  C -- "quoted inline" --> D\n',
    );

    expect(document.edges.map((edge): string | null => edge.label)).toEqual([
      "pipe label",
      "inline",
      "quoted inline",
    ]);
  });

  test("splits an edge label into lines", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  A -->|one<br>two| B\n",
    );
    expect(document.edges[0].lines).toEqual(["one", "two"]);
  });

  test("parses a chain into one edge per hop", () => {
    const document: FlowDocument = documentOf("flowchart TB\n  A --> B --> C\n");

    expect(
      document.edges.map((edge): readonly [string, string] => [
        edge.from.id,
        edge.to.id,
      ]),
    ).toEqual([
      ["A", "B"],
      ["B", "C"],
    ]);
  });

  test("degrades open and thick edges with warnings", () => {
    const result: FlowParseResult = parse(
      "flowchart TB\n  A --- B\n  B ==> C\n",
    );
    expect(result.document).not.toBeNull();
    expect(result.document?.edges.every((edge): boolean => edge.arrow)).toBe(
      true,
    );
    expect(issueCodes("flowchart TB\n  A --- B\n  B ==> C\n")).toEqual(
      expect.arrayContaining(["open-edge-fallback", "thick-edge-fallback"]),
    );
  });

  test("keeps a quoted pipe label with a semicolon whole", () => {
    const document: FlowDocument = documentOf(
      'flowchart TB\n  A -->|"a; b"| B\n',
    );
    expect(document.edges).toHaveLength(1);
    expect(document.edges[0].label).toBe("a; b");
  });
});

describe("parseMermaidFlowchart shapes and statements", () => {
  test("degrades unsupported shapes to rectangles with warnings", () => {
    const result: FlowParseResult = parse(
      "flowchart TB\n  A(Round)\n  B((Circle))\n  C[[Subroutine]]\n  D>Asymmetric]\n",
    );
    const document: FlowDocument | null = result.document;
    if (document === null) {
      throw new Error("Expected a document");
    }
    expect(document.nodes.map((entry: FlowNode): string => entry.shape)).toEqual([
      "rectangle",
      "rectangle",
      "rectangle",
      "rectangle",
    ]);
    expect(
      result.issues.filter((entry: FlowIssue): boolean => entry.code === "unsupported-shape"),
    ).toHaveLength(4);
  });

  test("warns and keeps parsing for styles and unsupported statements", () => {
    const result: FlowParseResult = parse(
      "flowchart TB\n  A --> B\n  classDef warn fill:#f00\n  class A warn\n  style A fill:#0f0\n  linkStyle 0 stroke:#00f\n  click A callback\n",
    );

    expect(
      result.issues.filter(
        (entry: FlowIssue): boolean => entry.code === "unsupported-statement",
      ),
    ).toHaveLength(5);
    expect(result.document?.nodes).toHaveLength(2);
    expect(result.document?.edges).toHaveLength(1);
  });

  test("skips comments without reporting issues", () => {
    const result: FlowParseResult = parse(
      "flowchart TB\n  %% leading comment\n  A --> B %% trailing comment\n",
    );

    expect(result.issues).toHaveLength(0);
    expect(result.document?.nodes).toHaveLength(2);
    expect(result.document?.edges).toHaveLength(1);
  });

  test("skips a Mermaid directive line as a comment without an issue", () => {
    // %%{init: ...}%% is a comment: stripComment removes it, so directives are
    // skipped silently and never reported as a warning.
    const result: FlowParseResult = parse(
      'flowchart TB\n  %%{init: {"theme": "dark"}}%%\n  A\n',
    );
    expect(result.issues).toHaveLength(0);
    expect(result.document?.nodes).toHaveLength(1);
  });
});

describe("parseMermaidFlowchart subgraphs", () => {
  test("groups nodes under a one-level subgraph", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  subgraph one[Group One]\n    A\n    B\n  end\n  C\n",
    );

    expect(document.groups).toHaveLength(1);
    expect(document.groups[0]).toMatchObject({
      id: "one",
      label: "Group One",
      parentId: null,
    });
    expect(node(document, "A").groupId).toBe("one");
    expect(node(document, "B").groupId).toBe("one");
    expect(node(document, "C").groupId).toBeNull();
  });

  test("warns about nesting while keeping the parent link", () => {
    const source: string =
      "flowchart TB\n  subgraph outer\n    subgraph inner\n      A\n    end\n  end\n";
    const document: FlowDocument = documentOf(source);

    expect(
      document.groups.map((group): readonly [string, string | null] => [
        group.id,
        group.parentId,
      ]),
    ).toEqual([
      ["outer", null],
      ["inner", "outer"],
    ]);
    expect(issueCodes(source)).toContain("nested-subgraph");
    expect(node(document, "A").groupId).toBe("inner");
  });

  test("names a label-only subgraph with a generated id", () => {
    const document: FlowDocument = documentOf(
      'flowchart TB\n  subgraph "My Group"\n    A\n  end\n',
    );
    expect(document.groups[0].id).toBe("group_0");
    expect(document.groups[0].label).toBe("My Group");
  });

  test("resolves subgraph endpoints on edges", () => {
    const document: FlowDocument = documentOf(
      "flowchart TB\n  subgraph g1\n    A\n  end\n  subgraph g2\n    B\n  end\n  g1 --> g2\n  g2 --> C\n",
    );

    expect(document.edges[0].from).toEqual({ kind: "group", id: "g1" });
    expect(document.edges[0].to).toEqual({ kind: "group", id: "g2" });
    expect(document.edges[1].from).toEqual({ kind: "group", id: "g2" });
    expect(document.edges[1].to).toEqual({ kind: "node", id: "C" });
  });

  test("warns about unclosed and unexpected subgraph blocks", () => {
    expect(issueCodes("flowchart TB\n  subgraph one\n    A\n")).toContain(
      "unclosed-subgraph",
    );
    expect(issueCodes("flowchart TB\n  A\n  end\n")).toContain(
      "unexpected-end",
    );
    expect(issueCodes("flowchart TB\n  subgraph\n  end\n")).toContain(
      "empty-subgraph",
    );
  });

  test("warns about a direction statement inside the graph", () => {
    expect(
      issueCodes("flowchart TB\n  subgraph one\n    direction LR\n  end\n"),
    ).toContain("ignored-direction");
  });
});

describe("parseMermaidFlowchart malformed statements", () => {
  test("reports a statement it cannot read with its line number", () => {
    const result: FlowParseResult = parse(
      "flowchart TB\n  A --> B\n  --> C\n",
    );
    const entry: FlowIssue | undefined = result.issues.find(
      (candidate: FlowIssue): boolean =>
        candidate.code === "unparsed-statement",
    );
    expect(entry).toMatchObject({ severity: "warning", line: 3 });
  });

  test("reports an edge with no target", () => {
    const result: FlowParseResult = parse("flowchart TB\n  A -->\n");
    expect(result.issues.map((entry: FlowIssue): string => entry.code)).toContain(
      "missing-edge-target",
    );
    expect(result.issues[0].line).toBe(2);
  });

  test("reports trailing content after a node", () => {
    const result: FlowParseResult = parse("flowchart TB\n  A B\n");
    expect(result.issues[0]).toMatchObject({
      severity: "warning",
      code: "trailing-content",
      line: 2,
    });
    expect(result.document?.nodes.map((entry: FlowNode): string => entry.id)).toEqual(
      ["A"],
    );
  });

  test("keeps the rest of the statement for an unterminated label", () => {
    const result: FlowParseResult = parse("flowchart TB\n  A[unterminated\n");
    expect(result.issues.map((entry: FlowIssue): string => entry.code)).toContain(
      "unterminated-label",
    );
    expect(result.document?.nodes[0].label).toBe("unterminated");
  });

  test("decodes a hostile 50,000-hash entity without throwing", () => {
    const hashes: string = "#".repeat(50_000);
    const result: FlowParseResult = parse(
      `flowchart TB\n  A["&${hashes}x41;"] --> B[Done]\n`,
    );
    const first: FlowNode | undefined = result.document?.nodes[0];

    expect(first?.id).toBe("A");
    // The leading hashes are stripped iteratively, then x41 decodes to A.
    expect(first?.lines).toEqual(["A"]);
  });

  test("never throws and always returns a well-formed result", () => {
    const sources: readonly string[] = [
      "",
      "flowchart",
      "flowchart TB\n  [[[",
      "flowchart TB\n  A[unterminated",
      "---\ntitle: x\nflowchart TB\n  A --> B",
      "flowchart TB\n  subgraph\n  end",
      "graph LR\n  A(((",
      "flowchart TB\n  A --> ",
      `flowchart TB\n  A${"[".repeat(50)}`,
      "flowchart TB\n  A --> B\n  end\n  end",
      "flowchart TB\n  A -->|",
      "flowchart TB\r\n  A --> B\r\n",
    ];
    for (const source of sources) {
      expect((): FlowParseResult => parse(source)).not.toThrow();
      const result: FlowParseResult = parse(source);
      expect(Array.isArray(result.issues)).toBe(true);
      if (result.document !== null) {
        expect(Array.isArray(result.document.nodes)).toBe(true);
        expect(Array.isArray(result.document.edges)).toBe(true);
        expect(Array.isArray(result.document.groups)).toBe(true);
      }
    }
  });
});
