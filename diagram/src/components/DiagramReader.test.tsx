import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, fireEvent, render, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DiagramSourceView } from "../server/diagramSource";
import { layoutArchitecture } from "../lib/architecture/layout";
import { parseMermaidArchitecture } from "../lib/architecture/parse-mermaid";
import { layoutFlowchart } from "../lib/flowchart/layout";
import { DEFAULT_FLOW_METRICS } from "../lib/flowchart/metrics";
import { parseMermaidFlowchart } from "../lib/flowchart/parse-mermaid";
import type { FlowLayout } from "../lib/flowchart/types";
import {
  architectureSelectionBox,
  flowSelectionBox,
} from "../lib/navigation/boxes";
import { centeredScroll } from "../lib/navigation/center";
import type { GraphBox } from "../lib/navigation/types";
import { route } from "../routes/(gui)/d/[slug]";
import DiagramReader from "./DiagramReader";

const mocks = vi.hoisted(() => ({
  getDiagramSource: vi.fn(),
  revalidate: vi.fn(),
  navigate: vi.fn(),
  unreadableSlugs: [] as string[],
}));

vi.mock("../server/diagramSource", () => ({
  getDiagramSource: Object.assign(mocks.getDiagramSource, {
    keyFor: (slug: string): string => `diagramSource:${slug}`,
  }),
}));

/*
 * Every catalog type has a renderer, so the Unsupported surface can only be
 * reached by simulating a future type. The override defaults to the real
 * predicate; a test pushes a slug to make that entry unreadable.
 */
vi.mock("../data/diagrams", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../data/diagrams")>();
  return {
    ...actual,
    isReadableEntry: (
      diagram: Parameters<typeof actual.isReadableEntry>[0],
    ): boolean =>
      mocks.unreadableSlugs.includes(diagram.slug)
        ? false
        : actual.isReadableEntry(diagram),
  };
});

vi.mock("@solidjs/router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@solidjs/router")>();
  return {
    ...actual,
    useNavigate: () => mocks.navigate,
    revalidate: (key?: string): void => mocks.revalidate(key),
  };
});

const SLUG: string = "verification-workflow";

const CATALOG_TITLE: string = "Per-app verification workflow";

const VALID_SOURCE: string = "flowchart TB\n  A[Start] --> B[Done]\n";

const ARCH_SLUG: string = "system-topology";

const ARCH_TITLE: string =
  "System topology for dvibd, social, message, and diagram";

const ARCH_SOURCE: string = [
  "architecture-beta",
  "  group dev(server)[Development]",
  "  group prod(cloud)[Production]",
  "  service web(internet)[Web app] in dev",
  "  service api(server)[API] in dev",
  "  service db(database)[Database] in prod",
  "  junction hub in dev",
  "  web:R -- L:api",
  "  api:B --> T:db",
  "  web:B <-- R:hub",
].join("\n");

const SEQ_SLUG: string = "request-lifecycle";

const SEQ_TITLE: string =
  "Production Netlify and local Vite request lifecycle";

const SEQ_SOURCE: string = [
  "sequenceDiagram",
  "  autonumber",
  "  actor Browser",
  "  participant Server as Vite dev server<br/>ports 3000, 3002, 3003, 3005",
  "  participant DB as PostgreSQL",
  "  Browser->>Server: GET /",
  "  Server->>DB: query",
  "  DB-->>Server: rows",
  "  Server-->>Browser: 200 OK",
  "  Note over Browser,DB: One request",
  "  alt cache hit",
  "    Server-->>Browser: cached",
  "  else cache miss",
  "    Server->>DB: query again",
  "  end",
  "  rect rgb(244, 247, 255)",
  "    Browser->>Server: next",
  "  end",
].join("\n");

const STATE_SLUG: string = "message-realtime-sse";

const STATE_TITLE: string = "Message conversation SSE stream lifecycle";

const STATE_SOURCE: string = [
  "stateDiagram-v2",
  "  [*] --> Idle",
  '  state "Waiting for the next event" as Idle',
  "  Idle --> Busy: event arrives",
  "  Busy --> Idle: poll reschedule",
  "  Busy --> Busy: retry",
  "  state c <<choice>>",
  "  Busy --> c",
  "  c --> Idle: recover",
  "  note right of Busy",
  "    Stream stays open",
  "  end note",
  "  Busy --> [*]",
].join("\n");

const ER_SLUG: string = "shared-data-model";

const ER_TITLE: string = "Shared 23-model Prisma data model";

const ER_SOURCE: string = [
  "erDiagram",
  "  User {",
  '    String id PK "cuid"',
  "    String email UK",
  "  }",
  "  Post {",
  "    String id PK",
  "    String authorId FK",
  "  }",
  '  User ||--o{ Post : "Post.authorId"',
].join("\n");

function queueSource(view: DiagramSourceView): void {
  mocks.getDiagramSource.mockResolvedValueOnce(view);
}

function renderReader(slug: string): ReturnType<typeof render> {
  const result: ReturnType<typeof render> = render(() => (
    <DiagramReader slug={slug} />
  ));
  flush();
  return result;
}

function renderedReader(): ReturnType<typeof render> {
  queueSource({ status: "ok", slug: SLUG, source: VALID_SOURCE });
  return renderReader(SLUG);
}

function renderedArchitectureReader(
  source: string = ARCH_SOURCE,
): ReturnType<typeof render> {
  queueSource({ status: "ok", slug: ARCH_SLUG, source });
  return renderReader(ARCH_SLUG);
}

function renderedSequenceReader(
  source: string = SEQ_SOURCE,
): ReturnType<typeof render> {
  queueSource({ status: "ok", slug: SEQ_SLUG, source });
  return renderReader(SEQ_SLUG);
}

function renderedStateReader(
  source: string = STATE_SOURCE,
): ReturnType<typeof render> {
  queueSource({ status: "ok", slug: STATE_SLUG, source });
  return renderReader(STATE_SLUG);
}

function renderedErReader(
  source: string = ER_SOURCE,
): ReturnType<typeof render> {
  queueSource({ status: "ok", slug: ER_SLUG, source });
  return renderReader(ER_SLUG);
}

