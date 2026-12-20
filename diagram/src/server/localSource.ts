import "server-only";
import type { Stats } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { env } from "virtual:solid-env/server";

/**
 * Local Mermaid source reading for the diagram reader.
 *
 * Diagram sources are local-only files under docs/diagrams/ (gitignored), so
 * they are read from the filesystem at request time instead of being bundled.
 * A hosted deployment does not ship the docs tree: the read then reports
 * `missing` and the reader shows its unavailable state instead of failing.
 *
 * Only `<docsDir>/mermaid/src/<slug>.mmd` is ever opened. The slug is a plain
 * lowercase identifier, and the resolved file must stay inside the real source
 * directory, so neither `..` nor a symlink can escape it.
 */

/** Longest accepted slug; every catalog slug is far shorter. */
export const MAX_DIAGRAM_SLUG_LENGTH: number = 64;

/** Lowercase ASCII slug: no separators, dots, extension, or percent escapes. */
export const DIAGRAM_SLUG_PATTERN: RegExp = /^[a-z0-9-]+$/u;

/** The checked slug: a lowercase identifier with no path syntax. */
export const diagramSlugSchema: z.ZodString = z
  .string()
  .min(1)
  .max(MAX_DIAGRAM_SLUG_LENGTH)
  .regex(DIAGRAM_SLUG_PATTERN);

/**
 * The docs directory: `DIAGRAM_DOCS_DIR` when set, otherwise the `docs`
 * directory beside this app (`diagram/` runs from the apps directory layout).
 * A relative configured value is resolved against `cwd`. Exported with its
 * inputs so tests can cover it without mutating the environment.
 */
export function resolveDocsDir(
  configured: string | undefined,
  cwd: string,
): string {
  if (configured !== undefined && configured.trim() !== "") {
    return path.resolve(cwd, configured);
  }
  return path.resolve(cwd, "../docs/diagrams");
}

/** The docs directory for this process, from the typed server environment. */
export function docsDirectory(): string {
  return resolveDocsDir(env.DIAGRAM_DOCS_DIR, process.cwd());
}

/** 1 MiB. Diagram sources are a few KB; the cap bounds a hostile file. */
export const MAX_DIAGRAM_SOURCE_BYTES: number = 1024 * 1024;

const SOURCE_EXTENSION: string = ".mmd";
const SOURCE_DIRECTORY_SEGMENTS: readonly string[] = ["mermaid", "src"];

/** A source that the reader can render. */
export interface DiagramSourceOk {
  readonly status: "ok";
  readonly slug: string;
  readonly source: string;
}

/** The docs tree or the source file is absent in this deployment. */
export interface DiagramSourceMissing {
  readonly status: "missing";
  readonly slug: string;
  /** `docs`: the docs tree is absent. `source`: only this file is absent. */
  readonly reason: "docs" | "source";
}

/** The source exists but could not be read safely. */
export interface DiagramSourceUnreadable {
  readonly status: "unreadable";
  readonly slug: string;
  /** `too-large`: over the byte cap. `io`: permission or filesystem error. */
  readonly reason: "io" | "too-large";
}

/** The request or the resolved path is not an acceptable source. */
export interface DiagramSourceInvalid {
  readonly status: "invalid";
  readonly slug: string;
  /**
   * `slug`: not a plain lowercase slug. `path`: resolved outside the source
   * directory or not a regular file. `encoding`: not valid UTF-8.
   */
  readonly reason: "slug" | "path" | "encoding";
}

export type DiagramSourceResult =
  | DiagramSourceOk
  | DiagramSourceMissing
  | DiagramSourceUnreadable
  | DiagramSourceInvalid;

function missing(
  slug: string,
  reason: DiagramSourceMissing["reason"],
): DiagramSourceMissing {
  return { status: "missing", slug, reason };
}

function unreadable(
  slug: string,
  reason: DiagramSourceUnreadable["reason"],
): DiagramSourceUnreadable {
  return { status: "unreadable", slug, reason };
}

function invalid(
  slug: string,
  reason: DiagramSourceInvalid["reason"],
): DiagramSourceInvalid {
  return { status: "invalid", slug, reason };
}

/** The Node error code, without the message or any path it may contain. */
function nodeErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === "string" ? code : undefined;
}

/** Whether an error means the path does not exist (as opposed to a failure). */
function isAbsentError(error: unknown): boolean {
  const code: string | undefined = nodeErrorCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * Read one Mermaid source from `<docsDir>/mermaid/src/<slug>.mmd`.
 *
 * Every failure is a typed result, never a thrown filesystem error, and no
 * result carries an absolute path: the reader UI can render a safe message
 * for every outcome. Slugs are validated before any path is built, and the
 * realpath containment check rejects a symlink that resolves elsewhere.
 */
export async function readMermaidSource(
  docsDir: string,
  slug: string,
): Promise<DiagramSourceResult> {
  if (
    slug.length === 0 ||
    slug.length > MAX_DIAGRAM_SLUG_LENGTH ||
    !DIAGRAM_SLUG_PATTERN.test(slug)
  ) {
    return invalid(slug, "slug");
  }
  if (docsDir.trim() === "") {
    return missing(slug, "docs");
  }

  const sourceRoot: string = path.resolve(
    docsDir,
    ...SOURCE_DIRECTORY_SEGMENTS,
  );
  const target: string = path.join(sourceRoot, `${slug}${SOURCE_EXTENSION}`);

  let realRoot: string;
  try {
    realRoot = await realpath(sourceRoot);
  } catch (error: unknown) {
    return isAbsentError(error) ? missing(slug, "docs") : unreadable(slug, "io");
  }

  let realTarget: string;
  try {
    realTarget = await realpath(target);
  } catch (error: unknown) {
    return isAbsentError(error)
      ? missing(slug, "source")
      : unreadable(slug, "io");
  }

  const relative: string = path.relative(realRoot, realTarget);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return invalid(slug, "path");
  }

  let size: number;
  try {
    const stats: Stats = await stat(realTarget);
    if (!stats.isFile()) {
      return invalid(slug, "path");
    }
    size = stats.size;
  } catch (error: unknown) {
    return isAbsentError(error)
      ? missing(slug, "source")
      : unreadable(slug, "io");
  }
  if (size > MAX_DIAGRAM_SOURCE_BYTES) {
    return unreadable(slug, "too-large");
  }

  let bytes: Uint8Array;
  try {
    bytes = await readFile(realTarget);
  } catch (error: unknown) {
    return isAbsentError(error)
      ? missing(slug, "source")
      : unreadable(slug, "io");
  }
  // The file could have grown between stat and read; recheck the real size.
  if (bytes.byteLength > MAX_DIAGRAM_SOURCE_BYTES) {
    return unreadable(slug, "too-large");
  }

  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return invalid(slug, "encoding");
  }

  return { status: "ok", slug, source };
}
