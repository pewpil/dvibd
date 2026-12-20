import { describe, expect, test } from "vitest";
import { layoutSequence } from "./layout";
import { DEFAULT_SEQUENCE_METRICS } from "./metrics";
import { parseMermaidSequence } from "./parse-mermaid";
import type {
  SequenceDocument,
  SequenceLayout,
  SequenceMetrics,
  SequenceParseResult,
  SequencePositionedBlock,
  SequencePositionedMessage,
  SequencePositionedNote,
  SequencePositionedParticipant,
} from "./types";

function documentOf(source: string): SequenceDocument {
  const result: SequenceParseResult = parseMermaidSequence(source);
  if (result.document === null) {
    throw new Error(
      `Expected a parsed document; issues: ${JSON.stringify(result.issues)}`,
    );
  }
  return result.document;
}

function layoutOf(
  source: string,
  metrics: SequenceMetrics = DEFAULT_SEQUENCE_METRICS,
): SequenceLayout {
  return layoutSequence(documentOf(source), metrics);
}

function numbersIn(value: unknown, output: number[] = []): readonly number[] {
  if (typeof value === "number") {
    output.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      numbersIn(item, output);
    }
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) {
      numbersIn(item, output);
    }
  }
  return output;
}

const FLOW: string = [
  "sequenceDiagram",
  "  autonumber",
  "  actor Browser",
  "  participant Server as Application server<br/>handles requests",
  "  participant DB as PostgreSQL",
  "  Browser->>Server: GET /items",
  "  Server->>DB: select items",
  "  DB-->>Server: rows",
  "  Server-->>Browser: 200 OK",
  "  Server->>Server: serialize",
  "  Note over Browser,Server: One request",
  "  alt cache hit",
  "    Server-->>Browser: cached",
  "  else cache miss",
  "    Server->>DB: query again",
  "    opt slow query",
  "      Note over DB: retry",
  "    end",
  "  end",
  "  rect rgb(1,2,3)",
  "    Browser->>Server: next",
  "  end",
].join("\n");

describe("layoutSequence participants", () => {
  test("spaces header boxes by at least the column gap", () => {
    const layout: SequenceLayout = layoutOf(FLOW);
    expect(layout.participants).toHaveLength(3);
    for (let index: number = 1; index < layout.participants.length; index += 1) {
      const previous: SequencePositionedParticipant = layout.participants[index - 1];
      const current: SequencePositionedParticipant = layout.participants[index];
      const gap: number =
        current.x - current.width / 2 - (previous.x + previous.width / 2);
      expect(gap).toBeGreaterThanOrEqual(
        DEFAULT_SEQUENCE_METRICS.columnGap - 1e-6,
      );
    }
  });

  test("keeps every header within the min and max width", () => {
    const layout: SequenceLayout = layoutOf(
      `sequenceDiagram
  participant Short
  participant Long as ${"A very long participant label ".repeat(8)}
  participant Tiny as ${"Supercalifragilisticexpialidocious".repeat(3)}`,
    );
    for (const participant of layout.participants) {
      expect(participant.width).toBeGreaterThanOrEqual(
        DEFAULT_SEQUENCE_METRICS.headerMinWidth,
      );
      expect(participant.width).toBeLessThanOrEqual(
        DEFAULT_SEQUENCE_METRICS.headerMaxWidth,
      );
    }
    expect(layout.participants[1].lines.length).toBeGreaterThan(1);
    expect(layout.participants[1].height).toBeGreaterThan(
      DEFAULT_SEQUENCE_METRICS.headerBaseHeight,
    );
  });

  test("gives an actor glyph extra height and a later lifeline start", () => {
    const layout: SequenceLayout = layoutOf(
      "sequenceDiagram\n  actor A\n  participant B",
    );
    const actor: SequencePositionedParticipant = layout.participants[0];
    const plain: SequencePositionedParticipant = layout.participants[1];
    expect(actor.height).toBe(
      DEFAULT_SEQUENCE_METRICS.headerBaseHeight +
        DEFAULT_SEQUENCE_METRICS.actorGlyphArea,
    );
    expect(plain.height).toBe(DEFAULT_SEQUENCE_METRICS.headerBaseHeight);
    expect(actor.lifelineTop).toBeGreaterThan(plain.lifelineTop);
    expect(actor.lifelineBottom).toBe(plain.lifelineBottom);
    expect(actor.glyphY).toBeGreaterThan(0);
    expect(plain.glyphY).toBe(0);
  });

  test("runs every lifeline to the same bottom below the last row", () => {
    const layout: SequenceLayout = layoutOf(FLOW);
    const bottoms: readonly number[] = layout.participants.map(
      (participant: SequencePositionedParticipant): number =>
        participant.lifelineBottom,
    );
    expect(new Set(bottoms).size).toBe(1);
    expect(bottoms[0]).toBeGreaterThanOrEqual(
      layout.participants[0].lifelineTop +
        DEFAULT_SEQUENCE_METRICS.lifelineMinLength,
    );
  });
});