function zoomStatus(result: ReturnType<typeof render>): string {
  return result.getByRole("status").textContent ?? "";
}

beforeEach(() => {
  mocks.getDiagramSource.mockReset();
  mocks.revalidate.mockReset();
  mocks.navigate.mockReset();
  mocks.unreadableSlugs.length = 0;
});

afterEach(() => {
  cleanup();
  document.title = "";
});

describe("DiagramReader default view", () => {
  test("renders a flowchart with the catalog title, type chip, and source path", async () => {
    queueSource({ status: "ok", slug: SLUG, source: VALID_SOURCE });
    const result: ReturnType<typeof render> = renderReader(SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: CATALOG_TITLE }),
      ).toBeInTheDocument(),
    );

    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      CATALOG_TITLE,
    );
    expect(result.getByText("Flowchart")).toBeInTheDocument();
    expect(
      result.getByText(`docs/diagrams/mermaid/src/${SLUG}.mmd`),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("prefers the frontmatter title over the catalog title", async () => {
    queueSource({
      status: "ok",
      slug: SLUG,
      source: "---\ntitle: Source title\n---\nflowchart TB\n  A --> B\n",
    });
    const result: ReturnType<typeof render> = renderReader(SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: "Source title" }),
      ).toBeInTheDocument(),
    );
    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Source title",
    );
  });

  test("shows the loading state while the source query is pending", () => {
    mocks.getDiagramSource.mockReturnValueOnce(
      new Promise<DiagramSourceView>(() => {}),
    );
    const result: ReturnType<typeof render> = renderReader(SLUG);

    expect(result.getByText("Loading diagram.")).toBeInTheDocument();
    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      CATALOG_TITLE,
    );
    expect(result.queryByRole("img")).toBeNull();
  });
});

describe("DiagramReader error and unavailable states", () => {
  test("shows the render error state for unparseable Mermaid and retries", async () => {
    queueSource({ status: "ok", slug: SLUG, source: "not a flowchart" });
    const result: ReturnType<typeof render> = renderReader(SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not render this diagram" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "The diagram source could not be parsed. Check the Mermaid syntax and try again.",
      ),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();

    fireEvent.click(result.getByRole("button", { name: "Try again" }));

    expect(mocks.revalidate).toHaveBeenCalledWith(`diagramSource:${SLUG}`);
  });

  test("shows the read error state for an unreadable source and retries", async () => {
    queueSource({ status: "unreadable", slug: SLUG, reason: "io" });
    const result: ReturnType<typeof render> = renderReader(SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not read this diagram" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "The diagram source file could not be read. Try again, or open another diagram.",
      ),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeDisabled();

    fireEvent.click(result.getByRole("button", { name: "Try again" }));

    expect(mocks.revalidate).toHaveBeenCalledWith(`diagramSource:${SLUG}`);
  });

  test("maps an invalid source path or encoding to the read error state", async () => {
    queueSource({ status: "invalid", slug: SLUG, reason: "encoding" });
    const result: ReturnType<typeof render> = renderReader(SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not read this diagram" }),
      ).toBeInTheDocument(),
    );
  });

  test("shows the source unavailable state with a way back to the library", async () => {
    queueSource({ status: "missing", slug: SLUG, reason: "source" });
    const result: ReturnType<typeof render> = renderReader(SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Source unavailable" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "This diagram is listed in the catalog but its source file is missing.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(result.getByRole("button", { name: "Back to library" }));

    expect(mocks.navigate).toHaveBeenCalledWith("/");
  });

  test("keeps the unsupported type state for a future Mermaid type", () => {
    // Every catalog type is readable now; simulate a future type without a
    // renderer by overriding readability for the ER entry.
    mocks.unreadableSlugs.push(ER_SLUG);
    const result: ReturnType<typeof render> = renderReader(ER_SLUG);

    expect(
      result.getByRole("heading", {
        name: "This diagram type is not supported yet",
      }),
    ).toBeInTheDocument();
    expect(
      result.getByText(
        "The reader cannot draw this diagram type yet. Open the gallery to read its Mermaid source.",
      ),
    ).toBeInTheDocument();
    expect(result.getByText("ER diagram")).toBeInTheDocument();
    expect(
      result.getByText(`docs/diagrams/mermaid/src/${ER_SLUG}.mmd`),
    ).toBeInTheDocument();
    expect(result.getByRole("button", { name: "Show source" })).toBeDisabled();
    expect(mocks.getDiagramSource).not.toHaveBeenCalled();
  });

  test("shows the not found state for an unknown slug with a way back", () => {
    const result: ReturnType<typeof render> = renderReader("not-in-catalog");
    const heading: HTMLElement = result.getByRole("heading", {
      name: "Diagram not found",
    });

    expect(heading).toBeInTheDocument();
    expect(
      result.getByText("No diagram with that address exists in the library."),
    ).toBeInTheDocument();
    expect(result.queryByRole("button", { name: "Show source" })).toBeNull();
    expect(mocks.getDiagramSource).not.toHaveBeenCalled();

    // The panel is announced politely: it is inside the aria-live slot.
    const liveRegion: HTMLElement | null = heading.closest(
      '[aria-live="polite"]',
    );
    expect(liveRegion).not.toBeNull();
    expect(liveRegion).toHaveAttribute("aria-live", "polite");
    expect(liveRegion).toContainElement(
      result.getByRole("button", { name: "Back to library" }),
    );

    fireEvent.click(result.getByRole("button", { name: "Back to library" }));

    expect(mocks.navigate).toHaveBeenCalledWith("/");
  });
});

