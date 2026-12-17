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
import style from "../../styles/pages/(gui)/login.module.css";

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your username or email."),
  password: z.string().min(1, "Enter your password."),
});

const LOGIN_ERROR: string =
  "That didn't work. Check your username and password, then try again.";

export default function Login(): JSX.Element {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = createSignal<string>("");
  const [password, setPassword] = createSignal<string>("");
  const [identifierError, setIdentifierError] = createSignal<string | undefined>(
    undefined,
  );
  const [passwordError, setPasswordError] = createSignal<string | undefined>(
    undefined,
  );
  const [notice, setNotice] = createSignal<readonly string[] | null>(null);
  const [pending, setPending] = createSignal<boolean>(false);

  function updateIdentifier(value: string): void {
    setIdentifier(value);
    setIdentifierError(undefined);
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

    const result = loginSchema.safeParse({
      identifier: identifier(),
      password: password(),
    });

    if (!result.success) {
      setIdentifierError(
        z.flattenError(result.error).fieldErrors.identifier?.[0],
      );
      setPasswordError(z.flattenError(result.error).fieldErrors.password?.[0]);
      setNotice(["Review the highlighted fields."]);
      return;
    }

    setIdentifierError(undefined);
    setPasswordError(undefined);
    setNotice(null);
    setPending(true);

    try {
      const response: Response = await fetch("/auth/login", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          identifier: result.data.identifier,
          password: result.data.password,
        }),
      });

      if (response.ok) {
        navigate("/");
        return;
      }

      setNotice([LOGIN_ERROR]);
    } catch {
      setNotice([LOGIN_ERROR]);
    } finally {
      setPending(false);
    }
  }

  return (
    <div id={style.loginPage}>
      <Title>Log in</Title>
      <AuthBackdrop />
      <AuthTopBar />
      <main id={style.authMain}>
        <AuthCard title="Welcome back." lead="Log in to your dvibd account.">
          <form id={style.authForm} onSubmit={handleSubmit} novalidate>
            <Show when={notice()}>
              {(lines) => <AuthNotice lines={lines()} />}
            </Show>
            <div id={style.authFields}>
              <FormField
                id="login-identifier"
                name="identifier"
                label="Username or email"
                placeholder="aria@example.com"
                autocomplete="username"
                value={identifier()}
                error={identifierError()}
                disabled={pending()}
                onInput={updateIdentifier}
              />
              <FormField
                id="login-password"
                name="password"
                label="Password"
                type="password"
                placeholder="Your password"
                autocomplete="current-password"
                value={password()}
                error={passwordError()}
                disabled={pending()}
                onInput={updatePassword}
              />
            </div>
            <div id={style.authActions}>
              <Button type="submit" pending={pending()} disabled={pending()}>
                {pending() ? "Logging in..." : "Log in"}
              </Button>
              <AuthSwitch
                prompt="Don't have an account?"
                linkLabel="Sign up"
                href="/signup"
              />
            </div>
          </form>
        </AuthCard>
      </main>
    </div>
  );
}
