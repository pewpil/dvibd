import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, fireEvent, render, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DIAGRAMS } from "../data/diagrams";
import MenuDrawer from "./MenuDrawer";

const DRAWER_CATEGORY_ROWS: readonly (readonly [string, string])[] = [
  ["Signed-out social Home and public Discover flow", "Flowchart"],
  ["Social route and surface states", "Flowchart"],
  ["Message route and surface states", "Flowchart"],
  ["dvibd marketing routes, shell, and form states", "Flowchart"],
  ["Diagram app routes, reader, and surface states", "Flowchart"],
];

function renderDrawer(
  open: boolean,
  onClose: () => void = (): void => {},
): ReturnType<typeof render> {
  const result: ReturnType<typeof render> = render(() => (
    <MenuDrawer open={open} onClose={onClose} diagrams={DIAGRAMS} />
  ));
  flush();
  return result;
}

function menuLayer(container: HTMLElement): HTMLElement {
  const layer: HTMLElement | null = container.firstElementChild as HTMLElement | null;
  if (layer === null) {
    throw new Error("Expected the menu layer");
  }
  return layer;
}

function scrimFor(dialog: HTMLElement): HTMLElement {
  const scrim: HTMLElement | null = dialog.previousElementSibling as HTMLElement | null;
  if (scrim === null) {
    throw new Error("Expected the drawer scrim");
  }
  return scrim;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.style.overflow = "";
});

describe("MenuDrawer when closed", () => {
  test("keeps the drawer content out of the accessibility tree", () => {
    const { container, queryByRole } = renderDrawer(false);
    const layer: HTMLElement = menuLayer(container);

    expect(layer).toHaveAttribute("aria-hidden", "true");
    expect(layer).toHaveAttribute("inert");
    expect(queryByRole("dialog")).toBeNull();
    expect(queryByRole("button", { name: "Close menu" })).toBeNull();
    expect(queryByRole("searchbox")).toBeNull();
  });
});

describe("MenuDrawer when open", () => {
  test("renders the library as a modal dialog with the drawer defaults", () => {
    const { getByRole } = renderDrawer(true);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });

    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(
      within(dialog).getByRole("button", { name: /Mermaid/ }),
    ).toHaveAttribute("aria-expanded", "true");
    const category: HTMLElement = within(dialog).getByRole("button", {
      name: /Routes and UI states/,
    });
    expect(category).toHaveAttribute("aria-expanded", "true");

    const regionId: string | null = category.getAttribute("aria-controls");
    if (regionId === null) {
      throw new Error("Expected the expanded category region");
    }
    const region: HTMLElement | null = document.getElementById(regionId);
    if (region === null) {
      throw new Error("Expected the expanded category region element");
    }
    expect(within(region).getAllByRole("listitem")).toHaveLength(5);
    for (const [title, typeLabel] of DRAWER_CATEGORY_ROWS) {
      const row: HTMLElement | null = within(region)
        .getByText(title)
        .closest("li");
      if (row === null) {
        throw new Error(`Expected a drawer row for ${title}`);
      }
      expect(row).toHaveTextContent(typeLabel);
    }

    for (const name of [
      "Architecture and delivery",
      "Data and database",
      "Auth, APIs, realtime, and storage",
    ]) {
      expect(
        within(dialog).getByRole("button", { name: new RegExp(name) }),
      ).toHaveAttribute("aria-expanded", "false");
    }
    expect(
      within(dialog).getByRole("button", { name: /Archify/ }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  test("omits the sidebar footer and theme toggle from the drawer", () => {
    const { getByRole, queryByText } = renderDrawer(true);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });

    expect(queryByText("Local sources")).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: /Switch to .* mode/ }),
    ).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Close menu" }),
    ).toBeInTheDocument();
  });

  test("renders the planned create control as disabled with its visible note", () => {
    const { getByRole } = renderDrawer(true);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });
    const create: HTMLElement = within(dialog).getByRole("button", {
      name: "New diagram",
    });

    expect(create).toBeDisabled();
    expect(create).toHaveAccessibleDescription("Diagram creation is planned.");
    const noteId: string | null = create.getAttribute("aria-describedby");
    expect(noteId).toBe("drawer-create-note");
    const note: HTMLElement | null = document.getElementById(noteId ?? "");
    expect(note).toHaveTextContent("Diagram creation is planned.");
  });

  test("focuses the first control when it opens", () => {
    const { getByRole } = renderDrawer(true);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });
    const close: HTMLElement = within(dialog).getByRole("button", {
      name: "Close menu",
    });

    expect(document.activeElement).toBe(close);
  });

  test("Escape closes the drawer and prevents the browser default", () => {
    const onClose = vi.fn<() => void>();
    const { getByRole } = renderDrawer(true, onClose);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });

    const notCanceled: boolean = fireEvent.keyDown(dialog, { key: "Escape" });

    expect(notCanceled).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("the close control asks the owner to close the drawer", () => {
    const onClose = vi.fn<() => void>();
    const { getByRole } = renderDrawer(true, onClose);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Close menu" }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("clicking the scrim asks the owner to close the drawer", () => {
    const onClose = vi.fn<() => void>();
    const { getByRole } = renderDrawer(true, onClose);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });

    fireEvent.click(scrimFor(dialog));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("traps Tab at the end of the drawer and wraps to the first control", () => {
    const { getByRole } = renderDrawer(true);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });
    const close: HTMLElement = within(dialog).getByRole("button", {
      name: "Close menu",
    });
    const last: HTMLElement = within(dialog).getByRole("button", {
      name: /Archify/,
    });

    last.focus();
    const notCanceled: boolean = fireEvent.keyDown(last, { key: "Tab" });

    expect(notCanceled).toBe(false);
    expect(document.activeElement).toBe(close);
  });

  test("traps Shift+Tab at the start of the drawer and wraps to the last control", () => {
    const { getByRole } = renderDrawer(true);
    const dialog: HTMLElement = getByRole("dialog", { name: "Library menu" });
    const close: HTMLElement = within(dialog).getByRole("button", {
      name: "Close menu",
    });
    const last: HTMLElement = within(dialog).getByRole("button", {
      name: /Archify/,
    });

    close.focus();
    const notCanceled: boolean = fireEvent.keyDown(close, {
      key: "Tab",
      shiftKey: true,
    });

    expect(notCanceled).toBe(false);
    expect(document.activeElement).toBe(last);
  });

  test("leaves Tab alone away from the drawer boundaries", () => {
    const { getByRole } = renderDrawer(true);
    const search: HTMLElement = getByRole("searchbox");

    search.focus();
    const notCanceled: boolean = fireEvent.keyDown(search, { key: "Tab" });

    expect(notCanceled).toBe(true);
    expect(document.activeElement).toBe(search);
  });

  test("locks body scroll while open and restores the previous value on unmount", () => {
    document.body.style.overflow = "scroll";

    const { unmount } = renderDrawer(true);
    expect(document.body.style.overflow).toBe("hidden");

    unmount();
    expect(document.body.style.overflow).toBe("scroll");
  });

  test("opening the drawer produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderDrawer(true);
      },
      { scenario: "drawer-open", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