describe("DiagramReader architecture view", () => {
  test("renders the architecture view with the catalog title, Architecture chip, source path, and controls", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader();

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: ARCH_TITLE })).toBeInTheDocument(),
    );

    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      ARCH_TITLE,
    );
    expect(result.getByText("Architecture")).toBeInTheDocument();
    expect(
      result.getByText(`docs/diagrams/mermaid/src/${ARCH_SLUG}.mmd`),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(
      result.getByRole("toolbar", { name: "Canvas controls" }),
    ).toBeInTheDocument();
    expect(
      result.getByLabelText(`Architecture diagram canvas for ${ARCH_TITLE}`),
    ).toBeInTheDocument();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("prefers the architecture frontmatter title", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader(
      "---\ntitle: Architecture source title\n---\narchitecture-beta\n  service a(server)[A]\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: "Architecture source title" }),
      ).toBeInTheDocument(),
    );
    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Architecture source title",
    );
  });

  test("renders a warning-only architecture source instead of the error state", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader(
      "architecture-beta\n  service a(widget)[A]\n",
    );

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: ARCH_TITLE })).toBeInTheDocument(),
    );
    expect(
      result.queryByRole("heading", { name: "Could not render this diagram" }),
    ).toBeNull();
  });

  test("shows the generalized render error for unparseable architecture source and retries", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader(
      "this is not mermaid",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not render this diagram" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "The diagram source could not be parsed. Check the Mermaid syntax and try again.",
      ),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();

    fireEvent.click(result.getByRole("button", { name: "Try again" }));

    expect(mocks.revalidate).toHaveBeenCalledWith(`diagramSource:${ARCH_SLUG}`);
  });

  test("shows the designed empty state when an architecture document has nothing to draw", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader(
      "architecture-beta\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Nothing to draw" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "This architecture diagram has no groups or services yet.",
      ),
    ).toBeInTheDocument();
    expect(result.queryByRole("toolbar")).toBeNull();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(result.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  test("opens the architecture source view and hides the canvas", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader();

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: ARCH_TITLE })).toBeInTheDocument(),
    );
    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();

    expect(result.getByRole("region", { name: "Source" })).toBeInTheDocument();
    expect(result.getByText(`${ARCH_SLUG}.mmd`)).toBeInTheDocument();
    const code: HTMLElement = result.getByLabelText(
      `Mermaid source for ${ARCH_TITLE}`,
    );
    expect(code.textContent).toBe(ARCH_SOURCE);
    expect(result.queryByRole("img")).toBeNull();
    expect(result.queryByRole("toolbar")).toBeNull();
  });

  test("shows the source unavailable state for a missing architecture source", async () => {
    queueSource({ status: "missing", slug: ARCH_SLUG, reason: "source" });
    const result: ReturnType<typeof render> = renderReader(ARCH_SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Source unavailable" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeDisabled();
  });

  test("shows the read error state for an unreadable architecture source", async () => {
    queueSource({ status: "unreadable", slug: ARCH_SLUG, reason: "io" });
    const result: ReturnType<typeof render> = renderReader(ARCH_SLUG);

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not read this diagram" }),
      ).toBeInTheDocument(),
    );
  });
});

describe("DiagramReader sequence view", () => {
  test("renders the sequence view with the catalog title, Sequence chip, source path, and controls", async () => {
    const result: ReturnType<typeof render> = renderedSequenceReader();

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: SEQ_TITLE })).toBeInTheDocument(),
    );

    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      SEQ_TITLE,
    );
    expect(result.getByText("Sequence")).toBeInTheDocument();
    expect(
      result.getByText(`docs/diagrams/mermaid/src/${SEQ_SLUG}.mmd`),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(
      result.getByRole("toolbar", { name: "Canvas controls" }),
    ).toBeInTheDocument();
    expect(
      result.getByLabelText(`Sequence diagram canvas for ${SEQ_TITLE}`),
    ).toBeInTheDocument();
    expect(zoomStatus(result)).toBe("100%");

    const toolbar: HTMLElement = result.getByRole("toolbar", {
      name: "Canvas controls",
    });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom in" }));
    flush();
    expect(zoomStatus(result)).toBe("125%");
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom out" }));
    flush();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("prefers the sequence frontmatter title", async () => {
    const result: ReturnType<typeof render> = renderedSequenceReader(
      "---\ntitle: Sequence source title\n---\nsequenceDiagram\n  A->>B: hi\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: "Sequence source title" }),
      ).toBeInTheDocument(),
    );
    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Sequence source title",
    );
  });

  test("renders a warning-only sequence source instead of the error state", async () => {
    const result: ReturnType<typeof render> = renderedSequenceReader(
      "sequenceDiagram\n  A-xB: cross",
    );

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: SEQ_TITLE })).toBeInTheDocument(),
    );
    expect(
      result.queryByRole("heading", { name: "Could not render this diagram" }),
    ).toBeNull();
  });

  test("shows the generalized render error for unparseable sequence source and retries", async () => {
    const result: ReturnType<typeof render> = renderedSequenceReader(
      "this is not mermaid",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not render this diagram" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "The diagram source could not be parsed. Check the Mermaid syntax and try again.",
      ),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();

    fireEvent.click(result.getByRole("button", { name: "Try again" }));

    expect(mocks.revalidate).toHaveBeenCalledWith(`diagramSource:${SEQ_SLUG}`);
  });

  test("opens the sequence source view and hides the canvas", async () => {
    const result: ReturnType<typeof render> = renderedSequenceReader();

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: SEQ_TITLE })).toBeInTheDocument(),
    );
    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();

    expect(result.getByRole("region", { name: "Source" })).toBeInTheDocument();
    expect(result.getByText(`${SEQ_SLUG}.mmd`)).toBeInTheDocument();
    const code: HTMLElement = result.getByLabelText(
      `Mermaid source for ${SEQ_TITLE}`,
    );
    expect(code.textContent).toBe(SEQ_SOURCE);
    expect(result.queryByRole("img")).toBeNull();
    expect(result.queryByRole("toolbar")).toBeNull();
  });

  test("renders a valid empty sequence on its minimum canvas", async () => {
    const result: ReturnType<typeof render> = renderedSequenceReader(
      "sequenceDiagram\n",
    );

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: SEQ_TITLE })).toBeInTheDocument(),
    );
    // No Empty copy is designed for an empty sequence, so it keeps the canvas.
    expect(
      result.queryByRole("heading", { name: "Nothing to draw" }),
    ).toBeNull();
    expect(
      result.getByRole("toolbar", { name: "Canvas controls" }),
    ).toBeInTheDocument();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(
      result.getByLabelText(`Sequence diagram canvas for ${SEQ_TITLE}`),
    ).toBeInTheDocument();
  });

  test("rendering the sequence view produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedSequenceReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: SEQ_TITLE }),
          ).toBeInTheDocument(),
        );
        fireEvent.click(result.getByRole("button", { name: "Show source" }));
        flush();
      },
      { scenario: "reader-sequence", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});

