"use client";

import { type ReactNode } from "react";
import { useAuth } from "../contexts/AuthContext";
import style from "../styles/components/MobileBar.module.css";

export type BottomSection = "conversations" | "communities" | "account";

interface MobileBarProps {
  active: BottomSection;
  onSelectConversations: () => void;
  onSelectCommunities: () => void;
  onSelectAccount: () => void;
  onRegisterTab: (
    section: BottomSection,
    element: HTMLButtonElement | null,
  ) => void;
}

export default function MobileBar(props: MobileBarProps): ReactNode {
  const { user } = useAuth();
  const avatar: string = user?.avatarUrl ?? "/profile-picture.svg";

  return (
    <nav id={style.mobileBar} aria-label="Mobile navigation">
      <button
        type="button"
        id={style.conversationsTab}
        className={
          props.active === "conversations" ? style.mobileTabActive : undefined
        }
        ref={(element: HTMLButtonElement | null): void => {
          props.onRegisterTab("conversations", element);
        }}
        onClick={props.onSelectConversations}
        aria-pressed={props.active === "conversations"}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span>Conversations</span>
      </button>

      <button
        type="button"
        id={style.communitiesTab}
        className={
          props.active === "communities" ? style.mobileTabActive : undefined
        }
        ref={(element: HTMLButtonElement | null): void => {
          props.onRegisterTab("communities", element);
        }}
        onClick={props.onSelectCommunities}
        aria-pressed={props.active === "communities"}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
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
        className={props.active === "account" ? style.mobileTabActive : undefined}
        ref={(element: HTMLButtonElement | null): void => {
          props.onRegisterTab("account", element);
        }}
        onClick={props.onSelectAccount}
        aria-pressed={props.active === "account"}
        aria-label="Account"
      >
        <img
          id={style.accountAvatar}
          src={avatar}
          alt=""
          referrerPolicy="no-referrer"
        />
        <span>Account</span>
      </button>
    </nav>
  );
}
