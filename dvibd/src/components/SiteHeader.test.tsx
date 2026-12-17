import type { JSX } from "@solidjs/web";
import type { RouteSectionProps } from "@solidjs/router";
import { createRouter, memoryHistory } from "@solidjs/router";
import { cleanup, fireEvent, render, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { env } from "virtual:solid-env/client";
import SiteHeader from "./SiteHeader";

function stubMatchMedia(): void {
  vi.stubGlobal("matchMedia", (query: string): MediaQueryList => {
    const list: MediaQueryList = {
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    };
    return list;
  });
}

function renderHeader(path: string): ReturnType<typeof render> {
  const Router = createRouter({
    routes: [
      {
        path: "/",
        component: (props: RouteSectionProps): JSX.Element => (
          <>
            <SiteHeader />
            {props.children}
          </>
        ),
        children: [
          { path: "/", component: (): JSX.Element => <p>Home content</p> },
          { path: "/about", component: (): JSX.Element => <p>About content</p> },
          { path: "/contact", component: (): JSX.Element => <p>Contact content</p> },
          { path: "/login", component: (): JSX.Element => <p>Login content</p> },
        ],
      },
    ],
    history: memoryHistory(path),
  });
  return render(() => <Router>{(props) => props.children}</Router>);
}

beforeEach(() => {
  stubMatchMedia();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.cookie = "dvibd-theme=;path=/;max-age=0";
  document.documentElement.removeAttribute("data-theme");
});

describe("SiteHeader", () => {
  test("renders the primary navigation with the product and page links in order", () => {
    const { getByRole } = renderHeader("/");
    const primaryNav: HTMLElement = getByRole("navigation", { name: "Primary" });

    const links: HTMLElement[] = within(primaryNav).getAllByRole("link");
    expect(links.map((link: HTMLElement): string => link.textContent ?? "")).toEqual(
      ["Products", "social", "message", "About", "Contact"],
    );
    expect(within(primaryNav).getByRole("link", { name: "Products" })).toHaveAttribute(
      "href",
      "/#products",
    );
    expect(within(primaryNav).getByRole("link", { name: "social" })).toHaveAttribute(
      "href",
      env.VITE_SOCIAL_URL,
    );
    expect(within(primaryNav).getByRole("link", { name: "message" })).toHaveAttribute(
      "href",
      env.VITE_MESSAGE_URL,
    );
    expect(within(primaryNav).getByRole("link", { name: "About" })).toHaveAttribute(
      "href",
      "/about",
    );
    expect(within(primaryNav).getByRole("link", { name: "Contact" })).toHaveAttribute(
      "href",
      "/contact",
    );
  });

  test("renders the brand and account entries", () => {
    const { getByRole } = renderHeader("/");
    const banner: HTMLElement = getByRole("banner");

    expect(within(banner).getByRole("link", { name: "dvibd home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(within(banner).getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(within(banner).getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/signup",
    );
  });

  test("marks the current page link with aria-current", () => {
    const { getByRole } = renderHeader("/about");
    const primaryNav: HTMLElement = getByRole("navigation", { name: "Primary" });

    expect(within(primaryNav).getByRole("link", { name: "About" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      within(primaryNav).getByRole("link", { name: "Contact" }),
    ).not.toHaveAttribute("aria-current");
  });

  test("the mobile menu button toggles the sheet from closed to open and back", () => {
    const { getByRole, queryByRole } = renderHeader("/");
    const menuButton: HTMLElement = getByRole("button", { name: "Open menu" });

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    const controls: string | null = menuButton.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls ?? "")).not.toBeNull();
    expect(queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();

    fireEvent.click(menuButton);
    flush();

    expect(getByRole("button", { name: "Close menu" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const mobileNav: HTMLElement = getByRole("navigation", { name: "Mobile" });
    expect(within(mobileNav).getAllByRole("link")).toHaveLength(5);
    expect(within(mobileNav).getByRole("link", { name: "About" })).toHaveAttribute(
      "href",
      "/about",
    );
    const sheet: HTMLElement | null = mobileNav.parentElement;
    if (sheet === null) {
      throw new Error("Expected the mobile menu sheet");
    }
    expect(within(sheet).getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(within(sheet).getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/signup",
    );

    fireEvent.click(getByRole("button", { name: "Close menu" }));
    flush();

    expect(getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
  });

  test("Escape closes the mobile menu and returns focus to the menu button", () => {
    const { getByRole, queryByRole } = renderHeader("/");
    const menuButton: HTMLElement = getByRole("button", { name: "Open menu" });

    fireEvent.click(menuButton);
    flush();
    expect(queryByRole("navigation", { name: "Mobile" })).toBeInTheDocument();

    fireEvent.keyDown(menuButton, { key: "Escape" });
    flush();

    expect(getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(document.activeElement).toBe(menuButton);
    expect(queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
  });

  test("choosing a link in the mobile menu closes it and navigates", async () => {
    const scrollTo = vi.fn<() => void>();
    vi.stubGlobal("scrollTo", scrollTo);
    const { getByRole, getByText } = renderHeader("/");
    const menuButton: HTMLElement = getByRole("button", { name: "Open menu" });

    fireEvent.click(menuButton);
    flush();
    const aboutLink: HTMLElement = within(
      getByRole("navigation", { name: "Mobile" }),
    ).getByRole("link", { name: "About" });

    fireEvent.click(aboutLink);
    flush();

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(getByText("About content")).toBeInTheDocument();
    // Let the router's post-navigation scroll settle while scrollTo is stubbed.
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
});
