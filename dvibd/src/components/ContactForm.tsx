import type { JSX } from "@solidjs/web";
import { createSignal, createStore, Show } from "solid-js";
import { z } from "zod";
import BrandMark from "./BrandMark";
import Button from "./Button";
import FormField from "./FormField";
import FormNotice from "./FormNotice";
import style from "../styles/components/ContactForm.module.css";

interface ContactValues {
  name: string;
  email: string;
  message: string;
}

interface FieldErrors {
  name?: string;
  email?: string;
  message?: string;
}

type FormStatus = "idle" | "invalid" | "pending" | "error" | "success";

const contactSchema = z.object({
  name: z.string().trim().min(1, "Enter your name."),
  email: z
    .string()
    .trim()
    .pipe(z.email("Enter a valid email address.")),
  message: z.string().trim().min(1, "Write a message."),
});

/**
 * Contact form state machine: default, validation, pending, error, success.
 *
 * The contact backend is planned and not built yet. A valid submit posts
 * JSON to /contact and only reports success when that endpoint answers with
 * a JSON body `{ "ok": true }`; anything else (including the current 404)
 * renders the designed error state with the values retained. This is honest
 * today and starts working unchanged once the endpoint exists.
 */
export default function ContactForm(): JSX.Element {
  const [values, setValues] = createStore<ContactValues>({
    name: "",
    email: "",
    message: "",
  });
  const [errors, setErrors] = createStore<FieldErrors>({});
  const [status, setStatus] = createSignal<FormStatus>("idle");

  const isPending = (): boolean => status() === "pending";

  const update =
    (field: keyof ContactValues): ((value: string) => void) =>
    (value: string): void => {
      setValues((draft: ContactValues) => {
        draft[field] = value;
      });
      if (errors[field] !== undefined) {
        setErrors((draft: FieldErrors) => {
          draft[field] = undefined;
        });
      }
    };

  const clearErrors = (): void => {
    setErrors((draft: FieldErrors) => {
      draft.name = undefined;
      draft.email = undefined;
      draft.message = undefined;
    });
  };

  const validate = (): ContactValues | undefined => {
    const result = contactSchema.safeParse({
      name: values.name,
      email: values.email,
      message: values.message,
    });
    if (result.success) {
      clearErrors();
      return result.data;
    }
    const fieldErrors = result.error.flatten().fieldErrors;
    setErrors((draft: FieldErrors) => {
      draft.name = fieldErrors.name?.[0];
      draft.email = fieldErrors.email?.[0];
      draft.message = fieldErrors.message?.[0];
    });
    return undefined;
  };

  const send = async (payload: ContactValues): Promise<void> => {
    setStatus("pending");
    try {
      const response = await fetch("/contact", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(payload),
      });
      const payloadType: string = response.headers.get("content-type") ?? "";
      const body: unknown = payloadType.includes("application/json")
        ? await response.json()
        : undefined;
      const delivered: boolean =
        response.ok &&
        typeof body === "object" &&
        body !== null &&
        "ok" in body &&
        body.ok === true;
      if (delivered) {
        setValues((draft: ContactValues) => {
          draft.name = "";
          draft.email = "";
          draft.message = "";
        });
        setStatus("success");
        return;
      }
      setStatus("error");
    } catch {
      setStatus("error");
    }
  };

  const handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (isPending()) {
      return;
    }
    const parsed: ContactValues | undefined = validate();
    if (parsed === undefined) {
      setStatus("invalid");
      return;
    }
    void send(parsed);
  };

  const reset = (): void => {
    setValues((draft: ContactValues) => {
      draft.name = "";
      draft.email = "";
      draft.message = "";
    });
    clearErrors();
    setStatus("idle");
  };

  const submitLabel = (): string => {
    if (isPending()) {
      return "Sending...";
    }
    if (status() === "error") {
      return "Try again";
    }
    return "Send message";
  };

  return (
    <form id={style.contactForm} novalidate onSubmit={handleSubmit}>
      <Show when={status() === "invalid"}>
        <FormNotice tone="error">Review the highlighted fields.</FormNotice>
      </Show>
      <Show when={status() === "pending"}>
        <FormNotice tone="info">Sending your message.</FormNotice>
      </Show>
      <Show when={status() === "error"}>
        <FormNotice tone="error">
          Could not send your message. Try again.
        </FormNotice>
      </Show>
      <Show
        when={status() !== "success"}
        fallback={
          <div id={style.successBlock} role="status">
            <BrandMark brand="message" size={64} />
            <h2>Message sent.</h2>
            <p>Thanks for writing.</p>
            <div id={style.formActions}>
              <Button variant="secondary" onClick={reset}>
                Write another
              </Button>
            </div>
          </div>
        }
      >
        <div id={style.formFields}>
          <FormField
            id="contact-name"
            name="name"
            label="Name"
            value={values.name}
            placeholder="Aria Chen"
            autocomplete="name"
            disabled={isPending()}
            error={errors.name}
            onInput={update("name")}
          />
          <FormField
            id="contact-email"
            name="email"
            label="Email"
            type="email"
            value={values.email}
            placeholder="aria@example.com"
            autocomplete="email"
            disabled={isPending()}
            error={errors.email}
            onInput={update("email")}
          />
          <FormField
            id="contact-message"
            name="message"
            label="Message"
            textarea
            value={values.message}
            placeholder="What would you like to share?"
            disabled={isPending()}
            error={errors.message}
            onInput={update("message")}
          />
        </div>
        <div id={style.formActions}>
          <Button type="submit" variant="primary" pending={isPending()}>
            {submitLabel()}
          </Button>
        </div>
      </Show>
    </form>
  );
}
