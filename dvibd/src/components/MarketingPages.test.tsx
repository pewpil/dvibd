import type { JSX } from "@solidjs/web";
import { createRouter, memoryHistory } from "@solidjs/router";
import { cleanup, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { env } from "virtual:solid-env/client";
import About from "../routes/(gui)/about";
import Contact from "../routes/(gui)/contact";
import Home from "../routes/(gui)/index";
import NotFound, { route } from "../routes/(gui)/[...404]";

const THEME_KEY: string = "dvibd-theme";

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

function renderAt(component: () => JSX.Element, path: string): ReturnType<typeof render> {
  const Router = createRouter({
    routes: [{ path, component }],
    history: memoryHistory(path),
  });
  const result: ReturnType<typeof render> = render(() => (
    <Router>{(props) => props.children}</Router>
  ));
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
  document.cookie = `${THEME_KEY}=;path=/;max-age=0`;
  document.documentElement.removeAttribute("data-theme");
  document.title = "";
});

describe("Marketing Home /", () => {
  test("renders the hero copy, product showcases and closing CTA", async () => {
    const { getByRole, getAllByRole, getByText, getByLabelText } = renderAt(
      Home,
      "/",
    );

    await vi.waitFor(() => expect(document.title).toBe("dvibd"));
    expect(getByRole("heading", { level: 1 })).toHaveTextContent("Post slowly.");
    expect(getByRole("heading", { level: 1 })).toHaveTextContent(
      "Talk directly.",
    );
    expect(getByText("Available now: social and message")).toBeInTheDocument();
    expect(
      getByText(
        "dvibd makes social, a calmer feed, and message, a focused inbox for conversations. Two apps, one quiet place to connect.",
      ),
    ).toBeInTheDocument();

    expect(
      getByRole("heading", { name: "A feed that asks for less." }),
    ).toBeInTheDocument();
    expect(
      getByRole("heading", { name: "Every conversation in one place." }),
    ).toBeInTheDocument();

    // The header's "/#products" link must land on a real, unscoped target.
    const products: HTMLElement | null = document.getElementById("products");
    if (products === null) {
      throw new Error("Expected a #products anchor target on Home");
    }
    expect(products.tagName).toBe("SECTION");
    expect(products).toContainElement(
      getByRole("heading", { name: "A feed that asks for less." }),
    );
    expect(products).toContainElement(
      getByRole("heading", { name: "Every conversation in one place." }),
    );
    expect(
      getByLabelText("Preview of the social feed"),
    ).toBeInTheDocument();
    expect(
      getByLabelText("Preview of a message conversation"),
    ).toBeInTheDocument();

    const featureTitles: string[] = [
      "Discover and Following",
      "Reply, repost, like, save",
      "Profiles and communities",
      "Direct and community",
      "Presence and unread",
      "Search, join, mute",
    ];
    for (const title of featureTitles) {
      expect(getByRole("heading", { level: 3, name: title })).toBeInTheDocument();
    }

    expect(
      getByRole("heading", { name: "Take the quieter route." }),
    ).toBeInTheDocument();
    expect(
      getByText("Start with the feed or open a conversation. Both are ready."),
    ).toBeInTheDocument();
    expect(getAllByRole("link", { name: "Explore social" })).toHaveLength(2);
    expect(getAllByRole("link", { name: "Open message" })).toHaveLength(2);
  });

  test("points the product actions at the configured app URLs", () => {
    const { getAllByRole } = renderAt(Home, "/");

    for (const link of getAllByRole("link", { name: "Explore social" })) {
      expect(link).toHaveAttribute("href", env.VITE_SOCIAL_URL);
    }
    for (const link of getAllByRole("link", { name: "Open message" })) {
      expect(link).toHaveAttribute("href", env.VITE_MESSAGE_URL);
    }
  });
});

