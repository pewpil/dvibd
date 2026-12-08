import { For } from "solid-js";
import ThemeToggle from "./ThemeToggle";
import { useAuth } from "../contexts/AuthContext";
import type { CommunityDTO } from "../types/message";
import style from "../styles/components/AppRail.module.css";
import type { JSX } from "@solidjs/web";

interface AppRailProps {
  communities: CommunityDTO[];
  activeSource: string;
  panelExpanded: boolean;
  panelId: string;
  onSelectAccount(): void;
  onSelectDirect(): void;
  onSelectCommunity(id: string): void;
}

export default function AppRail(props: AppRailProps): JSX.Element {
  const { user } = useAuth();

  return (
    <nav id={style.appRail}>
      <div id={style.railTop}>
        <div id={style.avatarWrap}>
          <button
            type="button"
            id={style.profileButton}
            class={{
              [style.railButtonActive]: props.activeSource === "account",
            }}
            onClick={(): void => props.onSelectAccount()}
            aria-pressed={props.activeSource === "account" ? "true" : "false"}
            aria-expanded={
              props.activeSource === "account" && props.panelExpanded
                ? "true"
                : "false"
            }
            aria-controls={props.panelId}
            aria-label="Account"
            title="Account"
          >
            <img
              id={style.profileAvatar}
              src={user()?.avatarUrl ?? "/profile-picture.svg"}
              alt=""
              referrerpolicy="no-referrer"
            />
          </button>
        </div>

        <button
          type="button"
          id={style.listToggle}
          class={{
            [style.railButtonActive]: props.activeSource === "direct",
          }}
          onClick={(): void => props.onSelectDirect()}
          aria-pressed={props.activeSource === "direct" ? "true" : "false"}
          aria-expanded={
            props.activeSource === "direct" && props.panelExpanded
              ? "true"
              : "false"
          }
          aria-controls={props.panelId}
          aria-label="Direct conversations"
          title="Direct conversations"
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
        </button>
      </div>

      <ul id={style.communityList}>
        <For
          each={props.communities}
          keyed={(community: CommunityDTO): string => community.id}
        >
          {(community) => (
            <li id={style.communityItem}>
              <button
                type="button"
                id={style.communityButton}
                class={{
                  [style.communityActive]:
                    props.activeSource === community().id,
                }}
                onClick={(): void =>
                  props.onSelectCommunity(community().id)
                }
                aria-pressed={
                  props.activeSource === community().id ? "true" : "false"
                }
                aria-expanded={
                  props.activeSource === community().id && props.panelExpanded
                    ? "true"
                    : "false"
                }
                aria-controls={props.panelId}
                aria-label={community().name}
                title={community().name}
              >
                <img
                  id={style.communityAvatar}
                  src={community().avatar}
                  alt=""
                />
              </button>
            </li>
          )}
        </For>
      </ul>

      <div id={style.railBottom}>
        <ThemeToggle />
      </div>
    </nav>
  );
}