import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import ContactForm from "./ContactForm";

function typeInto(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
  flush();
}

function submit(container: HTMLElement): void {
  const form: HTMLFormElement | null = container.querySelector("form");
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

function fillValid(getByLabelText: (label: string) => HTMLElement): void {
  typeInto(getByLabelText("Name"), "Aria Chen");
  typeInto(getByLabelText("Email"), "aria@example.com");
  typeInto(getByLabelText("Message"), "Hello from the contact form.");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ContactForm", () => {
  test("an empty submit shows the summary and one error per field without calling the API", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByText, getByLabelText } = render(() => <ContactForm />);

    submit(container);

    expect(getByText("Review the highlighted fields.")).toBeInTheDocument();
    expect(getByText("Enter your name.")).toHaveAttribute(
      "id",
      "contact-name-error",
    );
    expect(getByText("Enter a valid email address.")).toHaveAttribute(
      "id",
      "contact-email-error",
    );
    expect(getByText("Write a message.")).toHaveAttribute(
      "id",
      "contact-message-error",
    );
    expect(getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(getByLabelText("Name")).toHaveAttribute(
      "aria-describedby",
      "contact-name-error",
    );
    expect(getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(getByLabelText("Message")).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("an invalid email shows only the email error", () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>());
    const { container, getByText, queryByText, getByLabelText } = render(() => (
      <ContactForm />
    ));

    typeInto(getByLabelText("Name"), "Aria Chen");
    typeInto(getByLabelText("Email"), "not-an-email");
    typeInto(getByLabelText("Message"), "Hello.");
    submit(container);

    expect(getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(queryByText("Enter your name.")).not.toBeInTheDocument();
    expect(queryByText("Write a message.")).not.toBeInTheDocument();
  });

  test("typing in a field clears that field's error", () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>());
    const { container, getByLabelText, queryByText } = render(() => <ContactForm />);

    submit(container);
    expect(queryByText("Enter your name.")).toBeInTheDocument();
    expect(queryByText("Enter a valid email address.")).toBeInTheDocument();

    typeInto(getByLabelText("Name"), "Aria");

    expect(queryByText("Enter your name.")).not.toBeInTheDocument();
    expect(queryByText("Enter a valid email address.")).toBeInTheDocument();
    expect(getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
  });

  test("a pending request disables the form and marks it busy", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => {})),
    );
    const { container, getByRole, getByText, getByLabelText } = render(() => (
      <ContactForm />
    ));

    fillValid(getByLabelText);
    submit(container);

    expect(getByText("Sending your message.")).toBeInTheDocument();
    expect(getByRole("button", { name: "Sending..." })).toBeDisabled();
    expect(getByRole("button", { name: "Sending..." })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(getByLabelText("Name")).toBeDisabled();
    expect(getByLabelText("Email")).toBeDisabled();
    expect(getByLabelText("Message")).toBeDisabled();
  });

  test("the 404 from the missing endpoint shows the error notice and keeps the values", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: "Not found" }, 404));
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByRole, getByLabelText } = render(() => <ContactForm />);

    fillValid(getByLabelText);
    submit(container);

    await vi.waitFor(() =>
      expect(getByRole("alert")).toHaveTextContent(
        "Could not send your message. Try again.",
      ),
    );
    expect(getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(getByLabelText("Name")).toHaveValue("Aria Chen");
    expect(getByLabelText("Email")).toHaveValue("aria@example.com");
    expect(getByLabelText("Message")).toHaveValue(
      "Hello from the contact form.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a network failure shows the same error notice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    const { container, getByRole, getByLabelText } = render(() => <ContactForm />);

    fillValid(getByLabelText);
    submit(container);

    await vi.waitFor(() =>
      expect(getByRole("alert")).toHaveTextContent(
        "Could not send your message. Try again.",
      ),
    );
    expect(getByLabelText("Name")).toHaveValue("Aria Chen");
  });

  test("a 200 answer without ok:true is not treated as success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: false }, 200)),
    );
    const { container, getByRole, getByLabelText } = render(() => <ContactForm />);

    fillValid(getByLabelText);
    submit(container);

    await vi.waitFor(() =>
      expect(getByRole("alert")).toHaveTextContent(
        "Could not send your message. Try again.",
      ),
    );
  });

  test("a successful send posts trimmed JSON and shows the confirmation", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ ok: true }, 200));
    vi.stubGlobal("fetch", fetchMock);
    const { container, getByRole, getByLabelText, queryByLabelText } = render(() => (
      <ContactForm />
    ));

    typeInto(getByLabelText("Name"), "  Aria Chen  ");
    typeInto(getByLabelText("Email"), "  aria@example.com  ");
    typeInto(getByLabelText("Message"), "  Hello from the contact form.  ");
    submit(container);

    await vi.waitFor(() =>
      expect(
        getByRole("heading", { name: "Message sent." }),
      ).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith("/contact", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        name: "Aria Chen",
        email: "aria@example.com",
        message: "Hello from the contact form.",
      }),
    });
    expect(getByRole("status")).toHaveTextContent(
      "Message sent.Thanks for writing.",
    );
    expect(queryByLabelText("Name")).not.toBeInTheDocument();
  });

  test("Write another resets the confirmation back to an empty form", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }, 200)),
    );
    const { container, getByRole, getByLabelText, queryByRole } = render(() => (
      <ContactForm />
    ));

    fillValid(getByLabelText);
    submit(container);
    await vi.waitFor(() =>
      expect(
        getByRole("heading", { name: "Message sent." }),
      ).toBeInTheDocument(),
    );

    fireEvent.click(getByRole("button", { name: "Write another" }));
    flush();

    expect(queryByRole("status")).not.toBeInTheDocument();
    expect(getByLabelText("Name")).toHaveValue("");
    expect(getByLabelText("Email")).toHaveValue("");
    expect(getByLabelText("Message")).toHaveValue("");
    expect(getByRole("button", { name: "Send message" })).toBeInTheDocument();
  });
});
