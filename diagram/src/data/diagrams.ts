/**
 * The local diagram catalog.
 *
 * The source manifests live under docs/diagrams/ in the repository, but that
 * directory is local-only and gitignored, so it cannot be imported at runtime
 * or bundled. The entries below are copied verbatim from
 * docs/diagrams/mermaid/manifest.json and docs/diagrams/archify/manifest.json
 * at build time of this source file. Keep them in step by hand when a manifest
 * changes.
 */

export type DiagramSource = "mermaid" | "archify";

export type MermaidDiagramType =
  | "flowchart"
  | "sequenceDiagram"
  | "stateDiagram-v2"
  | "erDiagram";

export type ArchifyDiagramType = "architecture" | "sequence" | "erd";

export interface DiagramEntry {
  readonly slug: string;
  readonly title: string;
  readonly source: DiagramSource;
  readonly type: string;
  readonly typeLabel: string;
  readonly category: string | null;
  readonly use: string;
}

export interface CategoryGroup {
  readonly name: string;
  readonly diagrams: readonly DiagramEntry[];
}

export interface SourceGroup {
  readonly source: DiagramSource;
  readonly label: string;
  readonly diagrams: readonly DiagramEntry[];
  readonly categories: readonly CategoryGroup[];
}

export const MERMAID_VERSION: string = "12.4.1";

export const SOURCE_LABELS: Record<DiagramSource, string> = {
  mermaid: "Mermaid",
  archify: "Archify",
};

/**
 * Manifest order of the Mermaid categories. The menu renders categories in
 * this order and uses it to pick the first matching category during search.
 */
export const MERMAID_CATEGORIES: readonly string[] = [
  "Architecture and delivery",
  "Data and database",
  "Auth, APIs, realtime, and storage",
  "Routes and UI states",
];

export const MERMAID_TYPE_LABELS: Record<MermaidDiagramType, string> = {
  flowchart: "Flowchart",
  sequenceDiagram: "Sequence",
  "stateDiagram-v2": "State",
  erDiagram: "ER diagram",
};

export const ARCHIFY_TYPE_LABELS: Record<ArchifyDiagramType, string> = {
  architecture: "Architecture",
  sequence: "Sequence",
  erd: "ER diagram",
};

interface MermaidManifestEntry {
  readonly slug: string;
  readonly title: string;
  readonly type: MermaidDiagramType;
  readonly category: string;
  readonly use: string;
}

interface ArchifyManifestEntry {
  readonly slug: string;
  readonly title: string;
  readonly type: ArchifyDiagramType;
  readonly use: string;
}

