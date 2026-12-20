import { describe, expect, test } from "vitest";
import { parseMermaidArchitecture } from "./parse-mermaid";
import type {
  ArchitectureAlign,
  ArchitectureDocument,
  ArchitectureEdge,
  ArchitectureGroup,
  ArchitectureIssue,
  ArchitectureParseResult,
  ArchitectureService,
} from "./types";

function parse(source: string): ArchitectureParseResult {
  return parseMermaidArchitecture(source);
}

function documentOf(source: string): ArchitectureDocument {
  const result: ArchitectureParseResult = parseMermaidArchitecture(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function issueCodes(source: string): readonly string[] {
  return parse(source).issues.map((entry: ArchitectureIssue): string => entry.code);
}

function serviceOf(document: ArchitectureDocument, id: string): ArchitectureService {
  const found: ArchitectureService | undefined = document.services.find(
    (candidate: ArchitectureService): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a service ${id}`);
  }
  return found;
}

function groupOf(document: ArchitectureDocument, id: string): ArchitectureGroup {
  const found: ArchitectureGroup | undefined = document.groups.find(
    (candidate: ArchitectureGroup): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a group ${id}`);
  }
  return found;
}

function edgeOf(document: ArchitectureDocument, index: number): ArchitectureEdge {
  const found: ArchitectureEdge | undefined = document.edges[index];
  if (found === undefined) {
    throw new Error(`Expected an edge at ${index}`);
  }
  return found;
}

describe("parseMermaidArchitecture headers", () => {
  test("accepts architecture-beta, the bare architecture alias, and any case", () => {
    for (const source of [
      "architecture-beta",
      "architecture",
      "ARCHITECTURE-BETA",
      "  architecture-beta  ",
    ]) {
      const result: ArchitectureParseResult = parse(source);
      expect(result.document).not.toBeNull();
      expect(result.issues).toEqual([]);
    }
  });

  test("strips a byte order mark and skips comments before the header", () => {
    const document: ArchitectureDocument = documentOf(
      "\uFEFF%% a comment\n\narchitecture-beta\n  service a(server)[A]\n",
    );
    expect(document.services).toHaveLength(1);
  });

  test("errors on an empty source", () => {
    for (const source of ["", "   \n\t", "%% only a comment"]) {
      const result: ArchitectureParseResult = parse(source);
      expect(result.document).toBeNull();
      expect(result.issues[0]).toMatchObject({
        severity: "error",
        code: "empty-source",
      });
    }
  });

  test("errors on a missing header", () => {
    const result: ArchitectureParseResult = parse("service a(server)[A]");
    expect(result.document).toBeNull();
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "missing-header",
    });
  });

  test("errors on another Mermaid diagram type", () => {
    const result: ArchitectureParseResult = parse("flowchart TB\n  A --> B");
    expect(result.document).toBeNull();
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "unsupported-diagram-type",
    });
  });

  test("parses a statement that shares the header line", () => {
    const document: ArchitectureDocument = documentOf(
      "architecture-beta service a(server)[A]",
    );
    expect(document.services).toHaveLength(1);
  });
});

describe("parseMermaidArchitecture frontmatter and title", () => {
  test("reads the frontmatter title and ignores other metadata", () => {
    const document: ArchitectureDocument = documentOf(
      "---\ntitle: System map\nconfig:\n  theme: dark\n---\narchitecture-beta\n  service a(server)[A]\n",
    );
    expect(document.title).toBe("System map");
  });

  test("strips quotes around the frontmatter title", () => {
    expect(
      documentOf('---\ntitle: "Quoted"\n---\narchitecture-beta\n').title,
    ).toBe("Quoted");
  });

  test("reads a title statement", () => {
    expect(documentOf("architecture-beta\ntitle Deployment view\n").title).toBe(
      "Deployment view",
    );
  });

  test("frontmatter wins over a title statement", () => {
    expect(
      documentOf(
        "---\ntitle: Front\n---\narchitecture-beta\ntitle Statement\n",
      ).title,
    ).toBe("Front");
  });

  test("errors on unterminated frontmatter", () => {
    const result: ArchitectureParseResult = parse(
      "---\ntitle: x\narchitecture-beta\n",
    );
    expect(result.document).toBeNull();
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "unterminated-frontmatter",
      line: 1,
    });
  });

  test("warns on an empty title statement", () => {
    expect(issueCodes("architecture-beta\ntitle   \n")).toContain("empty-title");
  });
});

