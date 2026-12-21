import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseMermaidEr } from "./parse-mermaid";
import { resolveErFields, splitErLabel } from "./fields";
import type {
  ErAttribute,
  ErDocument,
  ErEntity,
  ErIssue,
  ErParseResult,
  ErRelationship,
} from "./types";

const REAL_SOURCE: string = "../docs/diagrams/mermaid/src/shared-data-model.mmd";

function documentOf(source: string): ErDocument {
  return documentFrom(parseMermaidEr(source));
}

function documentFrom(result: ErParseResult): ErDocument {
  if (result.document === null) {
    throw new Error(`Expected a parsed document; issues: ${JSON.stringify(result.issues)}`);
  }
  return result.document;
}

function entityNamed(document: ErDocument, id: string): ErEntity {
  const entity: ErEntity | undefined = document.entities.find(
    (candidate: ErEntity): boolean => candidate.id === id,
  );
  if (entity === undefined) {
    throw new Error(`Expected entity ${id}`);
  }
  return entity;
}

function codes(result: ErParseResult): readonly string[] {
  return result.issues.map((issue: ErIssue): string => issue.code);
}

describe("splitErLabel", () => {
  test("splits a final top-level parenthetical into display label and alias", () => {
    expect(splitErLabel("Post.authorId (PostAuthor)")).toEqual({
      displayLabel: "Post.authorId",
      alias: "PostAuthor",
    });
    expect(splitErLabel("  A (B)  ")).toEqual({ displayLabel: "A", alias: "B" });
    // Only the final parenthetical is the alias; earlier ones are text.
    expect(splitErLabel("A (x) (B)")).toEqual({
      displayLabel: "A (x)",
      alias: "B",
    });
  });

  test("keeps the full trimmed label when there is no usable alias", () => {
    expect(splitErLabel(null)).toEqual({ displayLabel: "", alias: null });
    expect(splitErLabel("plain")).toEqual({ displayLabel: "plain", alias: null });
    expect(splitErLabel("(B)")).toEqual({ displayLabel: "(B)", alias: null });
    expect(splitErLabel("A ()")).toEqual({ displayLabel: "A ()", alias: null });
    expect(splitErLabel("A (B(C))")).toEqual({
      displayLabel: "A (B(C))",
      alias: null,
    });
    expect(splitErLabel("B.a (Some; label) @x")).toEqual({
      displayLabel: "B.a (Some; label) @x",
      alias: null,
    });
  });

  test("resolves display label and alias while keeping the raw label", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        '  User ||--o{ Post : "Post.authorId (PostAuthor)"',
        "  User ||--o{ Post : plain",
      ].join("\n"),
    );
    const resolved = resolveErFields(document);
    expect(resolved[0].label).toBe("Post.authorId (PostAuthor)");
    expect(resolved[0].displayLabel).toBe("Post.authorId");
    expect(resolved[0].alias).toBe("PostAuthor");
    expect(resolved[1].displayLabel).toBe("plain");
    expect(resolved[1].alias).toBeNull();
  });
});