const MERMAID_ENTRIES: readonly MermaidManifestEntry[] = [
  {
    slug: "system-topology",
    title: "System topology for dvibd, social, message, and diagram",
    type: "flowchart",
    category: "Architecture and delivery",
    use: "Local and production topology: four apps and ports, the static diagrams server on 3004, the diagram app's flowchart reader and local .mmd source read, shared ORM, per-app clients and sessions, PostgreSQL, Netlify CDN and streaming function, and upload storage.",
  },
  {
    slug: "request-lifecycle",
    title: "Production Netlify and local Vite request lifecycle",
    type: "sequenceDiagram",
    category: "Architecture and delivery",
    use: "Request path through static delivery, streaming SSR, middleware, server functions, API routes, sessions, and Prisma for the product apps, with diagram reusing the Start SSR path and reading local .mmd sources for its flowchart reader.",
  },
  {
    slug: "build-deploy-pipeline",
    title: "Per-app build and Netlify deployment pipeline",
    type: "flowchart",
    category: "Architecture and delivery",
    use: "Per-app build for four apps, shared ORM generation for the data-bearing apps, Vite client and server outputs, streaming function wrapper, hosted migrations, runtime environment including diagram's optional DIAGRAM_DOCS_DIR, and the deferred TypeScript 7 plugin integration.",
  },
  {
    slug: "local-development-services",
    title: "Local development services and setup",
    type: "flowchart",
    category: "Architecture and delivery",
    use: "Local setup, Docker PostgreSQL, ORM generation and migrations, ./exec service control for four apps plus the static diagrams server, dev ports, diagram's local .mmd source read with DIAGRAM_DOCS_DIR, LOCAL_ENV lock, and local production server.",
  },
  {
    slug: "verification-workflow",
    title: "Per-app verification workflow",
    type: "flowchart",
    category: "Architecture and delivery",
    use: "Typecheck, lint, Vitest client and server projects including diagram's source-reader and flowchart suites, build outputs, local SSR and API probes, ./exec check, and artifact hygiene.",
  },
  {
    slug: "shared-data-model",
    title: "Shared 23-model Prisma data model",
    type: "erDiagram",
    category: "Data and database",
    use: "Full shared schema with all 23 models, scalar attributes, keys, relationships, cardinalities, and enum value notes.",
  },
  {
    slug: "database-migration-workflow",
    title: "Database development and migration workflow",
    type: "flowchart",
    category: "Data and database",
    use: "Shared Prisma schema and generated clients for the data-bearing apps, local Docker PostgreSQL migrations, hosted Prisma Postgres deployment, environment locking, seed separation, and diagram's no-database scope.",
  },
  {
    slug: "auth-session-security",
    title: "Shared auth, session, and security flow",
    type: "sequenceDiagram",
    category: "Auth, APIs, realtime, and storage",
    use: "Request-security guards, Zod validation, rate limits, password hashing, signed session cookies, expiry, logout, and security headers across the three session-bearing apps; diagram has no session or API yet.",
  },
  {
    slug: "dvibd-routes-api",
    title: "dvibd routes, middleware, API, and runtime",
    type: "flowchart",
    category: "Auth, APIs, realtime, and storage",
    use: "dvibd route groups, middleware, marketing and account pages, header, footer and theme behavior, contact and auth form states, auth and health API routes, typed environment, and local vs built runtime.",
  },
  {
    slug: "social-api-flows",
    title: "Social auth, session, read, and write flows",
    type: "sequenceDiagram",
    category: "Auth, APIs, realtime, and storage",
    use: "Social auth and session handling, feed and profile reads, signed-out Discover, interaction and content writes, settings, notifications, revalidation keys, ownership guards, and rate limits.",
  },
  {
    slug: "message-api-flows",
    title: "Message API request and response flows",
    type: "sequenceDiagram",
    category: "Auth, APIs, realtime, and storage",
    use: "Message auth, health, conversations, direct chats, join/leave/mute/read actions, messages, event setup, user search, and uploads entry and exit.",
  },
  {
    slug: "message-realtime-sse",
    title: "Message conversation SSE stream lifecycle",
    type: "stateDiagram-v2",
    category: "Auth, APIs, realtime, and storage",
    use: "SSE stream auth, rate limit, access checks, cursor handling, headers, ready frame, message and receipt polling, presence touch, lifetime close, cancellation, and errors.",
  },
  {
    slug: "upload-storage-flow",
    title: "Message upload, storage adapter, and read flows",
    type: "sequenceDiagram",
    category: "Auth, APIs, realtime, and storage",
    use: "Upload validation and metadata cleanup, local filesystem and private Supabase Storage drivers, signed URLs, proxied reads and headers, message attachment linkage, and server-only environment rules.",
  },
  {
    slug: "social-public-discover",
    title: "Signed-out social Home and public Discover flow",
    type: "flowchart",
    category: "Routes and UI states",
    use: "Session resolution, signed-out Hero and public Discover without feed chrome or composer, login-gated interactions, and loading, error, and empty states.",
  },
  {
    slug: "social-route-states",
    title: "Social route and surface states",
    type: "flowchart",
    category: "Routes and UI states",
    use: "Social routes and surface-state map with canonical copy and transitions across Home, Explore, Notifications, Bookmarks, Profile, Post, Settings, auth, and 404.",
  },
  {
    slug: "message-route-states",
    title: "Message route and surface states",
    type: "flowchart",
    category: "Routes and UI states",
    use: "Message workspace routes, desktop and mobile screens, conversation list and thread states, info and account states, auth, and canonical copy and actions.",
  },
  {
    slug: "dvibd-marketing-states",
    title: "dvibd marketing routes, shell, and form states",
    type: "flowchart",
    category: "Routes and UI states",
    use: "dvibd routes and shell state map plus Contact, Login, and Signup form state machines, theme resolution, external app destinations, 404, and the missing /contact endpoint.",
  },
  {
    slug: "diagram-route-states",
    title: "Diagram app routes, reader, and surface states",
    type: "flowchart",
    category: "Routes and UI states",
    use: "Diagram routes, flowchart reader, and surface states: desktop sidebar and mobile drawer library with linked flowchart rows, 24-diagram static catalog, search and no-matches, empty catalog, disclosure defaults, disabled planned create controls, theme toggle, /d/:slug reader with getDiagramSource reading local .mmd sources, flowchart parse and layered layout, source view, canvas zoom, pan, and fit, and loading, render error, read error, source unavailable, not found, and unsupported states with no session, API routes, or database.",
  },
];

