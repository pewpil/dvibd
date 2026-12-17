import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import MobileTopBar from "./MobileTopBar";

const CREATE_NOTE_ID: string = "create-planned-note-mobile";

function renderBar(
  menuOpen: boolean,
  onMenu: () => void = (): void => {},
  menuButtonRef?: (element: HTMLButtonElement) => void,
): ReturnType<typeof render> {
  const result: ReturnType<typeof render> = render(() => (
    <MobileTopBar
      menuOpen={menuOpen}
      onMenu={onMenu}
      menuButtonRef={menuButtonRef}
      createNoteId={CREATE_NOTE_ID}
    />
  ));
  flush();
  return result;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MobileTopBar", () => {
  test("renders the menu trigger as a collapsed dialog disclosure", () => {
    const { getByRole } = renderBar(false);
    const menu: HTMLElement = getByRole("button", { name: "Open menu" });

    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(menu).toHaveAttribute("aria-haspopup", "dialog");
  });

  test("reflects the open drawer in the menu trigger", () => {
    const { getByRole } = renderBar(true);
    const menu: HTMLElement = getByRole("button", { name: "Close menu" });

    expect(menu).toHaveAttribute("aria-expanded", "true");
  });

  test("the menu trigger reports its element and asks the owner to toggle", () => {
    const onMenu = vi.fn<() => void>();
    const onElement = vi.fn<(element: HTMLButtonElement) => void>();
    const { getByRole } = renderBar(false, onMenu, onElement);
    const menu: HTMLElement = getByRole("button", { name: "Open menu" });

    expect(onElement).toHaveBeenCalledWith(menu);

    fireEvent.click(menu);

    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  test("renders the brand lockup and the theme toggle", () => {
    const { getByText, getByRole } = renderBar(false);

    expect(getByText("diagram")).toBeInTheDocument();
    expect(getByRole("button", { name: /Switch to .* mode/ })).toBeInTheDocument();
  });

  test("renders the create icon as a disabled control described by a hidden note", () => {
    const { getByRole } = renderBar(false);
    const create: HTMLElement = getByRole("button", { name: "New diagram" });

    expect(create).toBeDisabled();
    expect(create).toHaveAccessibleDescription("Diagram creation is planned.");

    const describedBy: string | null = create.getAttribute("aria-describedby");
    expect(describedBy).toBe(CREATE_NOTE_ID);
    const note: HTMLElement | null = document.getElementById(CREATE_NOTE_ID);
    expect(note).not.toBeNull();
    expect(note).toHaveTextContent("Diagram creation is planned.");
  });

  test("clicking the disabled create icon does nothing", () => {
    const { getByRole } = renderBar(false);
    const create: HTMLElement = getByRole("button", { name: "New diagram" });
    const locationBefore: string = window.location.href;

    fireEvent.click(create);
    flush();

    expect(window.location.href).toBe(locationBefore);
    expect(document.activeElement).not.toBe(create);
  });
});