describe("parseMermaidEr", () => {
  test("parses a header, implicit entities, every cardinality, and both line styles", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        "  CUSTOMER ||--o{ ORDER : places",
        "  ORDER ||--|{ LINE-ITEM : contains",
        "  CUSTOMER }|..|{ DELIVERY-ADDRESS : uses",
        "  USER |o--o| PROFILE : has",
        "  USER }o--|| ACCOUNT : owns",
      ].join("\n"),
    );

    expect(document.entities.map((entity: ErEntity): string => entity.id)).toEqual([
      "CUSTOMER",
      "ORDER",
      "LINE-ITEM",
      "DELIVERY-ADDRESS",
      "USER",
      "PROFILE",
      "ACCOUNT",
    ]);
    expect(document.relationships).toHaveLength(5);

    const first: ErRelationship = document.relationships[0];
    expect(first.left).toBe("CUSTOMER");
    expect(first.right).toBe("ORDER");
    expect(first.leftCardinality).toBe("exactly-one");
    expect(first.rightCardinality).toBe("zero-or-more");
    expect(first.lineStyle).toBe("identifying");
    expect(first.label).toBe("places");
    expect(first.labelLines).toEqual(["places"]);

    const second: ErRelationship = document.relationships[1];
    expect(second.leftCardinality).toBe("exactly-one");
    expect(second.rightCardinality).toBe("one-or-more");

    const third: ErRelationship = document.relationships[2];
    expect(third.leftCardinality).toBe("one-or-more");
    expect(third.rightCardinality).toBe("one-or-more");
    expect(third.lineStyle).toBe("non-identifying");

    const fourth: ErRelationship = document.relationships[3];
    expect(fourth.leftCardinality).toBe("zero-or-one");
    expect(fourth.rightCardinality).toBe("zero-or-one");

    const fifth: ErRelationship = document.relationships[4];
    expect(fifth.leftCardinality).toBe("zero-or-more");
    expect(fifth.rightCardinality).toBe("exactly-one");
  });

  test("normalizes the mirrored right-side tokens", () => {
    const pairs: readonly (readonly [string, string, string, string])[] = [
      ["A ||--|| B", "exactly-one", "exactly-one", "identifying"],
      ["A |o--o| B", "zero-or-one", "zero-or-one", "identifying"],
      ["A }o--o{ B", "zero-or-more", "zero-or-more", "identifying"],
      ["A }|--|{ B", "one-or-more", "one-or-more", "identifying"],
      ["A o|--|o B", "zero-or-one", "zero-or-one", "identifying"],
      ["A |{..{o B", "one-or-more", "zero-or-more", "non-identifying"],
    ];
    for (const [line, left, right, style] of pairs) {
      const document: ErDocument = documentOf(`erDiagram\n  ${line}\n`);
      const relationship: ErRelationship = document.relationships[0];
      expect(relationship.leftCardinality).toBe(left);
      expect(relationship.rightCardinality).toBe(right);
      expect(relationship.lineStyle).toBe(style);
    }
  });

  test("parses entity blocks with types, comma or space keys, and decoded comments", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        "  User {",
        "    String id PK \"cuid\"",
        "    String postId FK,UK \"part of @@unique([postId, index])\"",
        "    String other PK FK",
        "    PostKind kind \"enum PostKind: STAT | ARTICLE\"",
        "    DateTime updatedAt \"@updatedAt\"",
        "    String multi \"first<br/>second &quot;quoted&quot;\"",
        "  }",
      ].join("\n"),
    );

    const user: ErEntity = entityNamed(document, "User");
    expect(user.attributes).toHaveLength(6);
    const [id, postId, other, kind, updatedAt, multi]: readonly ErAttribute[] =
      user.attributes;
    expect(id).toMatchObject({ name: "id", type: "String", keys: ["PK"], comment: "cuid" });
    expect(postId.keys).toEqual(["FK", "UK"]);
    expect(postId.comment).toBe("part of @@unique([postId, index])");
    expect(other.keys).toEqual(["PK", "FK"]);
    expect(kind.type).toBe("PostKind");
    expect(kind.comment).toBe("enum PostKind: STAT | ARTICLE");
    expect(updatedAt.comment).toBe("@updatedAt");
    expect(multi.commentLines).toEqual(["first", 'second "quoted"']);
    expect(id.line).toBe(3);
  });

  test("keeps header-only and implicit entities in source order", () => {
    const document: ErDocument = documentOf(
      ["erDiagram", "  Empty {", "  }", "  A ||--o{ B : link"].join("\n"),
    );
    expect(document.entities.map((entity: ErEntity): string => entity.id)).toEqual([
      "Empty",
      "A",
      "B",
    ]);
    expect(entityNamed(document, "Empty").attributes).toEqual([]);
  });

  test("supports entity aliases as display names", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        '  p["Person"] {',
        "    String id PK",
        "  }",
        '  p ||--o{ o["Order"] : places',
      ].join("\n"),
    );
    expect(document.entities.map((entity: ErEntity): string => entity.name)).toEqual([
      "Person",
      "Order",
    ]);
    expect(document.entities[0].id).toBe("p");
    expect(document.relationships[0].left).toBe("p");
    expect(document.relationships[0].right).toBe("o");
  });

  test("reads a frontmatter title", () => {
    const document: ErDocument = documentOf(
      ["---", 'title: "Shared model"', "---", "erDiagram", "  A ||--o{ B : x"].join("\n"),
    );
    expect(document.title).toBe("Shared model");
  });

  test("warns about a duplicate entity block and merges its attributes", () => {
    const result: ErParseResult = parseMermaidEr(
      [
        "erDiagram",
        "  User {",
        "    String id PK",
        "  }",
        "  User {",
        "    String email UK",
        "  }",
      ].join("\n"),
    );
    expect(codes(result)).toContain("duplicate-entity");
    const user: ErEntity = entityNamed(documentFrom(result), "User");
    expect(user.attributes.map((attribute: ErAttribute): string => attribute.name)).toEqual([
      "id",
      "email",
    ]);
  });

  test("keeps self and parallel relationships distinct", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        "  Post |o--o{ Post : parent",
        "  User ||--o{ Follow : follower",
        "  User ||--o{ Follow : followee",
        "  User ||--o{ UserBlock : blocker",
        "  User ||--o{ UserBlock : blocked",
      ].join("\n"),
    );
    expect(document.relationships).toHaveLength(5);
    expect(document.relationships[0].left).toBe("Post");
    expect(document.relationships[0].right).toBe("Post");
    expect(new Set(document.relationships.map((r: ErRelationship): string => r.id)).size).toBe(5);
    expect(document.entities).toHaveLength(4);
  });

  test("quoted labels keep their punctuation and decode line breaks", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        '  A ||--o{ B : "B.a (Some; label) @x"',
        '  B ||--o{ C : "C.b<br/>second"',
        "  C ||--o{ D : bare label with spaces",
      ].join("\n"),
    );
    expect(document.relationships[0].label).toBe("B.a (Some; label) @x");
    expect(document.relationships[1].labelLines).toEqual(["C.b", "second"]);
    expect(document.relationships[2].label).toBe("bare label with spaces");
  });

  test("skips %% comments without touching %% inside quoted text", () => {
    const document: ErDocument = documentOf(
      [
        "erDiagram",
        "  %% a full-line comment",
        "  %%{init: {\"theme\": \"dark\"}}%%",
        "  User {",
        '    String id PK "50%% off"',
        "  }",
        "  User ||--o{ Post : links %% trailing comment",
      ].join("\n"),
    );
    expect(document.entities).toHaveLength(2);
    expect(document.entities[0].attributes[0].comment).toBe("50%% off");
    expect(document.relationships[0].label).toBe("links");
  });

  test("returns an error for an empty source", () => {
    const result: ErParseResult = parseMermaidEr("");
    expect(result.document).toBeNull();
    expect(codes(result)).toEqual(["empty-source"]);
  });

  test("returns an error for a missing or wrong header", () => {
    expect(codes(parseMermaidEr("User ||--o{ Post : x"))).toEqual(["missing-header"]);
    expect(codes(parseMermaidEr("flowchart TB\n  A --> B"))).toEqual([
      "unsupported-diagram-type",
    ]);
  });

  test("returns an error for unterminated frontmatter", () => {
    const result: ErParseResult = parseMermaidEr("---\ntitle: x\nerDiagram\n");
    expect(result.document).toBeNull();
    expect(codes(result)).toEqual(["unterminated-frontmatter"]);
  });

  test("warns instead of throwing on malformed and unsupported lines", () => {
    const result: ErParseResult = parseMermaidEr(
      [
        "erDiagram",
        "  direction LR",
        "  not a relationship",
        "  A ||-- B : broken",
        "  }",
        "  A ||--o{ B : ok",
      ].join("\n"),
    );
    expect(result.document).not.toBeNull();
    expect(codes(result)).toEqual(
      expect.arrayContaining([
        "unsupported-statement",
        "unparsed-statement",
        "malformed-relationship",
        "unexpected-brace",
      ]),
    );
    expect(documentOf(
      [
        "erDiagram",
        "  direction LR",
        "  not a relationship",
        "  A ||-- B : broken",
        "  }",
        "  A ||--o{ B : ok",
      ].join("\n"),
    ).relationships).toHaveLength(1);
  });

  test("closes an unterminated entity block with a warning", () => {
    const source: string = ["erDiagram", "  User {", "    String id PK"].join("\n");
    const result: ErParseResult = parseMermaidEr(source);
    expect(codes(result)).toEqual(["unterminated-entity"]);
    expect(documentFrom(result).entities[0].attributes).toHaveLength(1);
  });

  test("caps entities, attributes, and comment lines instead of growing without bound", () => {
    const manyEntities: string[] = ["erDiagram"];
    for (let index: number = 0; index < 300; index += 1) {
      manyEntities.push(`  E${index} ||--o{ F${index} : x`);
    }
    const entitiesResult: ErParseResult = parseMermaidEr(manyEntities.join("\n"));
    expect(entitiesResult.document?.entities).toHaveLength(256);
    expect(codes(entitiesResult)).toContain("entity-limit");

    const attributes: string[] = ["erDiagram", "  User {"];
    for (let index: number = 0; index < 300; index += 1) {
      attributes.push(`    String a${index}`);
    }
    attributes.push("  }");
    const attributesResult: ErParseResult = parseMermaidEr(attributes.join("\n"));
    expect(attributesResult.document?.entities[0].attributes).toHaveLength(256);
    expect(codes(attributesResult)).toContain("attribute-limit");

    const comment: string = Array.from({ length: 100 }, (): string => "line").join("<br/>");
    const commentResult: ErParseResult = parseMermaidEr(
      `erDiagram\n  User {\n    String id "${comment}"\n  }\n`,
    );
    expect(commentResult.document?.entities[0].attributes[0].commentLines).toHaveLength(64);
    expect(codes(commentResult)).toContain("comment-limit");
  });

  test("never throws on hostile input", () => {
    const hostile: readonly string[] = [
      "{".repeat(10_000),
      '"'.repeat(10_000),
      "erDiagram\n  User {\n    " + "A".repeat(100_000),
      "erDiagram\n  A ||--o{ B : \"" + "x".repeat(100_000),
      "erDiagram\n  A[" + "x".repeat(10_000) + "] {",
      "erDiagram\n  " + "||--o{ ".repeat(1_000),
    ];
    for (const source of hostile) {
      expect(() => parseMermaidEr(source)).not.toThrow();
      const result: ErParseResult = parseMermaidEr(source);
      expect(result.document === null || Array.isArray(result.document.entities)).toBe(true);
    }
  });

  test("parses the local shared data model when it is present", () => {
    if (!existsSync(REAL_SOURCE)) {
      return;
    }
    const source: string = readFileSync(REAL_SOURCE, "utf8");
    const result: ErParseResult = parseMermaidEr(source);
    expect(result.issues).toEqual([]);
    const document: ErDocument = documentOf(source);
    expect(document.entities).toHaveLength(23);
    const attributes: number = document.entities.reduce(
      (total: number, entity: ErEntity): number => total + entity.attributes.length,
      0,
    );
    expect(attributes).toBe(146);
    expect(document.relationships).toHaveLength(36);
    expect(
      document.relationships.filter((relationship: ErRelationship): boolean =>
        relationship.left === relationship.right,
      ),
    ).toHaveLength(1);

    const pairCounts: Map<string, number> = new Map<string, number>();
    for (const relationship of document.relationships) {
      const key: string = [relationship.left, relationship.right].sort().join("|");
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    }
    expect(
      [...pairCounts.values()].filter((count: number): boolean => count > 1),
    ).toEqual([2, 2, 2]);

    const markers: Map<string, number> = new Map<string, number>();
    for (const relationship of document.relationships) {
      const key: string = `${relationship.leftCardinality}/${relationship.rightCardinality}`;
      markers.set(key, (markers.get(key) ?? 0) + 1);
    }
    expect(markers.get("exactly-one/zero-or-more")).toBe(27);
    expect(markers.get("zero-or-one/zero-or-more")).toBe(7);
    expect(markers.get("exactly-one/zero-or-one")).toBe(1);
    expect(markers.get("zero-or-one/zero-or-one")).toBe(1);
  });
});