const ARCHIFY_ENTRIES: readonly ArchifyManifestEntry[] = [
  {
    slug: "apps-architecture",
    title: "Apps architecture",
    type: "architecture",
    use: "System topology, request path, data path, and deployment path for dvibd, social, message, and diagram, including the dvibd marketing and account surface and the diagram app's flowchart reader",
  },
  {
    slug: "diagram-app",
    title: "Diagram app architecture",
    type: "architecture",
    use: "Diagram app architecture: Solid Start on 3005, Document, App, router, middleware, and server config, the static 24-entry catalog, sidebar and drawer with linked flowchart rows, the /d/:slug flowchart reader, getDiagramSource reading local .mmd sources under DIAGRAM_DOCS_DIR, custom parser and layered layout, source view and canvas controls, client and server tests, disabled planned create, planned /new, docs sources on 3004, build and Netlify parity with no deploy, and no Prisma, database, session, or API routes yet",
  },
  {
    slug: "dvibd-marketing",
    title: "dvibd marketing surface",
    type: "architecture",
    use: "dvibd marketing and account GUI: route shells, header and footer, theme resolution, contact form limitation, login and signup flows, external app destinations, and shared server runtime",
  },
  {
    slug: "message-api",
    title: "Message API architecture",
    type: "architecture",
    use: "Message auth/session, conversation, message, SSE, upload metadata/storage, user, and rate-limit request paths",
  },
  {
    slug: "social-api",
    title: "Social API flows",
    type: "sequence",
    use: "Social auth/session, query reads, interaction writes, content writes, settings, and notification paths",
  },
  {
    slug: "shared-data-model",
    title: "Shared data model",
    type: "erd",
    use: "Full shared 23-model Prisma schema, enums, and key relations; authored at standard quality for the dense schema",
  },
];

const MERMAID_DIAGRAMS: readonly DiagramEntry[] = MERMAID_ENTRIES.map(
  (entry: MermaidManifestEntry): DiagramEntry => ({
    slug: entry.slug,
    title: entry.title,
    source: "mermaid",
    type: entry.type,
    typeLabel: MERMAID_TYPE_LABELS[entry.type],
    category: entry.category,
    use: entry.use,
  }),
);

const ARCHIFY_DIAGRAMS: readonly DiagramEntry[] = ARCHIFY_ENTRIES.map(
  (entry: ArchifyManifestEntry): DiagramEntry => ({
    slug: entry.slug,
    title: entry.title,
    source: "archify",
    type: entry.type,
    typeLabel: ARCHIFY_TYPE_LABELS[entry.type],
    category: null,
    use: entry.use,
  }),
);

/** All 24 diagrams: 18 Mermaid and 6 Archify, in manifest order. */
export const DIAGRAMS: readonly DiagramEntry[] = [
  ...MERMAID_DIAGRAMS,
  ...ARCHIFY_DIAGRAMS,
];

/** Case-insensitive match over title, category, use description, and type label. */
export function filterDiagrams(
  diagrams: readonly DiagramEntry[],
  query: string,
): readonly DiagramEntry[] {
  const normalized: string = query.trim().toLowerCase();
  if (normalized === "") {
    return diagrams;
  }
  return diagrams.filter((diagram: DiagramEntry): boolean => {
    const haystack: readonly string[] = [
      diagram.title,
      diagram.category ?? "",
      diagram.use,
      diagram.typeLabel,
    ];
    return haystack.some((value: string): boolean =>
      value.toLowerCase().includes(normalized),
    );
  });
}

/**
 * Group the given diagrams by source, keeping Mermaid categories in manifest
 * order. A source or category with no diagrams is omitted, so the same helper
 * serves the full library and a filtered result.
 */
export function groupDiagrams(
  diagrams: readonly DiagramEntry[],
): readonly SourceGroup[] {
  const mermaid: readonly DiagramEntry[] = diagrams.filter(
    (diagram: DiagramEntry): boolean => diagram.source === "mermaid",
  );
  const archify: readonly DiagramEntry[] = diagrams.filter(
    (diagram: DiagramEntry): boolean => diagram.source === "archify",
  );

  const groups: SourceGroup[] = [];

  if (mermaid.length > 0) {
    const categories: readonly CategoryGroup[] = MERMAID_CATEGORIES.map(
      (name: string): CategoryGroup => ({
        name,
        diagrams: mermaid.filter(
          (diagram: DiagramEntry): boolean => diagram.category === name,
        ),
      }),
    ).filter((category: CategoryGroup): boolean => category.diagrams.length > 0);

    groups.push({
      source: "mermaid",
      label: SOURCE_LABELS.mermaid,
      diagrams: mermaid,
      categories,
    });
  }

  if (archify.length > 0) {
    groups.push({
      source: "archify",
      label: SOURCE_LABELS.archify,
      diagrams: archify,
      categories: [],
    });
  }

  return groups;
}