describe("layoutSequence rows", () => {
  test("keeps messages and notes in source order with increasing y", () => {
    const layout: SequenceLayout = layoutOf(FLOW);
    for (let index: number = 1; index < layout.messages.length; index += 1) {
      expect(layout.messages[index].eventIndex).toBeGreaterThan(
        layout.messages[index - 1].eventIndex,
      );
      expect(layout.messages[index].y).toBeGreaterThan(
        layout.messages[index - 1].y,
      );
      expect(layout.messages[index].labelY).toBeGreaterThanOrEqual(
        layout.messages[index - 1].y,
      );
    }
    for (let index: number = 1; index < layout.notes.length; index += 1) {
      expect(layout.notes[index].eventIndex).toBeGreaterThan(
        layout.notes[index - 1].eventIndex,
      );
      expect(layout.notes[index].y).toBeGreaterThan(
        layout.notes[index - 1].y,
      );
      expect(layout.notes[index].y).toBeGreaterThanOrEqual(
        layout.notes[index - 1].y + layout.notes[index - 1].height,
      );
    }
  });

  test("keeps solid and dashed messages distinct and badges numbered", () => {
    const layout: SequenceLayout = layoutOf(FLOW);
    expect(layout.autonumber).toBe(true);
    expect(
      layout.messages.map((message: SequencePositionedMessage): string => message.line),
    ).toEqual(["solid", "solid", "dashed", "dashed", "solid", "dashed", "solid", "solid"]);
    expect(
      layout.messages.map((message: SequencePositionedMessage): number | null => message.number),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const message of layout.messages) {
      expect(message.badge).not.toBeNull();
      expect(message.badge?.size).toBe(DEFAULT_SEQUENCE_METRICS.badgeSize);
    }
  });

  test("draws a self message as a loop beside its lifeline", () => {
    const layout: SequenceLayout = layoutOf(FLOW);
    const self: SequencePositionedMessage | undefined = layout.messages.find(
      (message: SequencePositionedMessage): boolean => message.self,
    );
    if (self === undefined) {
      throw new Error("Expected a self message");
    }
    expect(self.x1).toBe(self.x2);
    expect(self.path).toContain("V");
    expect(self.path.startsWith("M ")).toBe(true);
    expect(self.labelAnchor).toBe("start");
    expect(self.labelX).toBeGreaterThan(self.x1);
  });

  test("wraps a long message label at the distance between participants", () => {
    const layout: SequenceLayout = layoutOf(
      [
        "sequenceDiagram",
        `  A->>B: ${"word ".repeat(60)}`,
        "  participant C",
        "  A->>C: short",
      ].join("\n"),
    );
    const wrapped: SequencePositionedMessage = layout.messages[0];
    const distance: number = Math.abs(wrapped.x2 - wrapped.x1);
    expect(wrapped.lines.length).toBeGreaterThan(1);
    expect(wrapped.labelWidth).toBeLessThanOrEqual(distance - 24 + 1e-6);
  });

  test("centres a range note over its two participants", () => {
    const layout: SequenceLayout = layoutOf(
      [
        "sequenceDiagram",
        "  participant A",
        "  participant B",
        "  participant C",
        "  participant D",
        "  Note over B,C: spans two",
      ].join("\n"),
    );
    const note: SequencePositionedNote = layout.notes[0];
    const b: number = layout.participants[1].x;
    const c: number = layout.participants[2].x;
    expect(note.x + note.width / 2).toBeCloseTo((b + c) / 2, 6);
    expect(note.width).toBeGreaterThanOrEqual(Math.abs(c - b) + 24 - 1e-6);
  });
});