describe("parseMermaidArchitecture declarations", () => {
  test("reads groups, services, and junctions with nesting", () => {
    const document: ArchitectureDocument = documentOf(
      [
        "architecture-beta",
        "  group outer(cloud)[Outer]",
        "  group inner(disk)[Inner] in outer",
        "  service a(server)[Service A] in inner",
        "  service b(database)[Service B]",
        "  junction j in outer",
      ].join("\n"),
    );
    expect(document.groups).toHaveLength(2);
    expect(groupOf(document, "inner").parentId).toBe("outer");
    expect(groupOf(document, "outer").parentId).toBeNull();
    expect(serviceOf(document, "a").groupId).toBe("inner");
    expect(serviceOf(document, "b").groupId).toBeNull();
    expect(document.junctions).toHaveLength(1);
    expect(document.junctions[0].groupId).toBe("outer");
  });

  test("defaults a missing title to the id", () => {
    const document: ArchitectureDocument = documentOf(
      "architecture-beta\n  group g(cloud)\n  service s(server)\n",
    );
    expect(groupOf(document, "g").title).toBe("g");
    expect(serviceOf(document, "s").title).toBe("s");
  });

  test("reads a quoted icon name and keeps an unquoted one", () => {
    const document: ArchitectureDocument = documentOf(
      'architecture-beta\n  service a("logos:aws")[A]\n  service b(server)[B]\n',
    );
    expect(serviceOf(document, "a").icon).toBe("logos:aws");
    expect(serviceOf(document, "b").icon).toBe("server");
  });

  test("resolves a parent declared later without a warning", () => {
    const result: ArchitectureParseResult = parse(
      "architecture-beta\n  service a(server)[A] in later\n  group later(cloud)[Later]\n",
    );
    expect(result.issues).toEqual([]);
    expect(result.document).not.toBeNull();
    if (result.document !== null) {
      expect(serviceOf(result.document, "a").groupId).toBe("later");
    }
  });

  test("warns on a duplicate id and keeps the first declaration", () => {
    const result: ArchitectureParseResult = parse(
      "architecture-beta\n  service a(server)[First]\n  service a(disk)[Second]\n",
    );
    expect(result.document).not.toBeNull();
    expect(issueCodes(
      "architecture-beta\n  service a(server)[First]\n  service a(disk)[Second]\n",
    )).toContain("duplicate-id");
    if (result.document !== null) {
      expect(result.document.services).toHaveLength(1);
      expect(serviceOf(result.document, "a").title).toBe("First");
    }
  });

  test("warns when a service reuses a group id", () => {
    const source: string =
      "architecture-beta\n  group g(cloud)[G]\n  service g(server)[S]\n";
    expect(issueCodes(source)).toContain("duplicate-id");
    expect(documentOf(source).groups).toHaveLength(1);
    expect(documentOf(source).services).toHaveLength(0);
  });

  test("warns on an unknown parent and an invalid parent", () => {
    const source: string = [
      "architecture-beta",
      "  service a(server)[A] in nowhere",
      "  service b(server)[B] in a",
    ].join("\n");
    const codes: readonly string[] = issueCodes(source);
    expect(codes).toContain("unknown-parent");
    expect(codes).toContain("invalid-parent");
    const document: ArchitectureDocument = documentOf(source);
    expect(serviceOf(document, "a").groupId).toBeNull();
    expect(serviceOf(document, "b").groupId).toBeNull();
  });

  test("warns on a group cycle and breaks it", () => {
    const source: string = [
      "architecture-beta",
      "  group a(cloud)[A] in b",
      "  group b(cloud)[B] in a",
    ].join("\n");
    expect(issueCodes(source)).toContain("group-cycle");
    const document: ArchitectureDocument = documentOf(source);
    const parents: readonly (string | null)[] = document.groups.map(
      (group: ArchitectureGroup): string | null => group.parentId,
    );
    expect(parents.filter((parent: string | null): boolean => parent !== null).length).toBe(1);
  });

  test("warns on a missing id", () => {
    expect(issueCodes("architecture-beta\n  group\n")).toContain("missing-id");
  });

  test("warns on an unterminated title and icon", () => {
    expect(
      issueCodes("architecture-beta\n  service a(server[T\n"),
    ).toContain("unterminated-icon");
    expect(
      issueCodes("architecture-beta\n  service b(server)[B\n"),
    ).toContain("unterminated-title");
  });
});