describe("DiagramReader state view", () => {
  test("renders the state view with the catalog title, State chip, source path, and controls", async () => {
    const result: ReturnType<typeof render> = renderedStateReader();

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: STATE_TITLE }),
      ).toBeInTheDocument(),
    );

    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      STATE_TITLE,
    );
    expect(result.getByText("State")).toBeInTheDocument();
    expect(
      result.getByText(`docs/diagrams/mermaid/src/${STATE_SLUG}.mmd`),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(
      result.getByRole("toolbar", { name: "Canvas controls" }),
    ).toBeInTheDocument();
    expect(
      result.getByLabelText(`State diagram canvas for ${STATE_TITLE}`),
    ).toBeInTheDocument();
    expect(zoomStatus(result)).toBe("100%");

    const toolbar: HTMLElement = result.getByRole("toolbar", {
      name: "Canvas controls",
    });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom in" }));
    flush();
    expect(zoomStatus(result)).toBe("125%");
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom out" }));
    flush();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("prefers the state frontmatter title", async () => {
    const result: ReturnType<typeof render> = renderedStateReader(
      "---\ntitle: State source title\n---\nstateDiagram-v2\n  A --> B\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: "State source title" }),
      ).toBeInTheDocument(),
    );
    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      "State source title",
    );
  });

  test("renders a warning-only state source instead of the error state", async () => {
    const result: ReturnType<typeof render> = renderedStateReader(
      "stateDiagram-v2\n  state Box {\n    direction TB\n    A --> B\n  }\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: STATE_TITLE }),
      ).toBeInTheDocument(),
    );
    expect(
      result.queryByRole("heading", { name: "Could not render this diagram" }),
    ).toBeNull();
  });

  test("shows the generalized render error for unparseable state source and retries", async () => {
    const result: ReturnType<typeof render> = renderedStateReader(
      "this is not mermaid",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not render this diagram" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "The diagram source could not be parsed. Check the Mermaid syntax and try again.",
      ),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();

    fireEvent.click(result.getByRole("button", { name: "Try again" }));

    expect(mocks.revalidate).toHaveBeenCalledWith(`diagramSource:${STATE_SLUG}`);
  });

  test("opens the state source view and hides the canvas", async () => {
    const result: ReturnType<typeof render> = renderedStateReader();

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: STATE_TITLE }),
      ).toBeInTheDocument(),
    );
    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();

    expect(result.getByRole("region", { name: "Source" })).toBeInTheDocument();
    expect(result.getByText(`${STATE_SLUG}.mmd`)).toBeInTheDocument();
    const code: HTMLElement = result.getByLabelText(
      `Mermaid source for ${STATE_TITLE}`,
    );
    expect(code.textContent).toBe(STATE_SOURCE);
    expect(result.queryByRole("img")).toBeNull();
    expect(result.queryByRole("toolbar")).toBeNull();
  });

  test("renders a valid empty state on its minimum canvas", async () => {
    const result: ReturnType<typeof render> = renderedStateReader(
      "stateDiagram-v2\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: STATE_TITLE }),
      ).toBeInTheDocument(),
    );
    // No Empty copy is designed for an empty state document, so it keeps the
    // canvas at the layout's minimum size.
    expect(
      result.queryByRole("heading", { name: "Nothing to draw" }),
    ).toBeNull();
    expect(
      result.getByRole("toolbar", { name: "Canvas controls" }),
    ).toBeInTheDocument();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(
      result.getByLabelText(`State diagram canvas for ${STATE_TITLE}`),
    ).toBeInTheDocument();
  });

  test("rendering the state view produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedStateReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: STATE_TITLE }),
          ).toBeInTheDocument(),
        );
        fireEvent.click(result.getByRole("button", { name: "Show source" }));
        flush();
      },
      { scenario: "reader-state", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});

describe("DiagramReader ER view", () => {
  test("renders the ER view with the catalog title, ER diagram chip, source path, and controls", async () => {
    const result: ReturnType<typeof render> = renderedErReader();

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: ER_TITLE })).toBeInTheDocument(),
    );

    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      ER_TITLE,
    );
    expect(result.getByText("ER diagram")).toBeInTheDocument();
    expect(
      result.getByText(`docs/diagrams/mermaid/src/${ER_SLUG}.mmd`),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(
      within(result.getByRole("banner")).getByRole("button", {
        name: "Fit diagram",
      }),
    ).toBeEnabled();
    expect(
      result.getByRole("toolbar", { name: "Canvas controls" }),
    ).toBeInTheDocument();
    expect(
      result.getByLabelText(`ER diagram canvas for ${ER_TITLE}`),
    ).toBeInTheDocument();
    expect(zoomStatus(result)).toBe("100%");

    const toolbar: HTMLElement = result.getByRole("toolbar", {
      name: "Canvas controls",
    });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom in" }));
    flush();
    expect(zoomStatus(result)).toBe("125%");
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom out" }));
    flush();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("prefers the ER frontmatter title", async () => {
    const result: ReturnType<typeof render> = renderedErReader(
      "---\ntitle: ER source title\n---\nerDiagram\n  User {\n    String id PK\n  }\n",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: "ER source title" }),
      ).toBeInTheDocument(),
    );
    expect(result.getByRole("heading", { level: 1 })).toHaveTextContent(
      "ER source title",
    );
  });

  test("shows the generalized render error for unparseable ER source and retries", async () => {
    const result: ReturnType<typeof render> = renderedErReader(
      "this is not mermaid",
    );

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "Could not render this diagram" }),
      ).toBeInTheDocument(),
    );
    expect(
      result.getByText(
        "The diagram source could not be parsed. Check the Mermaid syntax and try again.",
      ),
    ).toBeInTheDocument();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();

    fireEvent.click(result.getByRole("button", { name: "Try again" }));

    expect(mocks.revalidate).toHaveBeenCalledWith(`diagramSource:${ER_SLUG}`);
  });

  test("shows the designed empty state when an ER document has no entities", async () => {
    const result: ReturnType<typeof render> = renderedErReader("erDiagram\n");

    await vi.waitFor(() =>
      expect(
        result.getByRole("heading", { name: "No entities yet" }),
      ).toBeInTheDocument(),
    );
    const emptyPanel: HTMLElement | null = result.container.querySelector(
      '[data-tone="empty"]',
    );
    if (emptyPanel === null) {
      throw new Error("Expected the ER empty state panel");
    }
    expect(
      within(emptyPanel).getByText(
        "Entity blocks in this ER diagram will show up here.",
      ),
    ).toBeInTheDocument();
    expect(result.queryByRole("toolbar")).toBeNull();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toBeEnabled();
    expect(result.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  test("opens the ER source view and hides the canvas", async () => {
    const result: ReturnType<typeof render> = renderedErReader();

    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: ER_TITLE })).toBeInTheDocument(),
    );
    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();

    expect(result.getByRole("region", { name: "Source" })).toBeInTheDocument();
    expect(result.getByText(`${ER_SLUG}.mmd`)).toBeInTheDocument();
    const code: HTMLElement = result.getByLabelText(
      `Mermaid source for ${ER_TITLE}`,
    );
    expect(code.textContent).toBe(ER_SOURCE);
    expect(result.queryByRole("img")).toBeNull();
    expect(result.queryByRole("toolbar")).toBeNull();
  });

  test("rendering the ER view produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedErReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: ER_TITLE }),
          ).toBeInTheDocument(),
        );
        fireEvent.click(result.getByRole("button", { name: "Show source" }));
        flush();
      },
      { scenario: "reader-er", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});

