import { createEffect, createSignal, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import ThemeToggle from "../../../components/ThemeToggle";
import { useAuth } from "../../../contexts/AuthContext";
import style from "../../../styles/pages/(gui)/(auth)/login.module.css";

export default function Login() {
  const [identifier, setIdentifier] = createSignal<string>("");
  const [password, setPassword] = createSignal<string>("");
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [pending, setPending] = createSignal<boolean>(false);
  const {
    login,
    loggedIn,
    pending: authPending,
  } = useAuth();
  const navigate = useNavigate();

  const alreadySignedIn = (): boolean =>
    authPending() === false && loggedIn() === true;

  createEffect(
    alreadySignedIn,
    (signedIn: boolean): void => {
      if (signedIn) {
        navigate("/", { replace: true });
      }
    },
  );

  const handleSubmit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      await login(identifier(), password());
      navigate("/");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "That didn't work. Check your username and password, then try again.");
    } finally {
      setPending(false);
    }
  };

  return [
    <ThemeToggle />,
    <div id={style.auth}>
      <div id={style.authInner}>
        <a id={style.authBrand} href="/">
          <img src="/logo.svg" alt="social logo" />
          <span id={style.authBrandName}>
            social<span id={style.authBrandDot}>.</span>
          </span>
        </a>
        <main id={style.login}>
          <h1>Log in</h1>
          <p>Welcome back.</p>
          <form id={style.loginForm} onSubmit={handleSubmit}>
            <Show when={error() !== undefined}>
              <p id={style.loginError}>{error()}</p>
            </Show>
            <label>
              Username or email
              <input
                type="text"
                name="identifier"
                placeholder="you@example.com"
                value={identifier()}
                onInput={(event) => setIdentifier(event.currentTarget.value)}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                placeholder="Your password"
                value={password()}
                onInput={(event) => setPassword(event.currentTarget.value)}
                required
              />
            </label>
            <button id={style.loginSubmit} type="submit" disabled={pending()}>
              {pending() ? "Logging in..." : "Log in"}
            </button>
          </form>
          <p id={style.loginSwitch}>
            Don't have an account? <a href="/signup">Sign up</a>
          </p>
        </main>
      </div>
    </div>,
  ];
}
