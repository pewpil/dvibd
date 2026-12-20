import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, fireEvent, render, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DIAGRAMS, type DiagramEntry } from "../data/diagrams";
import LibraryPanel, {
  type LibraryDisclosureDefaults,
} from "./LibraryPanel";

const SIDEBAR_DEFAULTS: LibraryDisclosureDefaults = {
  source: "mermaid",
  category: "Architecture and delivery",
};

const FIRST_CATEGORY_ROWS: readonly (readonly [string, string])[] = [
  ["System topology for dvibd, social, message, and diagram", "Architecture"],
  ["Production Netlify and local Vite request lifecycle", "Sequence"],
  ["Per-app build and Netlify deployment pipeline", "Flowchart"],
  ["Local development services and setup", "Flowchart"],
  ["Per-app verification workflow", "Flowchart"],
];

interface RenderSidebarOptions {
  readonly selectedSlug?: string;
  readonly onDiagramNavigate?: () => void;
}

function renderSidebar(
  diagrams: readonly DiagramEntry[] = DIAGRAMS,
  options: RenderSidebarOptions = {},
): ReturnType<typeof render> {
  const result: ReturnType<typeof render> = render(() => (
    <LibraryPanel
      variant="sidebar"
      idPrefix="sidebar"
      diagrams={diagrams}
      defaults={SIDEBAR_DEFAULTS}
      selectedSlug={options.selectedSlug}
      onDiagramNavigate={options.onDiagramNavigate}
    />
  ));
  flush();
  return result;
}

function typeQuery(input: HTMLElement, value: string): void {
  fireEvent.input(input, { target: { value } });
  flush();
}

function elementById(id: string | null): HTMLElement {
  if (id === null) {
    throw new Error("Expected an element id");
  }
  const element: HTMLElement | null = document.getElementById(id);
  if (element === null) {
    throw new Error(`Expected an element with id ${id}`);
  }
  return element;
}

function controlledRegion(header: HTMLElement): HTMLElement {
  return elementById(header.getAttribute("aria-controls"));
}

function rowFor(region: HTMLElement, title: string): HTMLElement {
  const row: HTMLElement | null = within(region).getByText(title).closest("li");
  if (row === null) {
    throw new Error(`Expected a list row for ${title}`);
  }
  return row;
}

function expectRows(
  region: HTMLElement,
  rows: readonly (readonly [string, string])[],
): void {
  expect(within(region).getAllByRole("listitem")).toHaveLength(rows.length);
  for (const [title, typeLabel] of rows) {
    expect(rowFor(region, title)).toHaveTextContent(typeLabel);
  }
}

afterEach(() => {
  cleanup();
});