describe("DiagramReader source view", () => {
  test("opens the source view and moves focus to the code region", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const toggle: HTMLElement = result.getByRole("button", {
      name: "Show source",
    });

    fireEvent.click(toggle);
    flush();

    expect(toggle).toHaveAccessibleName("Hide source");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const region: HTMLElement = result.getByRole("region", { name: "Source" });
    expect(
      within(region).getByText(`${SLUG}.mmd`),
    ).toBeInTheDocument();
    const code: HTMLElement = within(region).getByLabelText(
      `Mermaid source for ${CATALOG_TITLE}`,
    );
    expect(code.textContent).toBe(VALID_SOURCE);
    expect(document.activeElement).toBe(code);
    expect(result.queryByRole("toolbar")).toBeNull();
    expect(
      result.getByRole("button", { name: "Fit diagram" }),
    ).toBeDisabled();
  });

  test("Escape closes the source view and returns focus to the header toggle", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const toggle: HTMLElement = result.getByRole("button", {
      name: "Show source",
    });
    fireEvent.click(toggle);
    flush();
    const code: HTMLElement = result.getByLabelText(
      `Mermaid source for ${CATALOG_TITLE}`,
    );

    const notCanceled: boolean = fireEvent.keyDown(code, { key: "Escape" });
    flush();

    expect(notCanceled).toBe(false);
    expect(toggle).toHaveAccessibleName("Show source");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(toggle);
    expect(result.getByRole("toolbar")).toBeInTheDocument();
  });

  test("the in-panel Hide source action closes the source view", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();

    const region: HTMLElement = result.getByRole("region", { name: "Source" });
    fireEvent.click(within(region).getByRole("button", { name: "Hide source" }));
    flush();

    expect(result.queryByRole("region", { name: "Source" })).toBeNull();
    expect(
      result.getByRole("button", { name: "Show source" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  test("renders the source as text, not markup", async () => {
    const markupSource: string =
      "flowchart TB\n  A[<img src=x onerror=alert(1)>] --> B\n";
    queueSource({ status: "ok", slug: SLUG, source: markupSource });
    const result: ReturnType<typeof render> = renderReader(SLUG);
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );

    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();

    const code: HTMLElement = result.getByLabelText(
      `Mermaid source for ${CATALOG_TITLE}`,
    );
    expect(code.textContent).toBe(markupSource);
    expect(result.container.querySelector("img")).toBeNull();
  });

  test("points the source toggle at the rendered source region", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const toggle: HTMLElement = result.getByRole("button", {
      name: "Show source",
    });
    fireEvent.click(toggle);
    flush();

    const region: HTMLElement = result.getByRole("region", { name: "Source" });
    const controls: string | null = toggle.getAttribute("aria-controls");
    expect(controls).toBe(region.id);
    expect(document.getElementById(controls ?? "")).toBe(region);
  });
});

