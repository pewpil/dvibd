import type { JSX } from "@solidjs/web";
import { createRouter, memoryHistory } from "@solidjs/router";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import Login from "../routes/(gui)/login";
import Signup from "../routes/(gui)/signup";

function renderRoute(
  component: () => JSX.Element,
  path: string,
): ReturnType<typeof render> {
  const Router = createRouter({
    routes: [
      { path, component },
      { path: "/", component: () => <p>Home surface</p> },
    ],
    history: memoryHistory(path),
  });
  return render(() => <Router>{(props) => props.children}</Router>);
}

function typeInto(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
  flush();
}

function submit(container: HTMLElement): void {
  const form = container.querySelector("form");
  if (form === null) {
    throw new Error("Expected a form");
  }
  fireEvent.submit(form);
  flush();
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Login /login", () => {
  test("validation shows the summary and both field errors without calling the API", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByText, getByLabelText } = renderRoute(Login, "/login");

    submit(container);

    expect(getByText("Review the highlighted fields.")).toBeInTheDocument();
    expect(getByText("Enter your username or email.")).toBeInTheDocument();
    expect(getByText("Enter your password.")).toBeInTheDocument();
    expect(getByLabelText("Username or email")).toHaveAttribute(
      "placeholder",
      "aria@example.com",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("a failed request shows the designed error line and keeps the values", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: "Invalid credentials." }, 401));
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByText, getByLabelText } = renderRoute(Login, "/login");

    typeInto(getByLabelText("Username or email"), "aria@example.com");
    typeInto(getByLabelText("Password"), "correct horse");
    submit(container);

    await vi.waitFor(() =>
      expect(
        getByText(
          "That didn't work. Check your username and password, then try again.",
        ),
      ).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith("/auth/login", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        identifier: "aria@example.com",
        password: "correct horse",
      }),
    });
    expect(getByLabelText("Username or email")).toHaveValue("aria@example.com");
    expect(getByLabelText("Password")).toHaveValue("correct horse");
  });

  test("a pending request disables the fields and swaps the submit label", () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValue(new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByRole, getByLabelText } = renderRoute(Login, "/login");

    typeInto(getByLabelText("Username or email"), "aria");
    typeInto(getByLabelText("Password"), "correct horse");
    submit(container);

    expect(getByRole("button", { name: "Logging in..." })).toBeDisabled();
    expect(getByLabelText("Username or email")).toBeDisabled();
    expect(getByLabelText("Password")).toBeDisabled();
  });

  test("a successful login navigates to the home surface", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ user: {} }, 200)),
    );
    const { container, getByText, getByLabelText } = renderRoute(Login, "/login");

    typeInto(getByLabelText("Username or email"), "aria");
    typeInto(getByLabelText("Password"), "correct horse");
    submit(container);

    await vi.waitFor(() => expect(getByText("Home surface")).toBeInTheDocument());
  });
});

describe("Signup /signup", () => {
  test("validation shows the summary and all four field errors", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByText } = renderRoute(Signup, "/signup");

    submit(container);

    expect(getByText("Review the highlighted fields.")).toBeInTheDocument();
    expect(getByText("Enter a display name.")).toBeInTheDocument();
    expect(
      getByText(
        "Username must be 3 to 30 characters and use letters, numbers, or underscores.",
      ),
    ).toBeInTheDocument();
    expect(getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(getByText("Password must be at least 8 characters.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("a duplicate shows the generic line and the conflict line", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonResponse({ error: "Username or email already taken." }, 409),
        ),
    );
    const { container, getByText, getByLabelText } = renderRoute(
      Signup,
      "/signup",
    );

    typeInto(getByLabelText("Display name"), "Aria Chen");
    typeInto(getByLabelText("Username"), "aria");
    typeInto(getByLabelText("Email"), "aria@example.com");
    typeInto(getByLabelText("Password"), "correct horse");
    submit(container);

    await vi.waitFor(() =>
      expect(
        getByText(/That didn't work\. Review your details and try again\./),
      ).toBeInTheDocument(),
    );
    expect(
      getByText(/Username or email already taken\./),
    ).toBeInTheDocument();
    expect(getByLabelText("Display name")).toHaveValue("Aria Chen");
  });
});
