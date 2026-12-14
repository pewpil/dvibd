import { Title } from "@solidjs/meta";
import { useNavigate } from "@solidjs/router";
import { createEffect, createSignal, Show } from "solid-js";
import ThemeToggle from "../../components/ThemeToggle";
import { useAuth } from "../../contexts/AuthContext";
import style from "../../styles/pages/(gui)/login.module.css";
import type { JSX } from "@solidjs/web";

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message.length > 0) {
    return cause.message;
  }
  return "Something went wrong.";
}

export default function LoginPage(): JSX.Element {
  const auth = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = createSignal<string>("");
  const [password, setPassword] = createSignal<string>("");
  const [error, setError] = createSignal<string | null>(null);
  const [pending, setPending] = createSignal<boolean>(false);

  createEffect(
    () => auth.loggedIn(),
    (loggedIn: boolean | undefined) => {
      if (loggedIn === true) {
        navigate("/", { replace: true });
      }
    },
  );

  const handleSubmit = async (): Promise<void> => {
    if (pending()) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await auth.login(identifier(), password());
      navigate("/", { replace: true });
    } catch (cause: unknown) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <main id={style.auth}>
      <Title>Log in | Message</Title>
      <div id={style.authInner}>
        <a id={style.authBrand} href="/">
          <img id={style.authBrandIcon} src="/icon.svg" alt="" />
          <span id={style.authBrandName}>
            message<span id={style.authBrandDot}>.</span>
          </span>
        </a>
        <section id={style.login}>
          <h1 id={style.loginHeading}>Log in</h1>
          <p id={style.loginIntro}>
            Welcome back. Enter your details to continue.
          </p>
          <form
            id={style.loginForm}
            onSubmit={(event): void => {
              event.preventDefault();
              void handleSubmit();
            }}
          >
            <Show when={error() !== null}>
              <p id={style.loginError} role="alert">
                {error()}
              </p>
            </Show>
            <label id={style.loginIdentifierLabel}>
              Username or email
              <input
                id={style.loginIdentifier}
                type="text"
                name="identifier"
                placeholder="you@example.com"
                autocomplete="username"
                value={identifier()}
                onInput={(event): void => {
                  setIdentifier(event.currentTarget.value);
                }}
                required
              />
            </label>
            <label id={style.loginPasswordLabel}>
              Password
              <input
                id={style.loginPassword}
                type="password"
                name="password"
                placeholder="Your password"
                autocomplete="current-password"
                value={password()}
                onInput={(event): void => {
                  setPassword(event.currentTarget.value);
                }}
                required
              />
            </label>
            <button id={style.loginSubmit} type="submit" disabled={pending()}>
              {pending() ? "Logging in..." : "Log in"}
            </button>
          </form>
          <p id={style.loginSwitch}>
            Don&apos;t have an account?{" "}
            <a id={style.loginSwitchLink} href="/signup">
              Sign up
            </a>
          </p>
        </section>
      </div>
      <ThemeToggle fixed={true} />
    </main>
  );
}