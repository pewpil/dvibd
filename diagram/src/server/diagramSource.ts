import { query } from "@solidjs/router";
import type { ZodSafeParseResult } from "zod";
import { DIAGRAMS, type DiagramEntry } from "../data/diagrams";
import {
  diagramSlugSchema,
  docsDirectory,
  readMermaidSource,
  type DiagramSourceResult,
} from "./localSource";

/**
 * Mermaid source access for the diagram reader.
 *
 * Diagram sources are local-only files, so this server function reads one on
 * demand from the docs tree. A hosted deployment such as Netlify does not ship
 * that tree: the read then reports `missing` and the reader shows its honest
 * unavailable state. The static catalog is checked first, so an unknown slug
 * or an Archify diagram never reaches the filesystem.
 *
 * Everything server-only (filesystem access, the slug schema, the docs
 * directory, the `server-only` marker) lives in `./localSource`; this module
 * keeps only the `"use server"` declaration so its client stub stays free of
 * the server graph.
 */

/** The slug is not in the static catalog. */
export interface DiagramSourceNotFound {
  readonly status: "not-found";
  readonly slug: string;
}

/** The slug is catalogued, but its source is not a local Mermaid file. */
export interface DiagramSourceUnsupported {
  readonly status: "unsupported";
  readonly slug: string;
}

/**
 * Everything the reader needs to pick a state: the filesystem outcomes from
 * `readMermaidSource` plus the catalog outcomes above.
 */
export type DiagramSourceView =
  | DiagramSourceResult
  | DiagramSourceNotFound
  | DiagramSourceUnsupported;

/**
 * Read one catalogued Mermaid source. Invalid input, unknown slugs, and
 * Archify entries return typed results; only a catalogued Mermaid slug touches
 * the filesystem.
 */
export const getDiagramSource = query(
  async (slug: string): Promise<DiagramSourceView> => {
    "use server";
    const parsed: ZodSafeParseResult<string> =
      diagramSlugSchema.safeParse(slug);
    if (!parsed.success) {
      // Never echo a rejected value: the empty slug says "bad request".
      return { status: "invalid", slug: "", reason: "slug" };
    }
    // `shared-data-model` exists in both the Mermaid and Archify catalogs;
    // Mermaid entries come first, so the reader resolves the Mermaid source.
    const entry: DiagramEntry | undefined = DIAGRAMS.find(
      (diagram: DiagramEntry): boolean => diagram.slug === parsed.data,
    );
    if (entry === undefined) {
      return { status: "not-found", slug: parsed.data };
    }
    if (entry.source !== "mermaid") {
      return { status: "unsupported", slug: parsed.data };
    }
    return readMermaidSource(docsDirectory(), parsed.data);
  },
  "diagramSource",
);