describe("DiagramReader zoom and pan", () => {
  test("zooms in and out in 25% steps and clamps at the bounds", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const toolbar: HTMLElement = result.getByRole("toolbar", {
      name: "Canvas controls",
    });

    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom in" }));
    flush();
    expect(zoomStatus(result)).toBe("125%");

    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom out" }));
    flush();
    expect(zoomStatus(result)).toBe("100%");

    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom out" }));
    flush();
    fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom out" }));
    flush();
    expect(zoomStatus(result)).toBe("50%");
    expect(
      within(toolbar).getByRole("button", { name: "Zoom out" }),
    ).toBeDisabled();

    for (let step: number = 0; step < 6; step += 1) {
      fireEvent.click(within(toolbar).getByRole("button", { name: "Zoom in" }));
      flush();
    }
    expect(zoomStatus(result)).toBe("200%");
    expect(
      within(toolbar).getByRole("button", { name: "Zoom in" }),
    ).toBeDisabled();
  });

  test("fits the diagram to the viewport and returns to 100% when it fits", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const image: SVGSVGElement = result.getByRole("img", {
      name: CATALOG_TITLE,
    }) as unknown as SVGSVGElement;
    const contentWidth: number = Number(image.getAttribute("width"));
    const contentHeight: number = Number(image.getAttribute("height"));
    const viewport: HTMLElement = result.getByLabelText(
      `Flowchart canvas for ${CATALOG_TITLE}`,
    );
    const fit: HTMLElement = result.getAllByRole("button", {
      name: "Fit diagram",
    })[0];

    stubViewportSize(viewport, contentWidth * 0.75, contentHeight * 0.75);
    fireEvent.click(fit);
    flush();
    expect(zoomStatus(result)).toBe("75%");

    fireEvent.keyDown(viewport, { key: "+" });
    flush();
    expect(zoomStatus(result)).toBe("100%");
    expect(fireEvent.keyDown(viewport, { key: "F" })).toBe(false);
    flush();
    expect(zoomStatus(result)).toBe("75%");

    stubViewportSize(viewport, contentWidth * 2, contentHeight * 2);
    fireEvent.click(fit);
    flush();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("supports keyboard zoom and reset on the canvas", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = result.getByLabelText(
      `Flowchart canvas for ${CATALOG_TITLE}`,
    );

    expect(fireEvent.keyDown(viewport, { key: "+" })).toBe(false);
    flush();
    expect(zoomStatus(result)).toBe("125%");

    fireEvent.keyDown(viewport, { key: "-" });
    flush();
    expect(zoomStatus(result)).toBe("100%");

    fireEvent.keyDown(viewport, { key: "+" });
    flush();
    fireEvent.keyDown(viewport, { key: "0" });
    flush();
    expect(zoomStatus(result)).toBe("100%");
  });

  test("pans the canvas with the arrow keys", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = result.getByLabelText(
      `Flowchart canvas for ${CATALOG_TITLE}`,
    );
    const before: number = viewport.scrollLeft;

    expect(fireEvent.keyDown(viewport, { key: "ArrowRight" })).toBe(false);

    expect(viewport.scrollLeft).toBe(before + 32);
  });

  test("zooms with Ctrl+wheel and ignores a plain wheel", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = result.getByLabelText(
      `Flowchart canvas for ${CATALOG_TITLE}`,
    );

    fireEvent.wheel(viewport, { deltaY: 100 });
    flush();
    expect(zoomStatus(result)).toBe("100%");

    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true });
    flush();
    expect(zoomStatus(result)).toBe("125%");
  });

  test("pans the canvas by dragging", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = result.getByLabelText(
      `Flowchart canvas for ${CATALOG_TITLE}`,
    );
    Object.defineProperty(viewport, "setPointerCapture", {
      configurable: true,
      value: vi.fn(),
    });
    const before: number = viewport.scrollLeft;

    fireEvent.pointerDown(viewport, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(viewport, { pointerId: 1, clientX: 60, clientY: 80 });

    expect(viewport.scrollLeft).toBe(before + 40);
  });
});

