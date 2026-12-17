import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import { useNavigate } from "@solidjs/router";
import { createSignal, Show } from "solid-js";
import { z } from "zod";
import AuthBackdrop from "../../components/AuthBackdrop";
import AuthCard from "../../components/AuthCard";
import AuthNotice from "../../components/AuthNotice";
import AuthSwitch from "../../components/AuthSwitch";
import AuthTopBar from "../../components/AuthTopBar";
import Button from "../../components/Button";
import FormField from "../../components/FormField";
import style from "../../styles/pages/(gui)/signup.module.css";

const signupSchema = z.object({
  displayName: z.string().trim().min(1, "Enter a display name."),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9_]{3,30}$/,
      "Username must be 3 to 30 characters and use letters, numbers, or underscores.",
    ),
  email: z.string().trim().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

const SIGNUP_ERROR: string =
  "That didn't work. Review your details and try again.";
const SIGNUP_CONFLICT: string = "Username or email already taken.";

async function readServerError(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      return body.error;
    }
  } catch {
    // The body was not JSON; fall back to the designed copy.
  }
  return undefined;
}

export default function Signup(): JSX.Element {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = createSignal<string>("");
  const [username, setUsername] = createSignal<string>("");
  const [email, setEmail] = createSignal<string>("");
  const [password, setPassword] = createSignal<string>("");
  const [displayNameError, setDisplayNameError] = createSignal<
    string | undefined
  >(undefined);
  const [usernameError, setUsernameError] = createSignal<string | undefined>(
    undefined,
  );
  const [emailError, setEmailError] = createSignal<string | undefined>(
    undefined,
  );
  const [passwordError, setPasswordError] = createSignal<string | undefined>(
    undefined,
  );
  const [notice, setNotice] = createSignal<readonly string[] | null>(null);
  const [pending, setPending] = createSignal<boolean>(false);

  function updateDisplayName(value: string): void {
    setDisplayName(value);
    setDisplayNameError(undefined);
    setNotice(null);
  }

  function updateUsername(value: string): void {
    setUsername(value);
    setUsernameError(undefined);
    setNotice(null);
  }

  function updateEmail(value: string): void {
    setEmail(value);
    setEmailError(undefined);
    setNotice(null);
  }

  function updatePassword(value: string): void {
    setPassword(value);
    setPasswordError(undefined);
    setNotice(null);
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (pending()) {
      return;
    }

    const result = signupSchema.safeParse({
      displayName: displayName(),
      username: username(),
      email: email(),
      password: password(),
    });

    if (!result.success) {
      const fieldErrors = z.flattenError(result.error).fieldErrors;
      setDisplayNameError(fieldErrors.displayName?.[0]);
      setUsernameError(fieldErrors.username?.[0]);
      setEmailError(fieldErrors.email?.[0]);
      setPasswordError(fieldErrors.password?.[0]);
      setNotice(["Review the highlighted fields."]);
      return;
    }

    setDisplayNameError(undefined);
    setUsernameError(undefined);
    setEmailError(undefined);
    setPasswordError(undefined);
    setNotice(null);
    setPending(true);

    try {
      const response: Response = await fetch("/auth/signup", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(result.data),
      });

      if (response.ok) {
        navigate("/");
        return;
      }

      const lines: string[] = [SIGNUP_ERROR];
      if (response.status === 409) {
        lines.push((await readServerError(response)) ?? SIGNUP_CONFLICT);
      }
      setNotice(lines);
    } catch {
      setNotice([SIGNUP_ERROR]);
    } finally {
      setPending(false);
    }
  }

  return (
    <div id={style.signupPage}>
      <Title>Sign up</Title>
      <AuthBackdrop />
      <AuthTopBar />
      <main id={style.authMain}>
        <AuthCard
          title="Create your account."
          lead="One account for dvibd, social, and message."
        >
          <form id={style.authForm} onSubmit={handleSubmit} novalidate>
            <Show when={notice()}>
              {(lines) => <AuthNotice lines={lines()} />}
            </Show>
            <div id={style.authFields}>
              <FormField
                id="signup-display-name"
                name="displayName"
                label="Display name"
                placeholder="Aria Chen"
                autocomplete="name"
                value={displayName()}
                error={displayNameError()}
                disabled={pending()}
                onInput={updateDisplayName}
              />
              <FormField
                id="signup-username"
                name="username"
                label="Username"
                placeholder="aria"
                autocomplete="username"
                value={username()}
                error={usernameError()}
                disabled={pending()}
                onInput={updateUsername}
              />
              <FormField
                id="signup-email"
                name="email"
                label="Email"
                type="email"
                placeholder="aria@example.com"
                autocomplete="email"
                value={email()}
                error={emailError()}
                disabled={pending()}
                onInput={updateEmail}
              />
              <FormField
                id="signup-password"
                name="password"
                label="Password"
                type="password"
                placeholder="At least 8 characters"
                autocomplete="new-password"
                value={password()}
                error={passwordError()}
                disabled={pending()}
                onInput={updatePassword}
              />
            </div>
            <div id={style.authActions}>
              <Button type="submit" pending={pending()} disabled={pending()}>
                {pending() ? "Signing up..." : "Sign up"}
              </Button>
              <AuthSwitch
                prompt="Already have an account?"
                linkLabel="Log in"
                href="/login"
              />
            </div>
          </form>
        </AuthCard>
      </main>
    </div>
  );
}