describe("LibraryPanel default menu", () => {
  test("shows the total count and the single Mermaid source heading", () => {
    const { getByText, getByRole } = renderSidebar();

    expect(getByText("18 diagrams")).toBeInTheDocument();

    const mermaid: HTMLElement = getByRole("button", { name: /Mermaid/ });
    expect(mermaid).toHaveTextContent("18");
    expect(mermaid).toHaveAttribute("aria-expanded", "true");

    // One source only: the Mermaid heading is the library's only source group.
    const nav: HTMLElement = getByRole("navigation", { name: "Diagram library" });
    expect(nav.children).toHaveLength(1);
  });

  test("expands Architecture and delivery with its five designed rows", () => {
    const { getByRole } = renderSidebar();

    const category: HTMLElement = getByRole("button", {
      name: /Architecture and delivery/,
    });
    expect(category).toHaveAttribute("aria-expanded", "true");

    expectRows(controlledRegion(category), FIRST_CATEGORY_ROWS);
  });

  test("keeps the other Mermaid categories collapsed", () => {
    const { getByRole } = renderSidebar();

    for (const name of [
      "Data and database",
      "Auth, APIs, realtime, and storage",
      "Routes and UI states",
    ]) {
      const category: HTMLElement = getByRole("button", {
        name: new RegExp(name),
      });
      expect(category).toHaveAttribute("aria-expanded", "false");
      expect(category).not.toHaveAttribute("aria-controls");
    }

    expect(
      document.getElementById("sidebar-category-data-and-database"),
    ).toBeNull();
  });

  test("renders every Mermaid category header with its manifest count", () => {
    const { getByRole } = renderSidebar();

    const expected: readonly (readonly [string, string])[] = [
      ["Architecture and delivery", "5"],
      ["Data and database", "2"],
      ["Auth, APIs, realtime, and storage", "6"],
      ["Routes and UI states", "5"],
    ];
    for (const [name, count] of expected) {
      expect(getByRole("button", { name: new RegExp(name) })).toHaveTextContent(
        count,
      );
    }
  });

  test("links readable rows to the reader route", () => {
    const { getByRole } = renderSidebar();
    const region: HTMLElement = controlledRegion(
      getByRole("button", { name: /Architecture and delivery/ }),
    );

    expect(
      within(region).getByRole("link", {
        name: /System topology for dvibd, social, message, and diagram/,
      }),
    ).toHaveAttribute("href", "/d/system-topology");
    // The architecture entry, three flowcharts, and the sequence entry are all
    // readable now; only unreadable types stay inert.
    expect(within(region).getAllByRole("link")).toHaveLength(
      FIRST_CATEGORY_ROWS.length,
    );
    const sequenceRow: HTMLElement = rowFor(
      region,
      "Production Netlify and local Vite request lifecycle",
    );
    expect(within(sequenceRow).getByRole("link")).toHaveAttribute(
      "href",
      "/d/request-lifecycle",
    );
  });

  test("links every sequence and state row and keeps the ER row inert", () => {
    const { getByRole } = renderSidebar();

    const expand = (category: string): HTMLElement => {
      const header: HTMLElement = getByRole("button", {
        name: new RegExp(category),
      });
      if (header.getAttribute("aria-expanded") !== "true") {
        fireEvent.click(header);
        flush();
      }
      return controlledRegion(header);
    };

    for (const type of ["sequenceDiagram", "stateDiagram-v2"] as const) {
      const entries: readonly DiagramEntry[] = DIAGRAMS.filter(
        (diagram: DiagramEntry): boolean => diagram.type === type,
      );
      expect(entries.length).toBeGreaterThan(0);
      const categories: readonly string[] = Array.from(
        new Set<string>(
          entries.map((diagram: DiagramEntry): string => diagram.category ?? ""),
        ),
      );
      for (const category of categories) {
        const region: HTMLElement = expand(category);
        for (const diagram of entries.filter(
          (candidate: DiagramEntry): boolean =>
            candidate.category === category,
        )) {
          expect(
            within(rowFor(region, diagram.title)).getByRole("link"),
          ).toHaveAttribute("href", `/d/${diagram.slug}`);
        }
      }
    }

    const stateRegion: HTMLElement = expand(
      "Auth, APIs, realtime, and storage",
    );
    expect(
      within(
        rowFor(stateRegion, "Message conversation SSE stream lifecycle"),
      ).getByRole("link"),
    ).toHaveAttribute("href", "/d/message-realtime-sse");

    // ER is the only catalog type without a renderer: its row stays inert.
    const erRegion: HTMLElement = expand("Data and database");
    const erRow: HTMLElement = rowFor(
      erRegion,
      "Shared 23-model Prisma data model",
    );
    expect(within(erRow).queryByRole("link")).toBeNull();
    expect(within(erRow).queryByRole("button")).toBeNull();
  });

  test("keeps an unreadable Mermaid row inert", () => {
    const { getByRole } = renderSidebar();
    fireEvent.click(getByRole("button", { name: /Data and database/ }));
    flush();
    const region: HTMLElement = controlledRegion(
      getByRole("button", { name: /Data and database/ }),
    );

    const erRow: HTMLElement = rowFor(region, "Shared 23-model Prisma data model");
    expect(within(erRow).queryByRole("link")).toBeNull();
    expect(within(erRow).queryByRole("button")).toBeNull();
    expect(
      within(region).getByRole("link", {
        name: /Database development and migration workflow/,
      }),
    ).toHaveAttribute("href", "/d/database-migration-workflow");
  });

  test("marks the selected diagram row with aria-current", () => {
    const { getByRole } = renderSidebar(DIAGRAMS, {
      selectedSlug: "system-topology",
    });
    const region: HTMLElement = controlledRegion(
      getByRole("button", { name: /Architecture and delivery/ }),
    );

    expect(
      within(region).getByRole("link", { name: /System topology/ }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(region).getByRole("link", { name: /Per-app verification workflow/ }),
    ).not.toHaveAttribute("aria-current");
  });

  test("opens the selected diagram's source and category on first render", () => {
    const { getByRole } = renderSidebar(DIAGRAMS, {
      selectedSlug: "database-migration-workflow",
    });

    expect(getByRole("button", { name: /Mermaid/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const data: HTMLElement = getByRole("button", {
      name: /Data and database/,
    });
    expect(data).toHaveAttribute("aria-expanded", "true");
    expect(
      getByRole("button", { name: /Architecture and delivery/ }),
    ).toHaveAttribute("aria-expanded", "false");

    const link: HTMLElement = within(controlledRegion(data)).getByRole("link", {
      name: /Database development and migration workflow/,
    });
    expect(link).toHaveAttribute("href", "/d/database-migration-workflow");
    expect(link).toHaveAttribute("aria-current", "page");
  });

  test("keeps the designed Architecture default when no diagram is selected", () => {
    const { getByRole } = renderSidebar();

    expect(
      getByRole("button", { name: /Architecture and delivery/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      getByRole("button", { name: /Data and database/ }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  test("calls onDiagramNavigate after a linked row activates", () => {
    const onNavigate = vi.fn<() => void>();
    const { getByRole } = renderSidebar(DIAGRAMS, {
      onDiagramNavigate: onNavigate,
    });
    const region: HTMLElement = controlledRegion(
      getByRole("button", { name: /Architecture and delivery/ }),
    );
    const link: HTMLElement = within(region).getByRole("link", {
      name: /System topology/,
    });
    link.addEventListener("click", (event: Event): void => event.preventDefault());

    fireEvent.click(link);

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  test("renders the source footer with the Mermaid version and local sources", () => {
    const { getByText } = renderSidebar();

    expect(getByText("Mermaid 12.4.1")).toBeInTheDocument();
    expect(getByText("Local sources")).toBeInTheDocument();
  });

  test("labels rows with the readable type for their manifest type", () => {
    const { getByRole } = renderSidebar();

    const dataCategory: HTMLElement = getByRole("button", {
      name: /Data and database/,
    });
    fireEvent.click(dataCategory);
    flush();
    const region: HTMLElement = controlledRegion(dataCategory);

    expect(
      rowFor(region, "Shared 23-model Prisma data model"),
    ).toHaveTextContent("ER diagram");
    expect(
      rowFor(region, "Database development and migration workflow"),
    ).toHaveTextContent("Flowchart");
  });
});

describe("LibraryPanel planned create controls", () => {
  test("renders a native disabled create button described by its visible note", () => {
    const { getByRole } = renderSidebar();
    const button: HTMLElement = getByRole("button", { name: "New diagram" });

    expect(button).toBeDisabled();
    expect(button).not.toHaveAttribute("href");
    expect(button).toHaveAccessibleDescription("Diagram creation is planned.");

    const note: HTMLElement = elementById(button.getAttribute("aria-describedby"));
    expect(note).toHaveTextContent("Diagram creation is planned.");
  });

  test("clicking the disabled create button does nothing", () => {
    const { getByRole } = renderSidebar();
    const button: HTMLElement = getByRole("button", { name: "New diagram" });
    const locationBefore: string = window.location.href;

    fireEvent.click(button);
    flush();

    expect(window.location.href).toBe(locationBefore);
    expect(document.activeElement).not.toBe(button);
    expect(button).toBeDisabled();
  });
});

describe("LibraryPanel search", () => {
  test("renders a controlled search field with an accessible name and placeholder", () => {
    const { getByRole } = renderSidebar();
    const input: HTMLElement = getByRole("searchbox", {
      name: "Search diagrams",
    });

    expect(input).toHaveAttribute("type", "search");
    expect(input).toHaveAttribute("placeholder", "Search diagrams");
    expect(input).toHaveValue("");
  });

  test("filters the library to matching diagrams and auto-expands matching groups", () => {
    const { getByRole, getByText } = renderSidebar();
    const input: HTMLElement = getByRole("searchbox", {
      name: "Search diagrams",
    });

    typeQuery(input, "social");

    const mermaid: HTMLElement = getByRole("button", { name: /Mermaid/ });
    expect(mermaid).toHaveAttribute("aria-expanded", "true");
    expect(mermaid).toHaveTextContent("4");
    expect(
      getByRole("button", { name: /Architecture and delivery/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      getByText("System topology for dvibd, social, message, and diagram"),
    ).toBeInTheDocument();
    // The total count is the catalog size, not the filtered size.
    expect(getByText("18 diagrams")).toBeInTheDocument();
  });

  test("shows the no-matches state with the trimmed query and a clear action", () => {
    const { getByRole, queryByRole, getByText } = renderSidebar();
    const input: HTMLElement = getByRole("searchbox", {
      name: "Search diagrams",
    });

    typeQuery(input, "graphql");

    expect(
      getByRole("heading", { name: "No results found" }),
    ).toBeInTheDocument();
    expect(getByText('No diagram matches "graphql".')).toBeInTheDocument();
    expect(getByRole("button", { name: "Clear search" })).toBeInTheDocument();
    expect(
      queryByRole("navigation", { name: "Diagram library" }),
    ).toBeNull();
    expect(queryByRole("button", { name: /Mermaid/ })).toBeNull();
  });

  test("clearing the search resets the query and the default list and refocuses the field", () => {
    const { getByRole } = renderSidebar();
    const input: HTMLElement = getByRole("searchbox", {
      name: "Search diagrams",
    });
    typeQuery(input, "graphql");

    fireEvent.click(getByRole("button", { name: "Clear search" }));
    flush();

    expect(input).toHaveValue("");
    expect(
      getByRole("navigation", { name: "Diagram library" }),
    ).toBeInTheDocument();
    expect(
      getByRole("button", { name: /Architecture and delivery/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(input);
  });
});

describe("LibraryPanel disclosures", () => {
  test("toggling the Mermaid source heading collapses and restores its categories", () => {
    const { getByRole, queryByRole } = renderSidebar();
    const mermaid: HTMLElement = getByRole("button", { name: /Mermaid/ });

    fireEvent.click(mermaid);
    flush();

    expect(mermaid).toHaveAttribute("aria-expanded", "false");
    expect(mermaid).not.toHaveAttribute("aria-controls");
    expect(
      queryByRole("button", { name: /Architecture and delivery/ }),
    ).toBeNull();

    fireEvent.click(mermaid);
    flush();

    expect(mermaid).toHaveAttribute("aria-expanded", "true");
    expect(
      getByRole("button", { name: /Architecture and delivery/ }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  test("expanding another Mermaid category collapses the open one", () => {
    const { getByRole } = renderSidebar();
    const architecture: HTMLElement = getByRole("button", {
      name: /Architecture and delivery/,
    });
    const data: HTMLElement = getByRole("button", { name: /Data and database/ });

    fireEvent.click(data);
    flush();

    expect(data).toHaveAttribute("aria-expanded", "true");
    expect(architecture).toHaveAttribute("aria-expanded", "false");
    expect(
      document.getElementById("sidebar-category-architecture-and-delivery"),
    ).toBeNull();
    expectRows(controlledRegion(data), [
      ["Shared 23-model Prisma data model", "ER diagram"],
      ["Database development and migration workflow", "Flowchart"],
    ]);
  });
});

describe("LibraryPanel empty catalog", () => {
  test("renders the empty state with a zero count and no clear action", () => {
    const { getByRole, queryByRole, getByText } = renderSidebar([]);

    expect(getByText("0 diagrams")).toBeInTheDocument();
    expect(getByRole("heading", { name: "No diagrams yet" })).toBeInTheDocument();
    expect(
      getByText("Diagram sources from docs/diagrams will show up here."),
    ).toBeInTheDocument();
    expect(queryByRole("button", { name: "Clear search" })).toBeNull();
    expect(
      queryByRole("navigation", { name: "Diagram library" }),
    ).toBeNull();
    expect(queryByRole("button", { name: /Mermaid/ })).toBeNull();
    expect(getByText("Local sources")).toBeInTheDocument();
  });
});

describe("LibraryPanel reactivity", () => {
  test("renders and filters without reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        const { getByRole } = renderSidebar();
        fireEvent.input(
          getByRole("searchbox", { name: "Search diagrams" }),
          { target: { value: "social" } },
        );
        flush();
      },
      { scenario: "library-search", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