describe("DiagramReader navigation panel", () => {
  function asideOf(result: ReturnType<typeof render>): HTMLElement {
    return result.getByRole("complementary", { name: "Navigation" });
  }

  function viewportOf(
    result: ReturnType<typeof render>,
    canvasLabel: string = `Flowchart canvas for ${CATALOG_TITLE}`,
  ): HTMLElement {
    const viewport: HTMLElement = result.getByLabelText(canvasLabel);
    Object.defineProperty(viewport, "setPointerCapture", {
      configurable: true,
      value: vi.fn(),
    });
    return viewport;
  }

  function clickOn(
    result: ReturnType<typeof render>,
    target: Element,
    options: { dx?: number; dy?: number; canvasLabel?: string } = {},
  ): void {
    const viewport: HTMLElement = viewportOf(result, options.canvasLabel);
    const startX: number = 100;
    const startY: number = 100;
    fireEvent.pointerDown(target, {
      pointerId: 1,
      clientX: startX,
      clientY: startY,
    });
    if (options.dx !== undefined || options.dy !== undefined) {
      fireEvent.pointerMove(viewport, {
        pointerId: 1,
        clientX: startX + (options.dx ?? 0),
        clientY: startY + (options.dy ?? 0),
      });
    }
    fireEvent.pointerUp(target, {
      pointerId: 1,
      clientX: startX + (options.dx ?? 0),
      clientY: startY + (options.dy ?? 0),
    });
    flush();
  }

  test("renders the Navigation panel for flowchart, state, ER, and architecture readers", async () => {
    const flow: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(flow.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    expect(asideOf(flow)).toBeInTheDocument();
    expect(
      within(asideOf(flow)).getByText(
        "Select a node or edge to preview it here.",
      ),
    ).toBeInTheDocument();
    cleanup();

    const state: ReturnType<typeof render> = renderedStateReader();
    await vi.waitFor(() =>
      expect(state.getByRole("img", { name: STATE_TITLE })).toBeInTheDocument(),
    );
    expect(
      within(asideOf(state)).getByText(
        "Select a state or transition to preview it here.",
      ),
    ).toBeInTheDocument();
    cleanup();

    const er: ReturnType<typeof render> = renderedErReader();
    await vi.waitFor(() =>
      expect(er.getByRole("img", { name: ER_TITLE })).toBeInTheDocument(),
    );
    expect(
      within(asideOf(er)).getByText(
        "Select a table or relationship to preview it here.",
      ),
    ).toBeInTheDocument();
    cleanup();

    const architecture: ReturnType<typeof render> = renderedArchitectureReader();
    await vi.waitFor(() =>
      expect(
        architecture.getByRole("img", { name: ARCH_TITLE }),
      ).toBeInTheDocument(),
    );
    expect(
      within(asideOf(architecture)).getByText(
        "Select a service or connection to preview it here.",
      ),
    ).toBeInTheDocument();
  });

  test("has no Navigation panel or toggle for the sequence reader", async () => {
    const sequence: ReturnType<typeof render> = renderedSequenceReader();
    await vi.waitFor(() =>
      expect(
        sequence.getByRole("img", { name: SEQ_TITLE }),
      ).toBeInTheDocument(),
    );
    expect(
      sequence.queryByRole("button", { name: /navigation/i }),
    ).toBeNull();
    expect(
      sequence.queryByRole("complementary", { name: "Navigation" }),
    ).toBeNull();
  });

  test("clicking a node selects it without scrolling the canvas", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = viewportOf(result);
    const before: number = viewport.scrollLeft;
    const node: Element = result.container.querySelector(
      '[data-node-id="A"]',
    ) as Element;

    clickOn(result, node);

    expect(node.getAttribute("data-selected")).toBe("true");
    expect(
      within(asideOf(result)).getByRole("button", { name: /^Outgoing, Done/ }),
    ).toBeInTheDocument();
    expect(viewport.scrollLeft).toBe(before);
  });

  test("clicking an edge selects it and shows the edge preview", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const edge: Element = result.container.querySelector(
      "[data-edge-id]",
    ) as Element;

    clickOn(result, edge);

    expect(edge.getAttribute("data-selected")).toBe("true");
    expect(within(asideOf(result)).getByText("Endpoints")).toBeInTheDocument();
    expect(
      within(asideOf(result)).getByRole("button", { name: "From Start" }),
    ).toBeInTheDocument();
  });

  test("selects architecture services, junctions, and connections and re-roots from a row", async () => {
    const result: ReturnType<typeof render> = renderedArchitectureReader();
    await vi.waitFor(() =>
      expect(
        result.getByRole("img", { name: ARCH_TITLE }),
      ).toBeInTheDocument(),
    );
    const canvasLabel: string = `Architecture diagram canvas for ${ARCH_TITLE}`;
    const viewport: HTMLElement = viewportOf(result, canvasLabel);
    stubViewport(viewport, 300, 200, 2000, 1000);

    const service: Element = result.container.querySelector(
      '[data-node-id="web"]',
    ) as Element;
    clickOn(result, service, { canvasLabel });
    expect(service.getAttribute("data-selected")).toBe("true");
    expect(
      within(asideOf(result)).getAllByText("Service").length,
    ).toBeGreaterThan(0);

    const junction: Element = result.container.querySelector(
      '[data-node-id="hub"]',
    ) as Element;
    clickOn(result, junction, { canvasLabel });
    expect(junction.getAttribute("data-selected")).toBe("true");
    expect(
      within(asideOf(result)).getAllByText("Junction").length,
    ).toBeGreaterThan(0);

    const edge: Element = result.container.querySelector(
      "svg [data-edge-id]",
    ) as Element;
    clickOn(result, edge, { canvasLabel });
    expect(edge.getAttribute("data-selected")).toBe("true");
    expect(within(asideOf(result)).getByText("Endpoints")).toBeInTheDocument();

    clickOn(result, service, { canvasLabel });
    fireEvent.click(
      within(asideOf(result)).getByRole("button", {
        name: /^Outgoing, API/,
      }),
    );
    flush();

    expect(
      result.container
        .querySelector('[data-node-id="api"]')
        ?.getAttribute("data-selected"),
    ).toBe("true");
    expect(document.activeElement).toBe(
      within(asideOf(result)).getByRole("heading", { name: "Navigation" }),
    );

    const parsed = parseMermaidArchitecture(ARCH_SOURCE);
    if (parsed.document === null) {
      throw new Error("Expected a parsed architecture diagram");
    }
    const layout = layoutArchitecture(parsed.document);
    const box = architectureSelectionBox(layout, { kind: "node", id: "api" });
    if (box === null) {
      throw new Error("Expected a box for the API service");
    }
    const expected = centeredScroll(box, 1, viewport);
    expect(viewport.scrollLeft).toBeCloseTo(expected.left, 6);
    expect(viewport.scrollTop).toBeCloseTo(expected.top, 6);
  });

  test("clicking a connection row re-roots the selection and centres it", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = viewportOf(result);
    stubViewport(viewport, 300, 200, 2000, 1000);

    clickOn(
      result,
      result.container.querySelector('[data-node-id="A"]') as Element,
    );
    fireEvent.click(
      within(asideOf(result)).getByRole("button", {
        name: /^Outgoing, Done/,
      }),
    );
    flush();

    const parsed = parseMermaidFlowchart(VALID_SOURCE);
    if (parsed.document === null) {
      throw new Error("Expected a parsed flowchart");
    }
    const layout: FlowLayout = layoutFlowchart(
      parsed.document,
      DEFAULT_FLOW_METRICS,
    );
    const box: GraphBox | null = flowSelectionBox(layout, {
      kind: "node",
      id: "B",
    });
    if (box === null) {
      throw new Error("Expected a box for node B");
    }
    const expected = centeredScroll(box, 1, viewport);
    expect(viewport.scrollLeft).toBeCloseTo(expected.left, 6);
    expect(viewport.scrollTop).toBeCloseTo(expected.top, 6);
    expect(
      result.container
        .querySelector('[data-node-id="B"]')
        ?.getAttribute("data-selected"),
    ).toBe("true");
  });

  test("clicking the background clears the selection", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    clickOn(
      result,
      result.container.querySelector('[data-node-id="A"]') as Element,
    );
    expect(
      within(asideOf(result)).getByText("Preview"),
    ).toBeInTheDocument();

    clickOn(result, viewportOf(result));

    expect(
      within(asideOf(result)).getByText(
        "Select a node or edge to preview it here.",
      ),
    ).toBeInTheDocument();
    expect(within(asideOf(result)).queryByText("Preview")).toBeNull();
  });

  test("a drag beyond slop does not select", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    clickOn(
      result,
      result.container.querySelector('[data-node-id="A"]') as Element,
      { dx: 30 },
    );
    expect(
      within(asideOf(result)).queryByText("Preview"),
    ).toBeNull();
  });

  test("a multi-pointer gesture does not select", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = viewportOf(result);
    const node: Element = result.container.querySelector(
      '[data-node-id="A"]',
    ) as Element;
    fireEvent.pointerDown(node, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(viewport, { pointerId: 2, clientX: 140, clientY: 100 });
    fireEvent.pointerMove(viewport, { pointerId: 2, clientX: 180, clientY: 100 });
    fireEvent.pointerUp(viewport, { pointerId: 2, clientX: 180, clientY: 100 });
    fireEvent.pointerUp(node, { pointerId: 1, clientX: 100, clientY: 100 });
    flush();
    expect(
      within(asideOf(result)).queryByText("Preview"),
    ).toBeNull();
  });

  test("pointer cancel does not select", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const viewport: HTMLElement = viewportOf(result);
    const node: Element = result.container.querySelector(
      '[data-node-id="A"]',
    ) as Element;
    fireEvent.pointerDown(node, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerCancel(viewport, { pointerId: 1 });
    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 100, clientY: 100 });
    flush();
    expect(
      within(asideOf(result)).queryByText("Preview"),
    ).toBeNull();
  });

  test("Escape on the canvas clears the selection", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    clickOn(
      result,
      result.container.querySelector('[data-node-id="A"]') as Element,
    );
    fireEvent.keyDown(viewportOf(result), { key: "Escape" });
    flush();
    expect(
      within(asideOf(result)).queryByText("Preview"),
    ).toBeNull();
  });

  test("the source view hides the panel and keeps the selection", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    clickOn(
      result,
      result.container.querySelector('[data-node-id="A"]') as Element,
    );

    fireEvent.click(result.getByRole("button", { name: "Show source" }));
    flush();
    expect(
      result.queryByRole("complementary", { name: "Navigation" }),
    ).toBeNull();
    expect(
      result.queryByRole("button", { name: /navigation/i }),
    ).toBeNull();

    fireEvent.click(result.getAllByRole("button", { name: "Hide source" })[0]);
    flush();
    expect(
      within(asideOf(result)).getByRole("button", { name: /^Outgoing, Done/ }),
    ).toBeInTheDocument();
  });

  test("the header toggle opens a trapped drawer and Escape returns focus", async () => {
    const result: ReturnType<typeof render> = renderedReader();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    const toggle: HTMLElement = result.getByRole("button", {
      name: "Show navigation",
    });
    fireEvent.click(toggle);
    flush();

    expect(toggle).toHaveAccessibleName("Hide navigation");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const dialog: HTMLElement = result.getByRole("dialog", {
      name: "Navigation",
    });
    const close: HTMLElement = within(dialog).getByRole("button", {
      name: "Close navigation",
    });
    expect(document.activeElement).toBe(close);
    expect(document.body.style.overflow).toBe("hidden");

    const focusable: readonly HTMLElement[] = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    );
    expect(focusable.length).toBeGreaterThan(1);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    const last: HTMLElement = document.activeElement as HTMLElement;
    expect(last).not.toBe(close);
    expect(dialog.contains(last)).toBe(true);
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(close, { key: "Escape" });
    flush();
    expect(result.queryByRole("dialog", { name: "Navigation" })).toBeNull();
    expect(toggle).toHaveAccessibleName("Show navigation");
    expect(document.activeElement).toBe(toggle);
    expect(document.body.style.overflow).toBe("");
  });

  test("a new slug resets the selection", async () => {
    const [slug, setSlug] = createSignal<string>(SLUG);
    queueSource({ status: "ok", slug: SLUG, source: VALID_SOURCE });
    queueSource({ status: "ok", slug: STATE_SLUG, source: STATE_SOURCE });
    const result: ReturnType<typeof render> = render(() => (
      <DiagramReader slug={slug()} />
    ));
    flush();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: CATALOG_TITLE })).toBeInTheDocument(),
    );
    clickOn(
      result,
      result.container.querySelector('[data-node-id="A"]') as Element,
    );
    expect(
      within(asideOf(result)).getByText("Preview"),
    ).toBeInTheDocument();

    setSlug(STATE_SLUG);
    flush();
    await vi.waitFor(() =>
      expect(result.getByRole("img", { name: STATE_TITLE })).toBeInTheDocument(),
    );
    expect(
      within(asideOf(result)).getByText(
        "Select a state or transition to preview it here.",
      ),
    ).toBeInTheDocument();
    expect(within(asideOf(result)).queryByText("Preview")).toBeNull();
  });

  test("selecting from the panel produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: CATALOG_TITLE }),
          ).toBeInTheDocument(),
        );
        clickOn(
          result,
          result.container.querySelector('[data-node-id="A"]') as Element,
        );
        fireEvent.click(
          within(asideOf(result)).getByRole("button", {
            name: /^Outgoing, Done/,
          }),
        );
        flush();
      },
      { scenario: "reader-navigation", attribution: false },
    );
    expectNoDiagnostics(artifact);
  });
});

