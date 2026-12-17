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

function setScrollY(offset: number): void {
  vi.stubGlobal("scrollY", offset);
}

function scrollWindowTo(offset: number): void {
  setScrollY(offset);
  fireEvent.scroll(window);
  flush();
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

function renderHeaderAt(offset: number): ReturnType<typeof render> {
  setScrollY(offset);
  const result: ReturnType<typeof render> = renderHeader("/");
  flush();
  return result;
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

    const focusSpy = vi.spyOn(menuButton, "focus");
    fireEvent.keyDown(menuButton, { key: "Escape" });
    flush();

    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(document.activeElement).toBe(menuButton);
    expect(queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
  });

  test("Escape while scrolled closes the menu, focuses without scrolling, and restores the narrow pill", () => {
    const { getByRole, queryByRole } = renderHeaderAt(0);
    const header: HTMLElement = getByRole("banner");
    scrollWindowTo(25);
    expect(header).toHaveAttribute("data-narrow", "true");

    fireEvent.click(getByRole("button", { name: "Open menu" }));
    flush();
    expect(header).not.toHaveAttribute("data-narrow");

    const aboutLink: HTMLElement = within(
      getByRole("navigation", { name: "Mobile" }),
    ).getByRole("link", { name: "About" });
    aboutLink.focus();
    expect(document.activeElement).toBe(aboutLink);

    const menuButton: HTMLElement = getByRole("button", { name: "Close menu" });
    const focusSpy = vi.spyOn(menuButton, "focus");
    fireEvent.keyDown(aboutLink, { key: "Escape" });
    flush();

    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(menuButton);
    expect(getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
    expect(window.scrollY).toBe(25);
    expect(header).toHaveAttribute("data-narrow", "true");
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

describe("SiteHeader narrow pill", () => {
  test("renders at rest width at the top of the page", () => {
    const { getByRole } = renderHeaderAt(0);

    expect(getByRole("banner")).not.toHaveAttribute("data-narrow");
  });

  test("mounts narrow when the page is already scrolled past 24px", () => {
    const { getByRole } = renderHeaderAt(25);

    expect(getByRole("banner")).toHaveAttribute("data-narrow", "true");
  });

  test("enters the narrow state after scrolling past 24px from rest", () => {
    const { getByRole } = renderHeaderAt(0);
    const header: HTMLElement = getByRole("banner");
    expect(header).not.toHaveAttribute("data-narrow");

    scrollWindowTo(25);

    expect(header).toHaveAttribute("data-narrow", "true");
  });

  test("stays at rest at exactly 24px when starting from rest", () => {
    const { getByRole } = renderHeaderAt(0);
    const header: HTMLElement = getByRole("banner");

    scrollWindowTo(24);

    expect(header).not.toHaveAttribute("data-narrow");
  });

  test("keeps the narrow state through the hysteresis band and returns below 8px", () => {
    const { getByRole } = renderHeaderAt(25);
    const header: HTMLElement = getByRole("banner");
    expect(header).toHaveAttribute("data-narrow", "true");

    scrollWindowTo(20);
    expect(header).toHaveAttribute("data-narrow", "true");

    scrollWindowTo(8);
    expect(header).toHaveAttribute("data-narrow", "true");

    scrollWindowTo(7);
    expect(header).not.toHaveAttribute("data-narrow");
  });

  test("stays at rest inside the hysteresis band when starting from rest", () => {
    const { getByRole } = renderHeaderAt(0);
    const header: HTMLElement = getByRole("banner");

    scrollWindowTo(8);
    expect(header).not.toHaveAttribute("data-narrow");

    scrollWindowTo(20);
    expect(header).not.toHaveAttribute("data-narrow");
  });

  test("opening the mobile menu from the narrow pill returns it to rest width", () => {
    const { getByRole } = renderHeaderAt(25);
    const header: HTMLElement = getByRole("banner");
    expect(header).toHaveAttribute("data-narrow", "true");

    fireEvent.click(getByRole("button", { name: "Open menu" }));
    flush();

    expect(header).not.toHaveAttribute("data-narrow");
    expect(getByRole("button", { name: "Close menu" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(getByRole("navigation", { name: "Mobile" })).toBeInTheDocument();
  });

  test("closing the mobile menu restores the narrow pill while still scrolled", () => {
    const { getByRole, queryByRole } = renderHeaderAt(25);
    const header: HTMLElement = getByRole("banner");
    fireEvent.click(getByRole("button", { name: "Open menu" }));
    flush();
    expect(header).not.toHaveAttribute("data-narrow");

    fireEvent.click(getByRole("button", { name: "Close menu" }));
    flush();

    expect(header).toHaveAttribute("data-narrow", "true");
    expect(getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
  });

  test("closing the mobile menu after scrolling back to the top leaves the pill at rest", () => {
    const { getByRole } = renderHeaderAt(25);
    const header: HTMLElement = getByRole("banner");
    fireEvent.click(getByRole("button", { name: "Open menu" }));
    flush();

    scrollWindowTo(0);

    fireEvent.click(getByRole("button", { name: "Close menu" }));
    flush();

    expect(header).not.toHaveAttribute("data-narrow");
  });

  test("registers a passive scroll listener and removes it with the same handler on unmount", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    renderHeaderAt(0);

    const scrollRegistration = addSpy.mock.calls.find(
      (call): boolean => call[0] === "scroll",
    );
    expect(scrollRegistration).toBeDefined();
    if (scrollRegistration === undefined) {
      throw new Error("Expected the header to register a scroll listener");
    }
    const [, handler, options] = scrollRegistration;
    expect(options).toEqual({ passive: true });

    cleanup();

    expect(removeSpy).toHaveBeenCalledWith("scroll", handler);
  });
});
