import { describe, expect, test } from "vitest";
import { parseMermaidState } from "./parse-mermaid";
import type {
  StateDocument,
  StateIssue,
  StateMarker,
  StateNode,
  StateNote,
  StateParseResult,
  StateTransition,
} from "./types";

/**
 * A source shaped like the real `message-realtime-sse` state diagram: aliases
 * with long descriptions, a start marker, a cycle back to Streaming, an end
 * marker, and both block and inline notes. Authored here so the test never
 * depends on the local docs tree.
 */
const SSE_SOURCE: string = [
  "---",
  "title: Message conversation SSE stream lifecycle",
  "---",
  "%% Scope: GET /conversations/[id]/events",
  "stateDiagram-v2",
  "  [*] --> SessionGuard",
  "",
  '  state "Current user guard via signed message_session cookie" as SessionGuard',
  '  state "401 no-store Sign in required" as Unauthorized401',
  '  state "ID parameter validation" as IdGuard',
  '  state "200 SSE response open" as SseOpen',
  '  state "Streaming active with ready frame sent" as Streaming',
  '  state "2 second poll timer fires" as PollTick',
  '  state "Emit message frames" as MessageFrames',
  '  state "Poll reschedule" as PollReschedule',
  '  state "Closed after 25 second lifetime" as ClosedLifetime',
  "",
  "  SessionGuard --> Unauthorized401: currentUser returns null",
  "  SessionGuard --> IdGuard: signed-in AuthUser found",
  "  IdGuard --> SseOpen: valid conversation id",
  "  SseOpen --> Streaming: enqueue ready frame and start stream timers",
  "  note right of SseOpen",
  "    Status 200 with content-type text/event-stream",
  "    cache-control no-cache, no-transform",
  "    after defaults to now and receiptAfter defaults to now",
  "  end note",
  "  note right of Streaming: Stream start sends event ready with empty JSON object",
  "  Streaming --> PollTick: 2 second poll timer fires",
  "  PollTick --> MessageFrames: stream is open",
  "  MessageFrames --> PollReschedule: enqueue message frame per DTO",
  "  PollReschedule --> Streaming: stream still open, schedule next 2 second poll",
  "  Streaming --> ClosedLifetime: 25 second lifetime timer fires",
  "  ClosedLifetime --> [*]",
].join("\n");

function parse(source: string): StateParseResult {
  return parseMermaidState(source);
}