describe("parseMermaidArchitecture icons", () => {
  test("accepts the five built-in icons without a warning", () => {
    const source: string = [
      "architecture-beta",
      "  service a(cloud)[A]",
      "  service b(database)[B]",
      "  service c(disk)[C]",
      "  service d(internet)[D]",
      "  service e(server)[E]",
    ].join("\n");
    expect(parse(source).issues).toEqual([]);
  });

  test("warns on an unknown icon but keeps the name for the fallback", () => {
    const source: string = "architecture-beta\n  service a(widget)[A]\n";
    expect(issueCodes(source)).toContain("unknown-icon");
    expect(serviceOf(documentOf(source), "a").icon).toBe("widget");
  });
});

describe("parseMermaidArchitecture edges", () => {
  const nodes: string =
    "architecture-beta\n  service a(server)[A]\n  service b(server)[B]\n";

  test("reads every arrow form", () => {
    const cases: readonly (readonly [string, boolean, boolean])[] = [
      ["a:R -- L:b", false, false],
      ["a:R --> L:b", false, true],
      ["a:R <-- L:b", true, false],
      ["a:R <--> L:b", true, true],
    ];
    for (const [edge, startArrow, endArrow] of cases) {
      const document: ArchitectureDocument = documentOf(`${nodes}  ${edge}\n`);
      expect(edgeOf(document, 0).startArrow).toBe(startArrow);
      expect(edgeOf(document, 0).endArrow).toBe(endArrow);
    }
  });

  test("reads sides on either end, lower case, and with spaces", () => {
    const document: ArchitectureDocument = documentOf(
      `${nodes}  a : r -- l : b\n`,
    );
    expect(edgeOf(document, 0).from.side).toBe("R");
    expect(edgeOf(document, 0).to.side).toBe("L");
  });

  test("reads the {group} modifier on either end", () => {
    const source: string = [
      "architecture-beta",
      "  group g(cloud)[G]",
      "  service a(server)[A] in g",
      "  service b(server)[B] in g",
      "  a{group}:R -- L:b{group}",
    ].join("\n");
    const document: ArchitectureDocument = documentOf(source);
    expect(edgeOf(document, 0).from.group).toBe(true);
    expect(edgeOf(document, 0).to.group).toBe(true);
  });

  test("warns on a group modifier without an enclosing group", () => {
    const source: string = `${nodes}  a{group}:R -- L:b\n`;
    expect(issueCodes(source)).toContain("group-modifier-without-group");
    expect(edgeOf(documentOf(source), 0).from.group).toBe(false);
  });

  test("keeps an edge label in the model and warns it is not drawn", () => {
    const source: string = `${nodes}  a:R -[reads]- L:b\n`;
    expect(issueCodes(source)).toContain("edge-label-ignored");
    expect(edgeOf(documentOf(source), 0).label).toBe("reads");
  });

  test("warns on a missing port and leaves the side to the layout", () => {
    const source: string = `${nodes}  a -- b\n`;
    expect(issueCodes(source)).toContain("missing-port");
    expect(edgeOf(documentOf(source), 0).from.side).toBeNull();
    expect(edgeOf(documentOf(source), 0).to.side).toBeNull();
  });

  test("warns on an invalid port", () => {
    const source: string = `${nodes}  a:X -- L:b\n`;
    expect(issueCodes(source)).toContain("invalid-port");
    expect(edgeOf(documentOf(source), 0).from.side).toBeNull();
  });

  test("warns on an unknown endpoint and drops the edge", () => {
    const source: string = `${nodes}  a:R -- L:ghost\n`;
    expect(issueCodes(source)).toContain("unknown-endpoint");
    expect(documentOf(source).edges).toHaveLength(0);
  });

  test("keeps self edges and parallel edges", () => {
    const source: string = `${nodes}  a:R -- R:a\n  a:R -- L:b\n  a:R -- L:b\n`;
    const document: ArchitectureDocument = documentOf(source);
    expect(document.edges).toHaveLength(3);
    expect(edgeOf(document, 0).from.id).toBe("a");
    expect(edgeOf(document, 0).to.id).toBe("a");
    expect(edgeOf(document, 1).to.id).toBe("b");
    expect(edgeOf(document, 2).to.id).toBe("b");
  });

  test("resolves an edge declared before its nodes", () => {
    const document: ArchitectureDocument = documentOf(
      "architecture-beta\n  a:R -- L:b\n  service a(server)[A]\n  service b(server)[B]\n",
    );
    expect(document.edges).toHaveLength(1);
  });

  test("warns on trailing content", () => {
    const source: string = `${nodes}  a:R -- L:b leftover\n`;
    expect(issueCodes(source)).toContain("trailing-content");
  });

  test("warns on a missing edge target", () => {
    const source: string = `${nodes}  a:R --\n`;
    expect(issueCodes(source)).toContain("missing-edge-target");
  });
});

