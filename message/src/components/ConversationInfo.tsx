import {
  createEffect,
  createMemo,
  For,
  Show,
} from "solid-js";
import type {
  ConversationDTO,
  MessageUserDTO,
  SharedFileDTO,
  SharedLinkDTO,
} from "../types/message";
import { useStuckScroll } from "../hooks/useStuckScroll";
import style from "../styles/components/ConversationInfo.module.css";
import type { JSX } from "@solidjs/web";

interface ConversationInfoProps {
  conversation: ConversationDTO;
  participants: MessageUserDTO[];
  sharedFiles: SharedFileDTO[];
  sharedLinks: SharedLinkDTO[];
  directParticipant?: MessageUserDTO;
  muted?: boolean;
  onToggleMute?: () => void;
  onLeave?: () => void;
  onClose?: () => void;
  overlay?: boolean;
}

function joinMeta(parts: string[]): string {
  return parts
    .filter((part: string): boolean => part.length > 0)
    .join(", ");
}

export default function ConversationInfo(
  props: ConversationInfoProps,
): JSX.Element {
  let rootElement: HTMLElement | undefined;
  let headerElement: HTMLElement | undefined;
  let closeButtonElement: HTMLButtonElement | undefined;
  const stuck = useStuckScroll(
    () => rootElement ?? null,
    () => headerElement ?? null,
  );

  createEffect(
    () => props.onClose,
    (onClose: (() => void) | undefined) => {
      if (onClose !== undefined) {
        closeButtonElement?.focus();
      }
    },
  );

  const isChannel = createMemo<boolean>(
    () => props.conversation.type === "channel",
  );
  const muted = createMemo<boolean>(() => props.muted ?? false);
  const bioText = createMemo<string>(() => {
    if (isChannel()) {
      return props.conversation.subtitle;
    }
    const directBio: string = props.directParticipant?.bio ?? "";
    return directBio.length > 0
      ? directBio
      : props.conversation.subtitle;
  });
  const subtitleText = createMemo<string>(() => {
    if (isChannel()) {
      return joinMeta([
        props.conversation.communityName,
        `${props.conversation.memberCount} members`,
      ]);
    }
    return joinMeta([
      props.directParticipant === undefined
        ? ""
        : `@${props.directParticipant.handle}`,
      props.directParticipant?.headline ?? "",
    ]);
  });

  return (
    <aside
      id={style.information}
      ref={(element: HTMLElement): void => {
        rootElement = element;
      }}
      role={props.overlay === true ? "dialog" : undefined}
      aria-modal={props.overlay === true ? "true" : undefined}
      aria-label={props.overlay === true ? "Conversation details" : undefined}
    >
      <section
        id={style.profileCard}
        ref={(element: HTMLElement): void => {
          headerElement = element;
        }}
        class={{ [style.stuck]: stuck() }}
      >
        <Show when={props.onClose}>
          <button
            type="button"
            id={style.closeInfoButton}
            ref={(element: HTMLButtonElement): void => {
              closeButtonElement = element;
            }}
            onClick={(): void => props.onClose?.()}
            aria-label="Close details"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </Show>
        <img
          id={style.profileAvatar}
          src={props.directParticipant?.avatar ?? props.conversation.avatar}
          alt=""
          referrerpolicy="no-referrer"
        />
        <h3 id={style.profileName}>
          {props.directParticipant?.name ?? props.conversation.title}
        </h3>
        <span id={style.profileSubtitle}>{subtitleText()}</span>
        <Show when={bioText().length > 0}>
          <p id={style.profileBio}>{bioText()}</p>
        </Show>

        <nav id={style.quickActions}>
          <button
            type="button"
            class={style.quickActionButton}
            onClick={(): void => props.onToggleMute?.()}
            aria-pressed={muted() ? "true" : "false"}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {muted() ? "Unmute" : "Mute"}
          </button>
          <button
            type="button"
            class={style.quickActionButton}
            aria-label="Search files"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            Search
          </button>
          <button
            type="button"
            class={style.quickActionButton}
            aria-label="Export conversation"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export
          </button>
        </nav>
      </section>

      <div id={style.infoScrollContent}>
        <section id={style.participantsSection}>
          <h4 id={style.sectionTitle}>
            {isChannel() ? "Channel members" : "Participants"}
          </h4>
          <Show
            when={props.participants.length > 0}
            fallback={<p class={style.infoEmpty}>No members yet.</p>}
          >
            <ul id={style.participantsList}>
              <For each={props.participants}>
                {(participant: MessageUserDTO) => (
                  <li id={style.participantItem}>
                    <div id={style.participantDetails}>
                      <img
                        id={style.participantAvatar}
                        src={participant.avatar}
                        alt=""
                        referrerpolicy="no-referrer"
                      />
                      <div id={style.participantMeta}>
                        <span id={style.participantName}>
                          {participant.name}
                        </span>
                        <span id={style.participantHandle}>
                          @{participant.handle}
                        </span>
                      </div>
                    </div>
                    <Show when={participant.headline.length > 0}>
                      <span id={style.roleBadge}>{participant.headline}</span>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </section>

        <section id={style.sharedFilesSection}>
          <h4 id={style.sectionTitle}>Shared files</h4>
          <Show
            when={props.sharedFiles.length > 0}
            fallback={<p class={style.infoEmpty}>No files shared yet.</p>}
          >
            <ul id={style.sharedFilesList}>
              <For each={props.sharedFiles}>
                {(file: SharedFileDTO) => (
                  <li id={style.sharedFileItem}>
                    <div id={style.fileInfo}>
                      <span id={style.fileExtBadge}>{file.extension}</span>
                      <div id={style.fileMeta}>
                        <span id={style.fileName}>{file.name}</span>
                        <span id={style.fileSubtext}>
                          {file.size}, {file.timestamp}
                        </span>
                      </div>
                    </div>
                    <a
                      id={style.downloadButton}
                      href={file.url}
                      download={file.name}
                      aria-label={`Download ${file.name}`}
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </section>

        <section id={style.sharedLinksSection}>
          <h4 id={style.sectionTitle}>Shared links</h4>
          <Show
            when={props.sharedLinks.length > 0}
            fallback={<p class={style.infoEmpty}>No links shared yet.</p>}
          >
            <ul id={style.sharedLinksList}>
              <For each={props.sharedLinks}>
                {(link: SharedLinkDTO) => (
                  <li id={style.sharedLinkItem}>
                    <a
                      id={style.sharedLink}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span id={style.linkIconBadge}>
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                        </svg>
                      </span>
                      <div id={style.linkMeta}>
                        <span id={style.linkTitle}>{link.title}</span>
                        <span id={style.linkDomain}>{link.domain}</span>
                      </div>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </section>

        <section id={style.settingsSection}>
          <div id={style.encryptionNotice}>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            <span id={style.encryptionText}>End-to-end encrypted</span>
          </div>

          <button
            type="button"
            id={style.dangerActionButton}
            onClick={(): void => props.onLeave?.()}
            aria-label={isChannel() ? "Leave channel" : "Block contact"}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
            </svg>
            {isChannel() ? "Leave channel" : "Block contact"}
          </button>
        </section>
      </div>
    </aside>
  );
}