function documentOf(source: string): StateDocument {
  const result: StateParseResult = parseMermaidState(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function issueCodes(source: string): readonly string[] {
  return parse(source).issues.map((entry: StateIssue): string => entry.code);
}

function node(document: StateDocument, id: string): StateNode {
  const found: StateNode | undefined = document.states.find(
    (candidate: StateNode): boolean => candidate.id === id,
  );
  if (found === undefined) {
    throw new Error(`Expected a state ${id}`);
  }
  return found;
}

describe("parseMermaidState headers and frontmatter", () => {
  test("parses a real-source-shaped state diagram", () => {
    const document: StateDocument = documentOf(SSE_SOURCE);

    expect(document.title).toBe("Message conversation SSE stream lifecycle");
    expect(document.direction).toBe("TB");
    expect(document.states).toHaveLength(9);
    expect(document.transitions).toHaveLength(11);
    expect(document.notes).toHaveLength(2);
    expect(
      document.markers.map((marker: StateMarker): string => marker.kind),
    ).toEqual(["start", "end"]);
    expect(
      document.markers.every(
        (marker: StateMarker): boolean => marker.scopeId === null,
      ),
    ).toBe(true);
  });

  test("keeps the source order of states and transitions", () => {
    const document: StateDocument = documentOf(SSE_SOURCE);

    expect(document.states[0].id).toBe("SessionGuard");
    expect(document.states[document.states.length - 1].id).toBe(
      "ClosedLifetime",
    );
    expect(
      document.transitions.map((transition: StateTransition): string => transition.id),
    ).toEqual([
      "t0",
      "t1",
      "t2",
      "t3",
      "t4",
      "t5",
      "t6",
      "t7",
      "t8",
      "t9",
      "t10",
    ]);
  });

  test("reads a direction statement and defaults to TB", () => {
    expect(documentOf("stateDiagram-v2\n  direction LR\n  A --> B").direction).toBe(
      "LR",
    );
    expect(documentOf("stateDiagram-v2\n  A --> B").direction).toBe("TB");
  });

  test("strips a leading byte order mark", () => {
    expect(
      documentOf("\uFEFFstateDiagram-v2\n  A --> B").states,
    ).toHaveLength(2);
  });

  test("warns on the v1 header but still parses it", () => {
    const result: StateParseResult = parse("stateDiagram\n  A --> B");
    expect(issueCodes("stateDiagram\n  A --> B")).toContain(
      "state-diagram-v1",
    );
    expect(result.document?.states).toHaveLength(2);
  });

  test("accepts comments and skips them without issues", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  %% a comment\n  A --> B %% trailing\n",
    );
    expect(result.issues).toHaveLength(0);
    expect(result.document?.transitions).toHaveLength(1);
  });

  test("returns errors for unusable sources", () => {
    const empty: StateParseResult = parse("");
    expect(empty.document).toBeNull();
    expect(empty.issues[0]).toMatchObject({
      severity: "error",
      code: "empty-source",
      line: 1,
    });

    const other: StateParseResult = parse("flowchart TB\n  A --> B");
    expect(other.document).toBeNull();
    expect(other.issues[0].code).toBe("unsupported-diagram-type");

    const headerless: StateParseResult = parse("hello\n  A --> B");
    expect(headerless.document).toBeNull();
    expect(headerless.issues[0].code).toBe("missing-header");

    const frontmatter: StateParseResult = parse(
      "---\ntitle: Broken\nstateDiagram-v2\n",
    );
    expect(frontmatter.document).toBeNull();
    expect(frontmatter.issues[0]).toMatchObject({
      severity: "error",
      code: "unterminated-frontmatter",
      line: 1,
    });
  });

  test("accepts an empty body after the header", () => {
    const document: StateDocument = documentOf("stateDiagram-v2");
    expect(document.states).toEqual([]);
    expect(document.transitions).toEqual([]);
    expect(document.notes).toEqual([]);
    expect(document.markers).toEqual([]);
  });
});

