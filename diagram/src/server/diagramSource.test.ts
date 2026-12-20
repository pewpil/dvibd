import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequestEvent } from "@solidjs/web";
import { provideRequestEvent } from "@solidjs/web/storage";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDiagramSource, type DiagramSourceView } from "./diagramSource";
import { resolveDocsDir } from "./localSource";

const FLOWCHART: string = "flowchart LR\n  Start --> Finish\n";

const CWD: string = path.resolve("fixture", "apps", "diagram");

async function callSource(slug: string): Promise<DiagramSourceView> {
  const event = createRequestEvent(new Request("http://localhost/"));
  return provideRequestEvent(event, () => getDiagramSource(slug));
}

describe("resolveDocsDir", (): void => {
  it("defaults to the docs directory beside the app", (): void => {
    expect(resolveDocsDir(undefined, CWD)).toBe(
      path.join(path.dirname(CWD), "docs", "diagrams"),
    );
  });

  it("returns an absolute override unchanged", (): void => {
    const custom: string = path.resolve("fixture", "custom-diagrams");
    expect(resolveDocsDir(custom, CWD)).toBe(custom);
  });

  it("resolves a relative override against the working directory", (): void => {
    expect(resolveDocsDir(path.join("local", "docs"), CWD)).toBe(
      path.join(CWD, "local", "docs"),
    );
  });

  it("falls back to the default for a blank override", (): void => {
    expect(resolveDocsDir("   ", CWD)).toBe(
      path.join(path.dirname(CWD), "docs", "diagrams"),
    );
  });
});

describe("getDiagramSource", (): void => {
  let workspace: string;
  let docsDir: string;
  let sourceDir: string;

  beforeEach(async (): Promise<void> => {
    workspace = await mkdtemp(path.join(tmpdir(), "diagram-query-"));
    docsDir = path.join(workspace, "docs");
    sourceDir = path.join(docsDir, "mermaid", "src");
    await mkdir(sourceDir, { recursive: true });
  });

  afterEach(async (): Promise<void> => {
    delete process.env.DIAGRAM_DOCS_DIR;
    await rm(workspace, { recursive: true, force: true });
  });

  it("rejects an invalid slug without echoing it", async (): Promise<void> => {
    const slugs: readonly string[] = [
      "",
      "../secret",
      "a/b",
      "UPPER",
      "a".repeat(65),
    ];
    for (const slug of slugs) {
      const result: DiagramSourceView = await callSource(slug);
      expect(result).toEqual({
        status: "invalid",
        slug: "",
        reason: "slug",
      });
      if (slug !== "") {
        expect(JSON.stringify(result)).not.toContain(slug);
      }
    }
  });

  it("reports a slug that is not in the catalog", async (): Promise<void> => {
    expect(await callSource("not-a-slug")).toEqual({
      status: "not-found",
      slug: "not-a-slug",
    });
  });

  it("reports an Archify diagram as unsupported", async (): Promise<void> => {
    for (const slug of ["apps-architecture", "diagram-app"]) {
      expect(await callSource(slug)).toEqual({
        status: "unsupported",
        slug,
      });
    }
  });

  it("reads a catalogued Mermaid source from the configured docs tree", async (): Promise<void> => {
    await writeFile(path.join(sourceDir, "system-topology.mmd"), FLOWCHART);
    process.env.DIAGRAM_DOCS_DIR = docsDir;

    const result: DiagramSourceView = await callSource("system-topology");

    expect(result).toEqual({
      status: "ok",
      slug: "system-topology",
      source: FLOWCHART,
    });
    expect(JSON.stringify(result)).not.toContain(workspace);
  });

  it("resolves the shared slug through the Mermaid catalog entry", async (): Promise<void> => {
    await writeFile(path.join(sourceDir, "shared-data-model.mmd"), FLOWCHART);
    process.env.DIAGRAM_DOCS_DIR = docsDir;

    expect(await callSource("shared-data-model")).toEqual({
      status: "ok",
      slug: "shared-data-model",
      source: FLOWCHART,
    });
  });

  it("reports a missing docs tree without leaking its path", async (): Promise<void> => {
    process.env.DIAGRAM_DOCS_DIR = path.join(workspace, "absent");

    const result: DiagramSourceView = await callSource("system-topology");

    expect(result).toEqual({
      status: "missing",
      slug: "system-topology",
      reason: "docs",
    });
    expect(JSON.stringify(result)).not.toContain(workspace);
  });

  it("reports a missing source file separately from a missing tree", async (): Promise<void> => {
    process.env.DIAGRAM_DOCS_DIR = docsDir;

    expect(await callSource("system-topology")).toEqual({
      status: "missing",
      slug: "system-topology",
      reason: "source",
    });
  });
});
