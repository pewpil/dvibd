import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_DIAGRAM_SOURCE_BYTES,
  readMermaidSource,
  type DiagramSourceResult,
} from "./localSource";

const FLOWCHART: string = "flowchart TD\n  A[Start] --> B[Done]\n";

describe("readMermaidSource", (): void => {
  let workspace: string;
  let docsDir: string;
  let sourceDir: string;

  beforeEach(async (): Promise<void> => {
    workspace = await mkdtemp(path.join(tmpdir(), "diagram-source-"));
    docsDir = path.join(workspace, "docs");
    sourceDir = path.join(docsDir, "mermaid", "src");
    await mkdir(sourceDir, { recursive: true });
  });

  afterEach(async (): Promise<void> => {
    await rm(workspace, { recursive: true, force: true });
  });

  it("reads a Mermaid source as UTF-8 text", async (): Promise<void> => {
    await writeFile(path.join(sourceDir, "system-topology.mmd"), FLOWCHART);
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "system-topology",
    );
    expect(result).toEqual({
      status: "ok",
      slug: "system-topology",
      source: FLOWCHART,
    });
  });

  it("reports a missing docs tree", async (): Promise<void> => {
    const result: DiagramSourceResult = await readMermaidSource(
      path.join(workspace, "absent"),
      "system-topology",
    );
    expect(result).toEqual({
      status: "missing",
      slug: "system-topology",
      reason: "docs",
    });
  });

  it("reports a missing source file separately", async (): Promise<void> => {
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "not-there",
    );
    expect(result).toEqual({
      status: "missing",
      slug: "not-there",
      reason: "source",
    });
  });

  it("treats an empty docs directory as unavailable", async (): Promise<void> => {
    const result: DiagramSourceResult = await readMermaidSource(
      "  ",
      "system-topology",
    );
    expect(result).toEqual({
      status: "missing",
      slug: "system-topology",
      reason: "docs",
    });
  });

  it("rejects path syntax, extensions, case, and overlong slugs", async (): Promise<void> => {
    const slugs: readonly string[] = [
      "",
      "../secret",
      "a/b",
      "/etc/passwd",
      "system-topology.mmd",
      "UPPER",
      "a".repeat(65),
    ];
    for (const slug of slugs) {
      const result: DiagramSourceResult = await readMermaidSource(
        docsDir,
        slug,
      );
      expect(result.status).toBe("invalid");
      if (result.status === "invalid") {
        expect(result.reason).toBe("slug");
      }
    }
  });

  it("rejects a symlink that escapes the source directory", async (): Promise<void> => {
    const secret: string = path.join(workspace, "secret.mmd");
    await writeFile(secret, FLOWCHART);
    await symlink(secret, path.join(sourceDir, "escape.mmd"));
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "escape",
    );
    expect(result).toEqual({
      status: "invalid",
      slug: "escape",
      reason: "path",
    });
  });

  it("allows a symlink that stays inside the source directory", async (): Promise<void> => {
    await writeFile(path.join(sourceDir, "real.mmd"), FLOWCHART);
    await symlink(
      path.join(sourceDir, "real.mmd"),
      path.join(sourceDir, "alias.mmd"),
    );
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "alias",
    );
    expect(result).toEqual({ status: "ok", slug: "alias", source: FLOWCHART });
  });

  it("rejects a directory where the source file should be", async (): Promise<void> => {
    await mkdir(path.join(sourceDir, "folder.mmd"));
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "folder",
    );
    expect(result).toEqual({
      status: "invalid",
      slug: "folder",
      reason: "path",
    });
  });

  it("refuses a source over the byte cap", async (): Promise<void> => {
    const oversized: Uint8Array = new Uint8Array(
      MAX_DIAGRAM_SOURCE_BYTES + 1,
    );
    await writeFile(path.join(sourceDir, "oversized.mmd"), oversized);
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "oversized",
    );
    expect(result).toEqual({
      status: "unreadable",
      slug: "oversized",
      reason: "too-large",
    });
  });

  it("rejects a source that is not valid UTF-8", async (): Promise<void> => {
    await writeFile(
      path.join(sourceDir, "binary.mmd"),
      new Uint8Array([0xff, 0xfe, 0x00]),
    );
    const result: DiagramSourceResult = await readMermaidSource(
      docsDir,
      "binary",
    );
    expect(result).toEqual({
      status: "invalid",
      slug: "binary",
      reason: "encoding",
    });
  });
});
