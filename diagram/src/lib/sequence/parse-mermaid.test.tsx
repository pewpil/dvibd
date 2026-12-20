import { describe, expect, test } from "vitest";
import { parseMermaidSequence } from "./parse-mermaid";
import type {
  SequenceBlock,
  SequenceDocument,
  SequenceEvent,
  SequenceIssue,
  SequenceMessageEvent,
  SequenceNoteEvent,
  SequenceParseResult,
  SequenceParticipant,
} from "./types";

function parse(source: string): SequenceParseResult {
  return parseMermaidSequence(source);
}

function documentOf(source: string): SequenceDocument {
  const result: SequenceParseResult = parseMermaidSequence(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function issueCodes(source: string): readonly string[] {
  return parse(source).issues.map((entry: SequenceIssue): string => entry.code);
}

function messages(document: SequenceDocument): readonly SequenceMessageEvent[] {
  return document.events.filter(
    (event: SequenceEvent): event is SequenceMessageEvent =>
      event.kind === "message",
  );
}

function notes(document: SequenceDocument): readonly SequenceNoteEvent[] {
  return document.events.filter(
    (event: SequenceEvent): event is SequenceNoteEvent => event.kind === "note",
  );
}

function participant(document: SequenceDocument, id: string): SequenceParticipant {
  const found: SequenceParticipant | undefined = document.participants.find(
    (candidate: SequenceParticipant): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a participant ${id}`);
  }
  return found;
}

const FULL: string = [
  "---",
  "title: Checkout flow",
  "---",
  "%% a comment the parser drops",
  "sequenceDiagram",
  "  autonumber",
  "  actor Shopper",
  "  participant Cart as Cart service<br/>holds items",
  "  participant Pay as Payment gateway",
  "  Note over Shopper,Pay: Start checkout",
  "  Shopper->>Cart: add item",
  "  Cart-->>Shopper: total",
  "  Cart->>Cart: recalculate",
  "  alt card",
  "    Shopper->>Pay: pay by card",
  "  else cash",
  "    Shopper->>Pay: pay cash",
  "    opt receipt",
  "      Pay-->>Shopper: receipt",
  "    end",
  "  end",
  "  rect rgb(244, 247, 255)",
  "    Note over Pay: Capture later",
  "    loop retry",
  "      Pay->>Pay: retry capture",
  "    end",
  "  end",
].join("\n");

describe("parseMermaidSequence structure", () => {
  test("parses every supported construct in one source", () => {
    const result: SequenceParseResult = parse(FULL);
    expect(result.issues).toHaveLength(0);
    const document: SequenceDocument = documentOf(FULL);

    expect(document.title).toBe("Checkout flow");
    expect(document.autonumber).toBe(true);
    expect(
      document.participants.map((entry: SequenceParticipant): string => entry.id),
    ).toEqual(["Shopper", "Cart", "Pay"]);
    expect(participant(document, "Shopper").kind).toBe("actor");
    expect(participant(document, "Shopper").declared).toBe(true);
    expect(participant(document, "Cart").lines).toEqual([
      "Cart service",
      "holds items",
    ]);

    const allMessages: readonly SequenceMessageEvent[] = messages(document);
    expect(allMessages.map((entry: SequenceMessageEvent): number | null => entry.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(allMessages.map((entry: SequenceMessageEvent): string => entry.line)).toEqual([
      "solid",
      "dashed",
      "solid",
      "solid",
      "solid",
      "dashed",
      "solid",
    ]);
    expect(allMessages.every((entry: SequenceMessageEvent): boolean => entry.arrow)).toBe(
      true,
    );

    const self: SequenceMessageEvent = allMessages[2];
    expect(self.from).toBe("Cart");
    expect(self.to).toBe("Cart");

    const alt: SequenceBlock = document.blocks[0];
    expect(alt.kind).toBe("alt");
    expect(alt.label).toBe("card");
    expect(alt.depth).toBe(0);
    expect(alt.parentId).toBeNull();
    expect(alt.dividers.map((divider): string => divider.label)).toEqual(["cash"]);
    expect(alt.startEvent).toBeLessThan(alt.dividers[0].eventIndex);
    expect(alt.dividers[0].eventIndex).toBeLessThan(alt.endEvent);

    const opt: SequenceBlock = document.blocks[1];
    expect(opt.kind).toBe("opt");
    expect(opt.depth).toBe(1);
    expect(opt.parentId).toBe(alt.id);

    const loop: SequenceBlock = document.blocks[2];
    expect(loop.kind).toBe("loop");
    expect(loop.parentId).toBeNull();

    const rect = document.rects[0];
    expect(rect.color).toBe("rgb(244, 247, 255)");
    expect(rect.startEvent).toBeLessThan(rect.endEvent);

    const noteInsideRect: SequenceNoteEvent | undefined = notes(document).find(
      (entry: SequenceNoteEvent): boolean => entry.label === "Capture later",
    );
    expect(noteInsideRect?.rectId).toBe(rect.id);
    const messageInsideRect: SequenceMessageEvent | undefined = allMessages.find(
      (entry: SequenceMessageEvent): boolean => entry.label === "retry capture",
    );
    expect(messageInsideRect?.rectId).toBe(rect.id);
    expect(messageInsideRect?.blockPath).toContain(loop.id);
  });

  test("keeps first-appearance order and upgrades an implicit id on declaration", () => {
    const document: SequenceDocument = documentOf(
      [
        "sequenceDiagram",
        "  Bob->>Alice: hi",
        "  participant Alice as Alice A.",
        "  actor Carol",
      ].join("\n"),
    );
    expect(
      document.participants.map((entry: SequenceParticipant): string => entry.id),
    ).toEqual(["Bob", "Alice", "Carol"]);
    const alice: SequenceParticipant = participant(document, "Alice");
    expect(alice.declared).toBe(true);
    expect(alice.label).toBe("Alice A.");
    expect(alice.index).toBe(1);
    expect(participant(document, "Bob").declared).toBe(false);
    expect(participant(document, "Carol").kind).toBe("actor");
  });

  test("creates implicit participants from notes", () => {
    const document: SequenceDocument = documentOf(
      "sequenceDiagram\n  Note over A,B: hello",
    );
    expect(
      document.participants.map((entry: SequenceParticipant): string => entry.id),
    ).toEqual(["A", "B"]);
  });

  test("reads a title directive and accessibility text", () => {
    const document: SequenceDocument = documentOf(
      [
        "sequenceDiagram",
        "  title Inline title",
        "  accTitle: Accessible title",
        "  accDescr: Accessible description",
        "  A->>B: x",
      ].join("\n"),
    );
    expect(document.title).toBe("Inline title");
    expect(document.accTitle).toBe("Accessible title");
    expect(document.accDescr).toBe("Accessible description");
  });

  test("reads a multi-line accDescr block", () => {
    const document: SequenceDocument = documentOf(
      [
        "sequenceDiagram",
        "  accDescr {",
        "    First line",
        "    Second line",
        "  }",
        "  A->>B: x",
      ].join("\n"),
    );
    expect(document.accDescr).toBe("First line\nSecond line");
  });
});

describe("parseMermaidSequence messages", () => {
  test("splits labels on the first colon and keeps later punctuation", () => {
    const document: SequenceDocument = documentOf(
      [
        "sequenceDiagram",
        '  A->>B: key: value [x] "quoted"',
        "  B-->>A: 200 OK: done",
        "  C->B: no arrowhead",
        "  D-->A: dashed no head",
      ].join("\n"),
    );
    const allMessages: readonly SequenceMessageEvent[] = messages(document);
    expect(allMessages[0].label).toBe('key: value [x] "quoted"');
    expect(allMessages[1].label).toBe("200 OK: done");
    expect(allMessages[2].arrow).toBe(false);
    expect(allMessages[2].line).toBe("solid");
    expect(allMessages[3].arrow).toBe(false);
    expect(allMessages[3].line).toBe("dashed");
  });

  test("accepts a message without a label", () => {
    const document: SequenceDocument = documentOf("sequenceDiagram\n  A->>B");
    expect(messages(document)[0].label).toBe("");
    expect(messages(document)[0].lines).toEqual([]);
  });

  test("keeps a colon inside a quoted participant id", () => {
    const document: SequenceDocument = documentOf(
      'sequenceDiagram\n  A->>"B: C": hello',
    );
    expect(messages(document)[0].to).toBe("B: C");
    expect(messages(document)[0].label).toBe("hello");
  });

  test("warns for unsupported arrow heads but still draws the message", () => {
    const result: SequenceParseResult = parse(
      "sequenceDiagram\n  A-xB: cross\n  B--)A: async",
    );
    expect(
      result.issues.map((entry: SequenceIssue): string => entry.code),
    ).toEqual(["unsupported-arrow", "unsupported-arrow"]);
    const allMessages: readonly SequenceMessageEvent[] = messages(documentOf(
      "sequenceDiagram\n  A-xB: cross\n  B--)A: async",
    ));
    expect(allMessages).toHaveLength(2);
    expect(allMessages[0].arrow).toBe(true);
    expect(allMessages[1].line).toBe("dashed");
  });

  test("drops activation shorthand with a warning", () => {
    const result: SequenceParseResult = parse(
      "sequenceDiagram\n  A->>+B: call\n  B-->>-A: reply",
    );
    expect(
      result.issues.map((entry: SequenceIssue): string => entry.code),
    ).toEqual([
      "activation-shorthand-ignored",
      "activation-shorthand-ignored",
    ]);
    const allMessages: readonly SequenceMessageEvent[] = messages(
      documentOf("sequenceDiagram\n  A->>+B: call\n  B-->>-A: reply"),
    );
    expect(allMessages[0].to).toBe("B");
    expect(allMessages[1].from).toBe("B");
  });

  test("honours autonumber start and step", () => {
    const document: SequenceDocument = documentOf(
      "sequenceDiagram\n  autonumber 10 5\n  A->>B: one\n  A->>B: two",
    );
    expect(
      messages(document).map((entry: SequenceMessageEvent): number | null => entry.number),
    ).toEqual([10, 15]);
    expect(document.autonumber).toBe(true);
  });
});

describe("parseMermaidSequence notes", () => {
  test("parses over, range, and side notes with a side fallback", () => {
    const result: SequenceParseResult = parse(
      [
        "sequenceDiagram",
        "  Note over A: single",
        "  Note left of A: left",
        "  Note right of B: right",
        "  Note over A,B,C: many",
      ].join("\n"),
    );
    expect(
      result.issues.map((entry: SequenceIssue): string => entry.code),
    ).toEqual(["note-side-fallback", "note-side-fallback", "note-span-truncated"]);
    const parsed: readonly SequenceNoteEvent[] = notes(documentOf(
      [
        "sequenceDiagram",
        "  Note over A: single",
        "  Note left of A: left",
        "  Note right of B: right",
        "  Note over A,B,C: many",
      ].join("\n"),
    ));
    expect(parsed[0].participants).toEqual(["A"]);
    expect(parsed[1].placement).toBe("over");
    expect(parsed[1].participants).toEqual(["A"]);
    expect(parsed[2].placement).toBe("over");
    expect(parsed[2].participants).toEqual(["B"]);
    expect(parsed[3].participants).toEqual(["A", "C"]);
    expect(parsed[3].label).toBe("many");
  });
});

describe("parseMermaidSequence blocks and rects", () => {
  test("records block kinds, generic warnings, and dividers", () => {
    const source: string = [
      "sequenceDiagram",
      "  alt one",
      "    A->>B: x",
      "  else two",
      "    A->>B: y",
      "  else three",
      "    A->>B: z",
      "  end",
      "  par p1",
      "    A->>B: a",
      "  and p2",
      "    A->>B: b",
      "  end",
      "  critical c1",
      "    A->>B: c",
      "  option c2",
      "    A->>B: d",
      "  end",
      "  break b1",
      "    A->>B: e",
      "  end",
      "  opt o1",
      "    A->>B: f",
      "  end",
      "  loop l1",
      "    A->>B: g",
      "  end",
    ].join("\n");
    const result: SequenceParseResult = parse(source);
    expect(
      result.issues.map((entry: SequenceIssue): string => entry.code),
    ).toEqual(["generic-block", "generic-block", "generic-block"]);
    const document: SequenceDocument = documentOf(source);
    expect(document.blocks.map((entry: SequenceBlock): string => entry.kind)).toEqual([
      "alt",
      "par",
      "critical",
      "break",
      "opt",
      "loop",
    ]);
    expect(document.blocks[0].dividers).toHaveLength(2);
    expect(document.blocks[1].dividers).toHaveLength(1);
    expect(document.blocks[2].dividers).toHaveLength(1);
  });

  test("warns for a divider in the wrong block", () => {
    const codes: readonly string[] = issueCodes(
      "sequenceDiagram\n  opt x\n    else y\n  end\n  else orphan",
    );
    expect(codes.filter((code: string): boolean => code === "unexpected-divider")).toHaveLength(2);
  });

  test("consumes a box end without closing a block", () => {
    const source: string = [
      "sequenceDiagram",
      "  box rgb(1,2,3) Group",
      "    participant A",
      "  end",
      "  rect rgb(9,9,9)",
      "    A->>B: x",
      "  end",
    ].join("\n");
    const result: SequenceParseResult = parse(source);
    expect(
      result.issues.map((entry: SequenceIssue): string => entry.code),
    ).toEqual(["box-ignored"]);
    const document: SequenceDocument = documentOf(source);
    expect(participant(document, "A").declared).toBe(true);
    expect(document.rects).toHaveLength(1);
    expect(document.rects[0].endEvent).toBeGreaterThan(document.rects[0].startEvent);
  });

  test("auto-closes an unclosed block with a warning", () => {
    const result: SequenceParseResult = parse(
      "sequenceDiagram\n  alt open\n    A->>B: x",
    );
    expect(
      result.issues.map((entry: SequenceIssue): string => entry.code),
    ).toContain("unclosed-container");
    const document: SequenceDocument = documentOf(
      "sequenceDiagram\n  alt open\n    A->>B: x",
    );
    const last: SequenceEvent = document.events[document.events.length - 1];
    expect(last.kind).toBe("block-end");
    expect(document.blocks[0].endEvent).toBe(last.index);
  });

  test("warns for an end without a container", () => {
    const codes: readonly string[] = issueCodes(
      "sequenceDiagram\n  end\n  A->>B: still parsed",
    );
    expect(codes).toContain("unexpected-end");
    expect(messages(documentOf("sequenceDiagram\n  end\n  A->>B: still parsed"))).toHaveLength(1);
  });
});

describe("parseMermaidSequence ignored constructs", () => {
  test("warns and keeps the model usable", () => {
    const source: string = [
      "sequenceDiagram",
      "  activate A",
      "  deactivate A",
      "  create participant B as Bee",
      "  destroy B",
      "  link A: https://example.com",
      '  links A: {"x": "y"}',
      "  A->>B: still works",
    ].join("\n");
    const codes: readonly string[] = issueCodes(source);
    expect(codes).toEqual([
      "activation-ignored",
      "activation-ignored",
      "create-ignored",
      "destroy-ignored",
      "link-ignored",
      "link-ignored",
    ]);
    const document: SequenceDocument = documentOf(source);
    expect(participant(document, "B").declared).toBe(true);
    expect(messages(document)).toHaveLength(1);
  });

  test("warns for an unknown statement", () => {
    const codes: readonly string[] = issueCodes(
      "sequenceDiagram\n  frobnicate A\n  A->>B: x",
    );
    expect(codes).toEqual(["unsupported-statement"]);
  });
});

describe("parseMermaidSequence errors", () => {
  test("rejects an empty source", () => {
    const result: SequenceParseResult = parse("");
    expect(result.document).toBeNull();
    expect(result.issues[0].severity).toBe("error");
    expect(result.issues[0].code).toBe("empty-source");
  });

  test("rejects a source with no header", () => {
    const result: SequenceParseResult = parse("just some text");
    expect(result.document).toBeNull();
    expect(result.issues[0].code).toBe("missing-header");
  });

  test("rejects another diagram type", () => {
    const result: SequenceParseResult = parse("flowchart TB\n  A-->B");
    expect(result.document).toBeNull();
    expect(result.issues[0].code).toBe("unsupported-diagram-type");
  });

  test("rejects unterminated frontmatter", () => {
    const result: SequenceParseResult = parse(
      "---\ntitle: broken\nsequenceDiagram\n  A->>B: x",
    );
    expect(result.document).toBeNull();
    expect(result.issues[0].code).toBe("unterminated-frontmatter");
  });

  test("treats a comment-only source as empty", () => {
    expect(issueCodes("%% only a comment")).toEqual(["empty-source"]);
  });
});

describe("parseMermaidSequence limits and hostile input", () => {
  test("never throws on malformed input", () => {
    const sources: readonly string[] = [
      "sequenceDiagram",
      "sequenceDiagram\n  ->",
      "sequenceDiagram\n  A->>",
      "sequenceDiagram\n  alt",
      "sequenceDiagram\n  A->>B: \"unterminated",
      "sequenceDiagram\n  A->>B: [[[(((",
      "sequenceDiagram\n  rect\n  end\n  end",
      `sequenceDiagram\n  A->>B: ${"x".repeat(10_000)}`,
      "sequenceDiagram\n  participant\n  actor\n  note",
    ];
    for (const source of sources) {
      expect((): SequenceParseResult => parse(source)).not.toThrow();
    }
  });

  test("caps participants", () => {
    const lines: string[] = ["sequenceDiagram"];
    for (let i: number = 0; i < 300; i += 1) {
      lines.push(`  participant P${i}`);
    }
    const result: SequenceParseResult = parse(lines.join("\n"));
    expect(result.document).not.toBeNull();
    expect(result.document?.participants).toHaveLength(200);
    expect(
      result.issues.some(
        (entry: SequenceIssue): boolean => entry.code === "participant-limit",
      ),
    ).toBe(true);
  });

  test("caps nesting depth", () => {
    const lines: string[] = ["sequenceDiagram"];
    for (let i: number = 0; i < 80; i += 1) {
      lines.push(`  alt level ${i}`);
    }
    for (let i: number = 0; i < 80; i += 1) {
      lines.push("  end");
    }
    const result: SequenceParseResult = parse(lines.join("\n"));
    expect(result.document).not.toBeNull();
    expect(
      result.issues.some(
        (entry: SequenceIssue): boolean => entry.code === "nesting-limit",
      ),
    ).toBe(true);
    expect(result.document?.blocks.length).toBeLessThanOrEqual(64);
  });

  test("strips a byte order mark", () => {
    expect(documentOf("\uFEFFsequenceDiagram\n  A->>B: x").participants).toHaveLength(2);
  });
});

describe("parseMermaidSequence local sources", () => {
  test("parses the five local sequence sources when present", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const directory: string = path.resolve(
      process.cwd(),
      "../docs/diagrams/mermaid/src",
    );
    const names: readonly string[] = [
      "request-lifecycle",
      "auth-session-security",
      "social-api-flows",
      "message-api-flows",
      "upload-storage-flow",
    ];
    let checked: number = 0;
    for (const name of names) {
      const file: string = path.join(directory, `${name}.mmd`);
      if (!fs.existsSync(file)) {
        continue;
      }
      checked += 1;
      const result: SequenceParseResult = parse(fs.readFileSync(file, "utf8"));
      expect(result.document, name).not.toBeNull();
      expect(
        result.issues.filter(
          (entry: SequenceIssue): boolean => entry.severity === "error",
        ),
        name,
      ).toHaveLength(0);
      expect(result.issues, name).toHaveLength(0);
    }
    // The check is optional: a clone without the local sources still passes.
    expect(checked).toBeGreaterThanOrEqual(0);
  });
});
