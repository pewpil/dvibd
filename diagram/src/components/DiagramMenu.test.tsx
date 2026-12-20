import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { cleanup, fireEvent, render, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import DiagramMenu from "../routes/(gui)/index";

function renderMenu(): ReturnType<typeof render> {
  const result: ReturnType<typeof render> = render(() => <DiagramMenu />);
  flush();
  return result;
}

/** The mobile top-bar trigger is the only button that owns a dialog popup. */
function menuButton(): HTMLElement {
  const button: HTMLElement | null = document.querySelector<HTMLElement>(
    'button[aria-haspopup="dialog"]',
  );
  if (button === null) {
    throw new Error("Expected the menu button");
  }
  return button;
}

function openDrawer(): {
  dialog: HTMLElement;
  result: ReturnType<typeof render>;
} {
  const result: ReturnType<typeof render> = renderMenu();
  fireEvent.click(menuButton());
  flush();
  const dialog: HTMLElement | null = document.querySelector<HTMLElement>(
    '[role="dialog"]',
  );
  if (dialog === null) {
    throw new Error("Expected the open drawer");
  }
  return { dialog, result };
}

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("DiagramMenu route", () => {
  test("renders the desktop library, mobile bar, reader welcome, and closed drawer", () => {
    const { getByRole, queryByRole } = renderMenu();
    const library: HTMLElement = getByRole("complementary");

    expect(
      within(library).getByRole("button", { name: /Mermaid/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      within(library).getByRole("button", {
        name: /Architecture and delivery/,
      }),
    ).toHaveAttribute("aria-expanded", "true");

    expect(menuButton()).toHaveAccessibleName("Open menu");
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");

    const reader: HTMLElement = getByRole("main");
    expect(
      within(reader).getByRole("heading", {
        level: 1,
        name: "Nothing open yet.",
      }),
    ).toBeInTheDocument();
    expect(
      within(reader).getByText("Pick a diagram from the library to read it here."),
    ).toBeInTheDocument();

    expect(queryByRole("dialog")).toBeNull();
  });

  test("the menu button opens the drawer with the drawer defaults", () => {
    const { dialog } = openDrawer();

    expect(menuButton()).toHaveAccessibleName("Close menu");
    expect(menuButton()).toHaveAttribute("aria-expanded", "true");
    expect(
      within(dialog).getByRole("button", { name: /Routes and UI states/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      within(dialog).getByText(
        "Signed-out social Home and public Discover flow",
      ),
    ).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
  });

  test("Escape closes the drawer and returns focus to the menu button", () => {
    const { dialog, result } = openDrawer();

    fireEvent.keyDown(dialog, { key: "Escape" });
    flush();

    expect(menuButton()).toHaveAccessibleName("Open menu");
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(menuButton());
    expect(result.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  test("the drawer close control closes the drawer and returns focus to the menu button", () => {
    const { dialog, result } = openDrawer();

    fireEvent.click(within(dialog).getByRole("button", { name: "Close menu" }));
    flush();

    expect(menuButton()).toHaveAccessibleName("Open menu");
    expect(document.activeElement).toBe(menuButton());
    expect(result.queryByRole("dialog")).toBeNull();
  });

  test("a drawer row link closes the drawer and returns focus to the menu button", () => {
    const { dialog, result } = openDrawer();
    const link: HTMLElement = within(dialog).getByRole("link", {
      name: /Diagram app routes, reader, and surface states/,
    });
    link.addEventListener("click", (event: Event): void => event.preventDefault());

    fireEvent.click(link);
    flush();

    expect(menuButton()).toHaveAccessibleName("Open menu");
    expect(document.activeElement).toBe(menuButton());
    expect(result.queryByRole("dialog")).toBeNull();
  });

  test("opening the menu produces no reactive diagnostics", async () => {
    const { artifact } = await captureArtifact(
      (): void => {
        renderMenu();
        fireEvent.click(menuButton());
        flush();
      },
      { scenario: "menu-open", attribution: false },
    );

    expectNoDiagnostics(artifact);
  });
});