describe("Marketing About /about", () => {
  test("renders the intro, product cards and principles", async () => {
    const { getByRole, getAllByRole, getByText } = renderAt(About, "/about");

    await vi.waitFor(() => expect(document.title).toBe("About dvibd"));
    expect(getByRole("heading", { level: 1 })).toHaveTextContent(
      "Two apps, one quiet place.",
    );
    expect(
      getByText(
        "dvibd builds social, a calmer feed, and message, a focused inbox for conversations. One design system, two paces of connecting.",
      ),
    ).toBeInTheDocument();

    expect(
      getByRole("heading", { name: "Two apps, built for different paces." }),
    ).toBeInTheDocument();
    expect(getByRole("heading", { name: "A calmer feed." })).toBeInTheDocument();
    expect(
      getByRole("heading", { name: "A focused inbox." }),
    ).toBeInTheDocument();
    for (const link of getAllByRole("link", { name: "Open social" })) {
      expect(link).toHaveAttribute("href", env.VITE_SOCIAL_URL);
    }
    for (const link of getAllByRole("link", { name: "Open message" })) {
      expect(link).toHaveAttribute("href", env.VITE_MESSAGE_URL);
    }

    expect(
      getByRole("heading", { name: "One system, two densities." }),
    ).toBeInTheDocument();
    // aria-labelledby must resolve to the SectionHeading id, so the section
    // exposes a named region.
    const principles: HTMLElement = getByRole("region", {
      name: "One system, two densities.",
    });
    expect(principles).toHaveAttribute(
      "aria-labelledby",
      "principles-heading",
    );
    expect(document.getElementById("principles-heading")).not.toBeNull();
    for (const title of [
      "One shared system",
      "Density follows the job",
      "Light and dark, by choice",
    ]) {
      expect(getByRole("heading", { level: 3, name: title })).toBeInTheDocument();
    }

    expect(
      getByRole("heading", { name: "Start with one app." }),
    ).toBeInTheDocument();
    expect(
      getByText("Open the feed or a conversation. Both are ready."),
    ).toBeInTheDocument();
  });
});

describe("Marketing Contact /contact", () => {
  test("renders the intro, the context list and the contact form", async () => {
    const { getByRole, getByText, getByLabelText } = renderAt(Contact, "/contact");

    await vi.waitFor(() => expect(document.title).toBe("Contact dvibd"));
    expect(getByRole("heading", { level: 1 })).toHaveTextContent("Say hello.");
    expect(
      getByText(
        "Questions, feedback, or a bug to report? Send a note about social, message, or dvibd.",
      ),
    ).toBeInTheDocument();

    expect(
      getByRole("heading", { name: "Send a message." }),
    ).toBeInTheDocument();
    expect(getByText("What to include")).toBeInTheDocument();
    expect(
      getByText("1. Which app: social, message, or dvibd."),
    ).toBeInTheDocument();
    expect(
      getByText("2. What you expected and what happened."),
    ).toBeInTheDocument();
    expect(
      getByText("3. Your browser or device, if it helps."),
    ).toBeInTheDocument();
    expect(getByRole("link", { name: "About dvibd" })).toHaveAttribute(
      "href",
      "/about",
    );
    expect(getByRole("link", { name: "Open social" })).toHaveAttribute(
      "href",
      env.VITE_SOCIAL_URL,
    );

    expect(getByLabelText("Name")).toBeInTheDocument();
    expect(getByLabelText("Email")).toBeInTheDocument();
    expect(getByLabelText("Message")).toBeInTheDocument();
    expect(getByRole("button", { name: "Send message" })).toBeInTheDocument();
  });
});

describe("Marketing NotFound /*404", () => {
  test("renders the 404 copy and the way back home", async () => {
    const { getByRole, getByText } = renderAt(NotFound, "/*404");

    await vi.waitFor(() => expect(document.title).toBe("Page not found"));
    expect(getByText("404")).toBeInTheDocument();
    expect(getByRole("heading", { level: 1 })).toHaveTextContent(
      "Page not found",
    );
    expect(
      getByText("The page you asked for does not exist."),
    ).toBeInTheDocument();
    expect(getByRole("link", { name: "Back to dvibd" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  test("NotFound exposes a preload hook that is a no-op on the client", () => {
    expect(route.preload).toBeTypeOf("function");
    // The hook calls httpStatus(404), which only writes a response status
    // inside a server request event; the client build is a deliberate no-op.
    // The server project's scope (src/server) is where that status could be
    // asserted, so this test verifies only the hook's presence and client
    // behavior. The 404 copy is covered above.
    expect(route.preload()).toBeUndefined();
  });
});
