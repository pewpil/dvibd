import { useNavigate } from "@solidjs/router";
import {
  createEffect,
  createMemo,
  For,
  Match,
  Show,
  Switch,
} from "solid-js";
import { useAuth } from "../contexts/AuthContext";
import { useStuckScroll } from "../hooks/useStuckScroll";
import ThemeToggle from "./ThemeToggle";
import style from "../styles/components/AccountPanel.module.css";
import type { JSX } from "@solidjs/web";

interface AccountPanelProps {
  onBack?: () => void;
  backLabel?: string;
  autoFocusBack?: boolean;
}

type AccountIconName =
  | "settings"
  | "terms"
  | "privacy"
  | "cookies"
  | "about"
  | "help"
  | "report"
  | "logout";

interface AccountActionItem {
  label: string;
  icon: AccountIconName;
  danger: boolean;
}

interface AccountActionSection {
  items: AccountActionItem[];
}

const ACCOUNT_SECTIONS: AccountActionSection[] = [
  { items: [{ label: "Settings", icon: "settings", danger: false }] },
  {
    items: [
      { label: "Terms", icon: "terms", danger: false },
      { label: "Privacy", icon: "privacy", danger: false },
      { label: "Cookies", icon: "cookies", danger: false },
      { label: "About", icon: "about", danger: false },
    ],
  },
  {
    items: [
      { label: "Help", icon: "help", danger: false },
      { label: "Report a problem", icon: "report", danger: false },
    ],
  },
  { items: [{ label: "Log out", icon: "logout", danger: true }] },
];

function IconFrame(props: { children: JSX.Element }): JSX.Element {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

function AccountIcon(props: { name: AccountIconName }): JSX.Element {
  return (
    <Switch
      fallback={
        <IconFrame>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="m16 17 5-5-5-5M21 12H9" />
        </IconFrame>
      }
    >
      <Match when={props.name === "settings"}>
        <IconFrame>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </IconFrame>
      </Match>
      <Match when={props.name === "terms"}>
        <IconFrame>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M16 13H8" />
          <path d="M16 17H8" />
        </IconFrame>
      </Match>
      <Match when={props.name === "privacy"}>
        <IconFrame>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </IconFrame>
      </Match>
      <Match when={props.name === "cookies"}>
        <IconFrame>
          <circle cx="12" cy="12" r="9" />
          <circle cx="9.5" cy="9.5" r="1" />
          <circle cx="14.5" cy="13.5" r="1" />
          <circle cx="9" cy="14.5" r="1" />
        </IconFrame>
      </Match>
      <Match when={props.name === "about"}>
        <IconFrame>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4" />
          <path d="M12 8h.01" />
        </IconFrame>
      </Match>
      <Match when={props.name === "help"}>
        <IconFrame>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
          <path d="M12 17h.01" />
        </IconFrame>
      </Match>
      <Match when={props.name === "report"}>
        <IconFrame>
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </IconFrame>
      </Match>
    </Switch>
  );
}

function websiteHref(value: string): string {
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

export default function AccountPanel(props: AccountPanelProps): JSX.Element {
  let rootElement: HTMLElement | undefined;
  let headerElement: HTMLElement | undefined;
  let backButtonElement: HTMLButtonElement | undefined;
  const stuck = useStuckScroll(
    () => rootElement ?? null,
    () => headerElement ?? null,
  );
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  createEffect(
    () => props.autoFocusBack,
    (autoFocus: boolean | undefined) => {
      if (autoFocus === true) {
        backButtonElement?.focus();
      }
    },
  );

  const avatar = createMemo<string>(
    () => user()?.avatarUrl ?? "/profile-picture.svg",
  );
  const displayName = createMemo<string>(
    () => user()?.displayName ?? user()?.username ?? "Your account",
  );
  const handle = createMemo<string>(() => user()?.username ?? "");
  const headline = createMemo<string>(() => user()?.headline ?? "");
  const bio = createMemo<string>(() => user()?.bio ?? "");
  const website = createMemo<string>(() => user()?.website?.trim() ?? "");
  const email = createMemo<string>(() => user()?.email ?? "");

  const handleLogout = async (): Promise<void> => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <section
      id={style.accountPanel}
      ref={(element: HTMLElement): void => {
        rootElement = element;
      }}
    >
      <header
        id={style.panelHeader}
        ref={(element: HTMLElement): void => {
          headerElement = element;
        }}
        class={{ [style.stuck]: stuck() }}
      >
        <Show when={props.onBack}>
          <div id={style.panelTitleRow}>
            <button
              type="button"
              id={style.backButton}
              ref={(element: HTMLButtonElement): void => {
                backButtonElement = element;
              }}
              onClick={(): void => props.onBack?.()}
              aria-label={props.backLabel ?? "Back"}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </button>
            <h1 id={style.panelTitle}>Account</h1>
            <div id={style.themeSlot}>
              <ThemeToggle />
            </div>
          </div>
        </Show>
        <img
          id={style.panelAvatar}
          src={avatar()}
          alt=""
          referrerpolicy="no-referrer"
        />
        <p id={style.panelDisplayName}>{displayName()}</p>
        <Show when={handle().length > 0}>
          <p id={style.panelHandle}>@{handle()}</p>
        </Show>
        <Show when={headline().length > 0}>
          <p id={style.panelHeadline}>{headline()}</p>
        </Show>
        <Show when={bio().length > 0}>
          <p id={style.panelBio}>{bio()}</p>
        </Show>
        <Show when={website().length > 0}>
          <a
            id={style.panelWebsite}
            href={websiteHref(website())}
            target="_blank"
            rel="noreferrer"
          >
            {website()}
          </a>
        </Show>
        <Show when={email().length > 0}>
          <p id={style.panelEmail}>{email()}</p>
        </Show>
      </header>

      <div id={style.panelSections}>
        <For each={ACCOUNT_SECTIONS}>
          {(section: AccountActionSection) => (
            <div id={style.panelSection}>
              <For each={section.items}>
                {(item: AccountActionItem) => (
                  <button
                    type="button"
                    id={style.panelAction}
                    class={{
                      [style.panelActionDanger]: item.danger,
                    }}
                    onClick={(): void => {
                      if (item.icon === "logout") {
                        void handleLogout();
                      }
                    }}
                  >
                    <AccountIcon name={item.icon} />
                    {item.label}
                  </button>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    </section>
  );
}