describe("parseMermaidState states", () => {
  test("reads aliases, descriptions, and implicit states", () => {
    const document: StateDocument = documentOf(
      [
        "stateDiagram-v2",
        '  state "Long label" as Alias',
        "  Plain",
        "  Described : extra text",
        "  Alias --> Described",
        "  Implicit --> Plain",
      ].join("\n"),
    );

    expect(node(document, "Alias").label).toBe("Long label");
    expect(node(document, "Alias").kind).toBe("state");
    expect(node(document, "Plain").lines).toEqual(["Plain"]);
    expect(node(document, "Described").lines).toEqual(["extra text"]);
    expect(node(document, "Implicit").lines).toEqual(["Implicit"]);
  });

  test("appends repeated descriptions as more lines", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  A : first\n  A : second\n",
    );
    expect(node(document, "A").lines).toEqual(["first", "second"]);
  });

  test("reads choice, fork, and join pseudo states", () => {
    const document: StateDocument = documentOf(
      [
        "stateDiagram-v2",
        "  state c <<choice>>",
        "  state f <<fork>>",
        "  state j <<join>>",
      ].join("\n"),
    );
    expect(node(document, "c").kind).toBe("choice");
    expect(node(document, "f").kind).toBe("fork");
    expect(node(document, "j").kind).toBe("join");
  });

  test("warns on an unknown pseudo state", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  state x <<history>>\n",
    );
    expect(result.issues.map((entry: StateIssue): string => entry.code)).toContain(
      "unsupported-pseudo-state",
    );
    expect(result.document?.states[0].kind).toBe("state");
  });

  test("parses composites, keeps parent ids, and warns once", () => {
    const result: StateParseResult = parse(
      [
        "stateDiagram-v2",
        "  state Active {",
        "    [*] --> One",
        "    One --> Two",
        "    state Inner {",
        "      Two --> Three",
        "    }",
        "  }",
      ].join("\n"),
    );
    const document: StateDocument | null = result.document;
    if (document === null) {
      throw new Error("Expected a document");
    }
    expect(node(document, "Active").kind).toBe("composite");
    expect(node(document, "One").parentId).toBe("Active");
    expect(node(document, "Two").parentId).toBe("Active");
    expect(node(document, "Inner").parentId).toBe("Active");
    expect(node(document, "Three").parentId).toBe("Inner");
    expect(
      result.issues.filter(
        (entry: StateIssue): boolean => entry.code === "composite-flattened",
      ),
    ).toHaveLength(1);
    expect(
      document.markers.find(
        (marker: StateMarker): boolean => marker.kind === "start",
      )?.scopeId,
    ).toBe("Active");
  });

  test("bounds composite nesting instead of recursing without limit", () => {
    const lines: string[] = ["stateDiagram-v2"];
    for (let depth: number = 0; depth < 12; depth += 1) {
      lines.push(`  state Level${depth} {`);
    }
    lines.push("    A --> B");
    for (let depth: number = 0; depth < 12; depth += 1) {
      lines.push("  }");
    }
    const source: string = lines.join("\n");

    expect((): StateParseResult => parse(source)).not.toThrow();
    expect(issueCodes(source)).toContain("max-composite-depth");
    // Content below the depth cap is skipped, not parsed.
    expect(documentOf(source).transitions).toHaveLength(0);
    expect(documentOf(source).states.length).toBeGreaterThan(0);
  });

  test("warns on a direction inside a composite", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  direction LR\n  state Box {\n    direction TB\n    A --> B\n  }\n",
    );
    expect(result.document?.direction).toBe("LR");
    expect(result.issues.map((entry: StateIssue): string => entry.code)).toContain(
      "composite-direction",
    );
  });
});

describe("parseMermaidState transitions", () => {
  test("splits a label at the first colon and keeps later colons", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  A --> B: retry: after 2s, then wait\n",
    );
    expect(document.transitions[0].label).toBe("retry: after 2s, then wait");
    expect(document.transitions[0].lines).toEqual([
      "retry: after 2s, then wait",
    ]);
  });

  test("keeps arrows inside a transition label", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  A --> B: retry --> later\n",
    );
    expect(document.transitions[0].from).toEqual({ kind: "state", id: "A" });
    expect(document.transitions[0].to).toEqual({ kind: "state", id: "B" });
    expect(document.transitions[0].label).toBe("retry --> later");
  });

  test("reads a description that contains an arrow", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  A : sends --> later\n",
    );
    expect(node(document, "A").lines).toEqual(["sends --> later"]);
    expect(document.transitions).toHaveLength(0);
  });

  test("resolves [*] as start when it is the source and end when it is the target", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  [*] --> A\n  A --> [*]\n  [*] --> B\n",
    );
    const starts: readonly StateTransition[] = document.transitions.filter(
      (transition: StateTransition): boolean => transition.from.kind === "start",
    );
    const ends: readonly StateTransition[] = document.transitions.filter(
      (transition: StateTransition): boolean => transition.to.kind === "end",
    );
    expect(starts).toHaveLength(2);
    expect(ends).toHaveLength(1);
    // One start marker is shared by both outgoing transitions in the scope.
    expect(
      document.markers.filter(
        (marker: StateMarker): boolean => marker.kind === "start",
      ),
    ).toHaveLength(1);
    expect(starts[0].from.id).toBe(starts[1].from.id);
  });

  test("accepts unlabelled transitions and arrow variants", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  A --> B\n  B -> C\n",
    );
    expect(document.transitions).toHaveLength(2);
    expect(document.transitions[0].label).toBeNull();
    expect(document.transitions[0].lines).toEqual([]);
  });

  test("warns for a malformed endpoint and keeps the rest", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  A --> {broken}\n  B --> C\n",
    );
    expect(
      result.issues.map((entry: StateIssue): string => entry.code),
    ).toContain("malformed-transition");
    expect(result.document?.transitions).toHaveLength(1);
  });
});

