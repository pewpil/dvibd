import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ThemeToggle from "./ThemeToggle";

const THEME_KEY: string = "diagram-theme";

function stubMatchMedia(matches: boolean): void {
  vi.stubGlobal("matchMedia", (query: string): MediaQueryList => {
    const list: MediaQueryList = {
      matches,
      media: query,
      onchange: null,
      addListener: (): void => {},
      removeListener: (): void => {},
      addEventListener: (): void => {},
      removeEventListener: (): void => {},
      dispatchEvent: (): boolean => false,
    };
    return list;
  });
}

function clearThemeState(): void {
  localStorage.clear();
  document.cookie = `${THEME_KEY}=;path=/;max-age=0`;
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.classList.remove("theme-fade");
}

beforeEach(() => {
  stubMatchMedia(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  clearThemeState();
});

describe("ThemeToggle", () => {
  test("applies the default light theme on mount without writing a choice", () => {
    render(() => <ThemeToggle />);
    flush();

    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.cookie).not.toContain(`${THEME_KEY}=`);
  });

  test("an explicit toggle writes the choice to storage and the cookie", () => {
    const { getByRole } = render(() => <ThemeToggle />);
    flush();

    fireEvent.click(getByRole("button", { name: "Switch to dark mode" }));
    flush();

    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(document.cookie).toContain(`${THEME_KEY}=dark`);
    const toggle: HTMLElement = getByRole("button", {
      name: "Switch to light mode",
    });
    expect(toggle).toHaveAttribute("title", "Switch to light mode");
  });

  test("toggling twice returns to light and persists the light choice", () => {
    const { getByRole } = render(() => <ThemeToggle />);
    flush();

    fireEvent.click(getByRole("button", { name: "Switch to dark mode" }));
    flush();
    fireEvent.click(getByRole("button", { name: "Switch to light mode" }));
    flush();

    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    expect(document.cookie).toContain(`${THEME_KEY}=light`);
    expect(
      getByRole("button", { name: "Switch to dark mode" }),
    ).toBeInTheDocument();
  });

  test("a toggled choice is restored after a remount", () => {
    const first = render(() => <ThemeToggle />);
    flush();
    fireEvent.click(first.getByRole("button", { name: "Switch to dark mode" }));
    flush();
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");

    first.unmount();
    document.documentElement.removeAttribute("data-theme");

    render(() => <ThemeToggle />);
    flush();

    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  });

  test("restores a stored dark preference on mount without rewriting it", async () => {
    localStorage.setItem(THEME_KEY, "dark");

    render(() => <ThemeToggle />);
    flush();

    await vi.waitFor(() =>
      expect(document.documentElement).toHaveAttribute("data-theme", "dark"),
    );
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(document.cookie).not.toContain(`${THEME_KEY}=`);
  });

  test("restores the cookie theme without persisting it as a choice", () => {
    document.cookie = `${THEME_KEY}=dark;path=/`;
    const cookieBefore: string = document.cookie;

    render(() => <ThemeToggle />);
    flush();

    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.cookie).toBe(cookieBefore);
  });

  test("follows the system dark preference without saving it as a choice", async () => {
    stubMatchMedia(true);

    render(() => <ThemeToggle />);
    flush();

    await vi.waitFor(() =>
      expect(document.documentElement).toHaveAttribute("data-theme", "dark"),
    );
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.cookie).not.toContain(`${THEME_KEY}=`);
  });

  test("keeps every toggle on the page in sync", () => {
    const { getAllByRole } = render(() => (
      <>
        <ThemeToggle />
        <ThemeToggle />
      </>
    ));
    flush();

    const toggles: HTMLElement[] = getAllByRole("button");
    expect(toggles).toHaveLength(2);
    expect(toggles[1]).toHaveAccessibleName("Switch to dark mode");

    fireEvent.click(toggles[0]);
    flush();

    expect(toggles[1]).toHaveAccessibleName("Switch to light mode");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
  });

  test("removes the crossfade class after the settle delay", () => {
    vi.useFakeTimers();
    const { getByRole } = render(() => <ThemeToggle />);
    flush();

    fireEvent.click(getByRole("button", { name: "Switch to dark mode" }));
    flush();
    expect(document.documentElement).toHaveClass("theme-fade");

    vi.advanceTimersByTime(450);
    expect(document.documentElement).not.toHaveClass("theme-fade");
  });
});
