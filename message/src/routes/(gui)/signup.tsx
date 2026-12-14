import { Title } from "@solidjs/meta";
import { useNavigate } from "@solidjs/router";
import { createEffect, createSignal, Show } from "solid-js";
import ThemeToggle from "../../components/ThemeToggle";
import { useAuth } from "../../contexts/AuthContext";
import style from "../../styles/pages/(gui)/signup.module.css";
import type { JSX } from "@solidjs/web";

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message.length > 0) {
    return cause.message;
  }
  return "Something went wrong.";
}

export default function SignupPage(): JSX.Element {
  const auth = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = createSignal<string>("");
  const [username, setUsername] = createSignal<string>("");
  const [email, setEmail] = createSignal<string>("");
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
      await auth.signup({
        displayName: displayName(),
        username: username(),
        email: email(),
        password: password(),
      });
      navigate("/", { replace: true });
    } catch (cause: unknown) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <main id={style.auth}>
      <Title>Sign up | Message</Title>
      <div id={style.authInner}>
        <a id={style.authBrand} href="/">
          <img id={style.authBrandIcon} src="/icon.svg" alt="" />
          <span id={style.authBrandName}>
            message<span id={style.authBrandDot}>.</span>
          </span>
        </a>
        <section id={style.signup}>
          <h1 id={style.signupHeading}>Sign up</h1>
          <p id={style.signupIntro}>
            Create an account to start messaging.
          </p>
          <form
            id={style.signupForm}
            onSubmit={(event): void => {
              event.preventDefault();
              void handleSubmit();
            }}
          >
            <Show when={error() !== null}>
              <p id={style.signupError} role="alert">
                {error()}
              </p>
            </Show>
            <label id={style.signupDisplayNameLabel}>
              Display name
              <input
                id={style.signupDisplayName}
                type="text"
                name="displayName"
                placeholder="Alex Rivera"
                autocomplete="name"
                value={displayName()}
                onInput={(event): void => {
                  setDisplayName(event.currentTarget.value);
                }}
                required
              />
            </label>
            <label id={style.signupUsernameLabel}>
              Username
              <input
                id={style.signupUsername}
                type="text"
                name="username"
                placeholder="alexrivera"
                autocomplete="username"
                value={username()}
                onInput={(event): void => {
                  setUsername(event.currentTarget.value);
                }}
                required
              />
            </label>
            <label id={style.signupEmailLabel}>
              Email
              <input
                id={style.signupEmail}
                type="email"
                name="email"
                placeholder="you@example.com"
                autocomplete="email"
                value={email()}
                onInput={(event): void => {
                  setEmail(event.currentTarget.value);
                }}
                required
              />
            </label>
            <label id={style.signupPasswordLabel}>
              Password
              <input
                id={style.signupPassword}
                type="password"
                name="password"
                placeholder="At least 8 characters"
                autocomplete="new-password"
                minlength={8}
                value={password()}
                onInput={(event): void => {
                  setPassword(event.currentTarget.value);
                }}
                required
              />
            </label>
            <button
              id={style.signupSubmit}
              type="submit"
              disabled={pending()}
            >
              {pending() ? "Creating account..." : "Sign up"}
            </button>
          </form>
          <p id={style.signupSwitch}>
            Already have an account?{" "}
            <a id={style.signupSwitchLink} href="/login">
              Log in
            </a>
          </p>
        </section>
      </div>
      <ThemeToggle fixed={true} />
    </main>
  );
}