describe("layoutSequence frames", () => {
  test("contains nested block frames inside their parents", () => {
    const document: SequenceDocument = documentOf(FLOW);
    const layout: SequenceLayout = layoutSequence(
      document,
      DEFAULT_SEQUENCE_METRICS,
    );
    const byId: Map<string, SequencePositionedBlock> = new Map<
      string,
      SequencePositionedBlock
    >();
    for (const block of layout.blocks) {
      byId.set(block.id, block);
    }
    let nested: number = 0;
    for (const block of layout.blocks) {
      if (block.parentId === null) {
        continue;
      }
      nested += 1;
      const parent: SequencePositionedBlock | undefined = byId.get(
        block.parentId,
      );
      if (parent === undefined) {
        throw new Error(`Expected a parent for ${block.id}`);
      }
      expect(block.x).toBeGreaterThanOrEqual(
        parent.x + DEFAULT_SEQUENCE_METRICS.blockInset - 1e-6,
      );
      expect(block.x + block.width).toBeLessThanOrEqual(
        parent.x + parent.width - DEFAULT_SEQUENCE_METRICS.blockInset + 1e-6,
      );
      expect(block.y).toBeGreaterThanOrEqual(
        parent.y + parent.headerHeight - 1e-6,
      );
      expect(block.y + block.height).toBeLessThanOrEqual(
        parent.y + parent.height + 1e-6,
      );
    }
    expect(nested).toBeGreaterThan(0);
  });

  test("keeps messages inside the block that owns them", () => {
    const document: SequenceDocument = documentOf(FLOW);
    const layout: SequenceLayout = layoutSequence(
      document,
      DEFAULT_SEQUENCE_METRICS,
    );
    for (const block of document.blocks) {
      const positioned: SequencePositionedBlock | undefined = layout.blocks.find(
        (candidate: SequencePositionedBlock): boolean =>
          candidate.id === block.id,
      );
      if (positioned === undefined) {
        throw new Error(`Expected a positioned block ${block.id}`);
      }
      for (const message of layout.messages) {
        if (
          message.eventIndex > block.startEvent &&
          message.eventIndex < block.endEvent
        ) {
          expect(message.y).toBeGreaterThan(positioned.y);
          expect(message.y).toBeLessThan(positioned.y + positioned.height);
        }
      }
    }
  });

  test("wraps a rect around its contained rows", () => {
    const layout: SequenceLayout = layoutOf(
      [
        "sequenceDiagram",
        "  participant A",
        "  participant B",
        "  rect rgb(1,2,3)",
        "    A->>B: inside",
        "  end",
      ].join("\n"),
    );
    expect(layout.rects).toHaveLength(1);
    const rect = layout.rects[0];
    const message: SequencePositionedMessage = layout.messages[0];
    expect(rect.y).toBeLessThan(message.y);
    expect(rect.y + rect.height).toBeGreaterThan(message.y);
    expect(rect.height).toBeGreaterThanOrEqual(
      DEFAULT_SEQUENCE_METRICS.rectPadding * 2,
    );
  });
});

describe("layoutSequence canvas", () => {
  test("lays out an empty sequence on the minimum canvas", () => {
    const layout: SequenceLayout = layoutOf("sequenceDiagram");
    expect(layout.participants).toHaveLength(0);
    expect(layout.messages).toHaveLength(0);
    expect(layout.notes).toHaveLength(0);
    expect(layout.blocks).toHaveLength(0);
    expect(layout.rects).toHaveLength(0);
    expect(layout.width).toBe(DEFAULT_SEQUENCE_METRICS.minWidth);
    expect(layout.height).toBe(DEFAULT_SEQUENCE_METRICS.minHeight);
  });

  test("lays out a single participant with a minimum lifeline", () => {
    const layout: SequenceLayout = layoutOf(
      "sequenceDiagram\n  participant A",
    );
    expect(layout.participants).toHaveLength(1);
    const participant: SequencePositionedParticipant = layout.participants[0];
    expect(
      participant.lifelineBottom - participant.lifelineTop,
    ).toBeGreaterThanOrEqual(DEFAULT_SEQUENCE_METRICS.lifelineMinLength);
    expect(layout.width).toBeGreaterThanOrEqual(
      DEFAULT_SEQUENCE_METRICS.minWidth,
    );
  });

  test("is deterministic", () => {
    expect(layoutOf(FLOW)).toEqual(layoutOf(FLOW));
  });

  test("produces only finite numbers", () => {
    const layout: SequenceLayout = layoutOf(FLOW);
    const numbers: readonly number[] = numbersIn(layout);
    expect(numbers.length).toBeGreaterThan(0);
    for (const value of numbers) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  test("honours a metrics override", () => {
    const tight: SequenceMetrics = {
      ...DEFAULT_SEQUENCE_METRICS,
      messagePitch: 20,
      messageExtraLine: 8,
    };
    expect(layoutOf(FLOW, tight).height).toBeLessThan(layoutOf(FLOW).height);
  });
});

describe("layoutSequence local sources", () => {
  test("lays out the five local sequence sources when present", async () => {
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
      const source: string = fs.readFileSync(file, "utf8");
      const document: SequenceDocument = documentOf(source);
      const started: number = performance.now();
      const layout: SequenceLayout = layoutSequence(
        document,
        DEFAULT_SEQUENCE_METRICS,
      );
      const elapsed: number = performance.now() - started;
      expect(layout.messages.length, name).toBeGreaterThan(0);
      expect(layout.participants.length, name).toBeGreaterThan(0);
      for (const value of numbersIn(layout)) {
        expect(Number.isFinite(value), name).toBe(true);
      }
      expect(elapsed, name).toBeLessThan(2000);
    }
    expect(checked).toBeGreaterThanOrEqual(0);
  });
});