describe("DiagramReader reactivity", () => {
  test("opening the source view produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: CATALOG_TITLE }),
          ).toBeInTheDocument(),
        );
        fireEvent.click(result.getByRole("button", { name: "Show source" }));
        flush();
      },
      { scenario: "reader-source", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });

  test("rendering the architecture view produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedArchitectureReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: ARCH_TITLE }),
          ).toBeInTheDocument(),
        );
        fireEvent.click(result.getByRole("button", { name: "Show source" }));
        flush();
      },
      { scenario: "reader-architecture", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });

  test("zooming the canvas produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      async (): Promise<void> => {
        const result: ReturnType<typeof render> = renderedReader();
        await vi.waitFor(() =>
          expect(
            result.getByRole("img", { name: CATALOG_TITLE }),
          ).toBeInTheDocument(),
        );
        const toolbar: HTMLElement = result.getByRole("toolbar", {
          name: "Canvas controls",
        });
        fireEvent.click(
          within(toolbar).getByRole("button", { name: "Zoom in" }),
        );
        flush();
      },
      { scenario: "reader-zoom", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});

describe("DiagramReader route", () => {
  test("preloads an unknown slug as a client no-op", () => {
    const preload = route.preload;
    expect(preload).toBeTypeOf("function");
    if (preload === undefined) {
      throw new Error("Expected the reader preload");
    }

    const argsFor = (
      slug: string,
    ): Parameters<NonNullable<typeof route.preload>>[0] => ({
      params: { slug },
      location: {
        pathname: `/d/${slug}`,
        search: "",
        hash: "",
        query: {},
        state: null,
        key: "test",
      },
      intent: "navigate",
    });

    // httpStatus(404) only writes a server response status; the client call is
    // a no-op, so jsdom can only observe that both branches return undefined.
    expect(preload(argsFor(SLUG))).toBeUndefined();
    expect(preload(argsFor("not-in-catalog"))).toBeUndefined();
  });
});

function stubViewportSize(
  element: HTMLElement,
  width: number,
  height: number,
): void {
  Object.defineProperty(element, "clientWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    value: height,
  });
}

function stubViewport(
  element: HTMLElement,
  width: number,
  height: number,
  scrollWidth: number,
  scrollHeight: number,
): void {
  stubViewportSize(element, width, height);
  Object.defineProperty(element, "scrollWidth", {
    configurable: true,
    value: scrollWidth,
  });
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    value: scrollHeight,
  });
}
