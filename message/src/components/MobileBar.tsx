import { useAuth } from "../contexts/AuthContext";
import style from "../styles/components/MobileBar.module.css";
import type { JSX } from "@solidjs/web";

export type BottomSection = "conversations" | "communities" | "account";

interface MobileBarProps {
  active: BottomSection;
  onSelectConversations(): void;
  onSelectCommunities(): void;
  onSelectAccount(): void;
  onRegisterTab(section: BottomSection, element: HTMLButtonElement): void;
}

export default function MobileBar(props: MobileBarProps): JSX.Element {
  const { user } = useAuth();

  return (
    <nav id={style.mobileBar} aria-label="Mobile navigation">
      <button
        type="button"
        id={style.conversationsTab}
        class={{ [style.mobileTabActive]: props.active === "conversations" }}
        ref={(element: HTMLButtonElement): void => {
          props.onRegisterTab("conversations", element);
        }}
        onClick={(): void => props.onSelectConversations()}
        aria-pressed={props.active === "conversations" ? "true" : "false"}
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
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span>Conversations</span>
      </button>

      <button
        type="button"
        id={style.communitiesTab}
        class={{ [style.mobileTabActive]: props.active === "communities" }}
        ref={(element: HTMLButtonElement): void => {
          props.onRegisterTab("communities", element);
        }}
        onClick={(): void => props.onSelectCommunities()}
        aria-pressed={props.active === "communities" ? "true" : "false"}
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
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
        <span>Communities</span>
      </button>

      <button
        type="button"
        id={style.accountTab}
        class={{ [style.mobileTabActive]: props.active === "account" }}
        ref={(element: HTMLButtonElement): void => {
          props.onRegisterTab("account", element);
        }}
        onClick={(): void => props.onSelectAccount()}
        aria-pressed={props.active === "account" ? "true" : "false"}
        aria-label="Account"
      >
        <img
          id={style.accountAvatar}
          src={user()?.avatarUrl ?? "/profile-picture.svg"}
          alt=""
          referrerpolicy="no-referrer"
        />
        <span>Account</span>
      </button>
    </nav>
  );
}