describe("parseMermaidArchitecture align hints", () => {
  test("reads row and column hints", () => {
    const document: ArchitectureDocument = documentOf(
      "architecture-beta\n  service a(server)[A]\n  service b(server)[B]\n  align row a b\n  align column a b\n",
    );
    const directions: readonly string[] = document.aligns.map(
      (align: ArchitectureAlign): string => align.direction,
    );
    expect(directions).toEqual(["row", "column"]);
    expect(document.aligns[0].members).toEqual(["a", "b"]);
  });

  test("warns on a bad direction, a short hint, and duplicates", () => {
    const codes: readonly string[] = issueCodes(
      "architecture-beta\n  service a(server)[A]\n  align diagonal a\n  align row a\n  align row a a\n",
    );
    expect(codes).toContain("invalid-align");
    expect(codes).toContain("short-align");
    expect(codes).toContain("duplicate-align-member");
  });

  test("drops unknown members and the hint when too few remain", () => {
    const source: string =
      "architecture-beta\n  service a(server)[A]\n  align row a ghost\n";
    expect(issueCodes(source)).toContain("unknown-align-member");
    expect(documentOf(source).aligns).toHaveLength(0);
  });
});

describe("parseMermaidArchitecture accessibility", () => {
  test("reads accTitle and accDescr", () => {
    const document: ArchitectureDocument = documentOf(
      "architecture-beta\n  accTitle: System map\n  accDescr: Four apps and a database\n",
    );
    expect(document.accessibilityTitle).toBe("System map");
    expect(document.accessibilityDescription).toBe("Four apps and a database");
  });

  test("reads the accDescr brace form", () => {
    const document: ArchitectureDocument = documentOf(
      "architecture-beta\n  accDescr { A grouped service map }\n",
    );
    expect(document.accessibilityDescription).toBe("A grouped service map");
  });
});

describe("parseMermaidArchitecture tolerance", () => {
  test("keeps a semicolon inside a title", () => {
    expect(
      documentOf("architecture-beta\n  service a(server)[One; Two]\n").services[0]
        .title,
    ).toBe("One; Two");
  });

  test("keeps %% inside a title and strips a trailing comment", () => {
    expect(
      documentOf("architecture-beta\n  service a(server)[100%% ok] %% note\n")
        .services[0].title,
    ).toBe("100%% ok");
  });

  test("warns on an unknown statement and an unexpected brace", () => {
    const codes: readonly string[] = issueCodes(
      "architecture-beta\n  nonsense here\n  }\n",
    );
    expect(codes).toContain("unparsed-statement");
    expect(codes).toContain("unexpected-brace");
  });

  test("never throws on hostile input", () => {
    const sources: readonly string[] = [
      "architecture-beta\n  service (((((\n",
      "architecture-beta\n  service a[[[[[\n",
      'architecture-beta\n  service a("""""\n',
      "architecture-beta\n  group a in\n",
      "architecture-beta\n  :R -- L:\n",
      "architecture-beta\n  a:R -- L:b\n  a:R -- L:b\n  a:R -- L:b\n",
      "architecture-beta\n  align row " + "x ".repeat(500) + "\n",
      "architecture-beta\n  service \u{1f600}(\u{1f600})[\u{1f600}]\n",
      "architecture\r\n  service a(server)[A]\r\n",
    ];
    for (const source of sources) {
      const result: ArchitectureParseResult = parse(source);
      expect(Array.isArray(result.issues)).toBe(true);
    }
  });
});

describe("parseMermaidArchitecture caps", () => {
  test("errors on a source over the size cap", () => {
    const source: string = "architecture-beta\n" + "x".repeat(1_000_000);
    const result: ArchitectureParseResult = parse(source);
    expect(result.document).toBeNull();
    expect(result.issues[0]).toMatchObject({
      severity: "error",
      code: "source-too-large",
    });
  });

  test("errors when there are too many entities", () => {
    const lines: string[] = ["architecture-beta"];
    for (let i: number = 0; i < 1001; i += 1) {
      lines.push(`  service s${i}(server)[S${i}]`);
    }
    const result: ArchitectureParseResult = parse(lines.join("\n"));
    expect(result.document).toBeNull();
    expect(
      result.issues.some(
        (entry: ArchitectureIssue): boolean => entry.code === "too-many-elements",
      ),
    ).toBe(true);
  });
});