describe("parseMermaidState notes", () => {
  test("reads block notes on both sides and inline notes", () => {
    const document: StateDocument = documentOf(
      [
        "stateDiagram-v2",
        "  A --> B",
        "  note right of A",
        "    first line",
        "    second line",
        "  end note",
        "  note left of B : inline text",
      ].join("\n"),
    );
    expect(document.notes).toHaveLength(2);
    const [block, inline] = document.notes as readonly StateNote[];
    expect(block.side).toBe("right");
    expect(block.targetId).toBe("A");
    expect(block.lines).toEqual(["first line", "second line"]);
    expect(inline.side).toBe("left");
    expect(inline.targetId).toBe("B");
    expect(inline.lines).toEqual(["inline text"]);
  });

  test("creates a target state for a note that comes first", () => {
    const document: StateDocument = documentOf(
      "stateDiagram-v2\n  note right of Later : hello\n  Later --> Done\n",
    );
    expect(node(document, "Later").lines).toEqual(["Later"]);
  });

  test("warns on an unterminated note block and still records it", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  note left of A\n    unfinished\n",
    );
    expect(
      result.issues.map((entry: StateIssue): string => entry.code),
    ).toContain("unterminated-note");
    expect(result.document?.notes[0].lines).toEqual(["unfinished"]);
  });

  test("warns on a malformed note and an [*] target", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  note beside A : text\n  note right of [*] : text\n",
    );
    const codes: readonly string[] = result.issues.map(
      (entry: StateIssue): string => entry.code,
    );
    expect(codes).toContain("malformed-note");
    expect(codes).toContain("invalid-note-target");
    expect(result.document?.notes).toHaveLength(0);
  });
});

describe("parseMermaidState unsupported input", () => {
  test("warns on styling and keeps the states", () => {
    const result: StateParseResult = parse(
      [
        "stateDiagram-v2",
        "  classDef bad fill:#f00",
        "  class A bad",
        "  style A fill:#0f0",
        "  A --> B:::bad",
      ].join("\n"),
    );
    expect(
      result.issues.filter(
        (entry: StateIssue): boolean => entry.code === "unsupported-styling",
      ).length,
    ).toBeGreaterThanOrEqual(3);
    expect(result.document?.states.map((state: StateNode): string => state.id)).toEqual(
      ["A", "B"],
    );
  });

  test("warns on concurrent regions", () => {
    const result: StateParseResult = parse(
      "stateDiagram-v2\n  state Box {\n    A --> B\n    --\n    C --> D\n  }\n",
    );
    expect(
      result.issues.map((entry: StateIssue): string => entry.code),
    ).toContain("unsupported-concurrency");
    expect(result.document?.transitions).toHaveLength(2);
  });

  test("never throws on hostile or broken input", () => {
    const junk: readonly string[] = [
      "",
      "stateDiagram-v2\n<<<<\n}}}\nnote\nstate\nA -->\n: : :\n```\n",
      'stateDiagram-v2\n  state "unterminated as\n  A --> --> B\n',
      "stateDiagram-v2\n  note right of\n  end note\n  end note\n",
      `stateDiagram-v2\n${"A --> B\n".repeat(500)}`,
    ];
    for (const source of junk) {
      expect((): StateParseResult => parse(source)).not.toThrow();
    }
  });

  test("warns on an unreadable line instead of dropping the document", () => {
    const result: StateParseResult = parse("stateDiagram-v2\n  :::\n  A --> B\n");
    expect(
      result.issues.map((entry: StateIssue): string => entry.code),
    ).toContain("malformed-line");
    expect(result.document?.transitions).toHaveLength(1);
  });
});
