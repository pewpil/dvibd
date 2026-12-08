import {
  createEffect,
  createMemo,
  For,
  Match,
  Show,
  Switch,
  type Accessor,
} from "solid-js";
import type { ConversationDTO, MessageUserDTO } from "../types/message";
import { SEARCH_TABS } from "../types/message";
import { useStuckScroll } from "../hooks/useStuckScroll";
import style from "../styles/components/ConversationsList.module.css";
import type { JSX } from "@solidjs/web";

interface ConversationsListProps {
  conversations: ConversationDTO[];
  activeId: string | null;
  onSelectConversation(id: string): void;
  searchQuery: string;
  onSearchChange(query: string): void;
  activeTab: string;
  onTabChange(tab: string): void;
  title: string;
  tabs: string[];
  people: MessageUserDTO[];
  peopleLoading: boolean;
  peopleError: string | null;
  pendingPersonId: string | null;
  onSelectPerson(person: MessageUserDTO): void;
  onBack?: () => void;
  backLabel?: string;
  autoFocusBack?: boolean;
}

function presenceClassFor(
  status: MessageUserDTO["status"],
): string | undefined {
  if (status === "online") {
    return style.online;
  }
  if (status === "idle") {
    return style.idle;
  }
  return style.offline;
}

function presenceLabelFor(status: MessageUserDTO["status"]): string {
  if (status === "online") {
    return "online";
  }
  if (status === "idle") {
    return "away";
  }
  return "offline";
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function personSubtitle(person: MessageUserDTO): string {
  if (person.headline.length > 0) {
    return person.headline;
  }
  if (person.bio.length > 0) {
    return person.bio;
  }
  return "Start a conversation";
}

interface ConversationRowProps {
  conversation: Accessor<ConversationDTO>;
  activeId: string | null;
  onSelect(id: string): void;
}

function ConversationRow(props: ConversationRowProps): JSX.Element {
  return (
    <li id={style.conversationItem}>
      <button
        type="button"
        id={style.conversationButton}
        class={{
          [style.activeConversation]:
            props.activeId === props.conversation().id,
        }}
        aria-current={
          props.activeId === props.conversation().id ? "true" : undefined
        }
        onClick={(): void => props.onSelect(props.conversation().id)}
      >
        <div id={style.avatarContainer}>
          <img
            id={style.avatarImage}
            src={props.conversation().avatar}
            alt=""
            referrerpolicy="no-referrer"
          />
          <span
            id={style.presenceDot}
            class={presenceClassFor(props.conversation().presenceStatus)}
            aria-hidden="true"
          />
        </div>
        <div id={style.conversationContent}>
          <div id={style.conversationTopLine}>
            <span id={style.conversationTitle}>
              {props.conversation().title}
            </span>
            <Show
              when={
                props.conversation().type === "direct" &&
                props.conversation().handle.length > 0
              }
            >
              <span
                id={style.conversationHandle}
                title={`@${props.conversation().handle}`}
              >
                @{props.conversation().handle}
              </span>
            </Show>
            <Show when={props.conversation().timestamp.length > 0}>
              <time id={style.conversationTimestamp}>
                {props.conversation().timestamp}
              </time>
            </Show>
          </div>
          <div id={style.conversationBottomLine}>
            <p id={style.lastMessageSnippet}>
              {props.conversation().lastMessage}
            </p>
            <Show when={!props.conversation().joined}>
              <span id={style.joinBadge}>Join</span>
            </Show>
            <Show
              when={
                props.conversation().unreadCount > 0 &&
                !props.conversation().isMuted
              }
            >
              <span id={style.unreadBadge}>
                {props.conversation().unreadCount}
              </span>
            </Show>
          </div>
        </div>
      </button>
    </li>
  );
}

interface PersonRowProps {
  person: Accessor<MessageUserDTO>;
  pendingPersonId: string | null;
  onSelect(person: MessageUserDTO): void;
}

function PersonRow(props: PersonRowProps): JSX.Element {
  return (
    <li id={style.conversationItem}>
      <button
        type="button"
        id={style.conversationButton}
        aria-label={`Message ${props.person().name} (@${
          props.person().handle
        }), ${presenceLabelFor(props.person().status)}`}
        aria-busy={
          props.pendingPersonId === props.person().id ? "true" : undefined
        }
        aria-disabled={
          props.pendingPersonId !== null ? "true" : undefined
        }
        onClick={(): void => props.onSelect(props.person())}
      >
        <div id={style.avatarContainer}>
          <img
            id={style.avatarImage}
            src={props.person().avatar}
            alt=""
            referrerpolicy="no-referrer"
          />
          <span
            id={style.presenceDot}
            class={presenceClassFor(props.person().status)}
            aria-hidden="true"
          />
        </div>
        <div id={style.conversationContent}>
          <div id={style.conversationTopLine}>
            <span id={style.conversationTitle}>{props.person().name}</span>
            <span
              id={style.personHandle}
              title={`@${props.person().handle}`}
            >
              @{props.person().handle}
            </span>
          </div>
          <div id={style.conversationBottomLine}>
            <p id={style.lastMessageSnippet}>
              {personSubtitle(props.person())}
            </p>
          </div>
        </div>
      </button>
    </li>
  );
}

export default function ConversationsList(
  props: ConversationsListProps,
): JSX.Element {
  let rootElement: HTMLElement | undefined;
  let headerElement: HTMLElement | undefined;
  let backButtonElement: HTMLButtonElement | undefined;
  let searchInputElement: HTMLInputElement | undefined;
  const stuck = useStuckScroll(
    () => rootElement ?? null,
    () => headerElement ?? null,
  );

  createEffect(
    () => props.autoFocusBack,
    (autoFocus: boolean | undefined) => {
      if (autoFocus === true) {
        backButtonElement?.focus();
      }
    },
  );

  const normalizedQuery = createMemo<string>(() =>
    props.searchQuery.trim().replace(/^@/, "").trim().toLowerCase(),
  );
  const searchActive = createMemo<boolean>(
    () => normalizedQuery().length > 0,
  );

  const filteredConversations = createMemo<ConversationDTO[]>(() =>
    props.conversations.filter((conversation: ConversationDTO): boolean => {
      const matchesSearch: boolean =
        !searchActive() ||
        conversation.title.toLowerCase().includes(normalizedQuery()) ||
        conversation.lastMessage.toLowerCase().includes(normalizedQuery()) ||
        conversation.handle.toLowerCase().includes(normalizedQuery());
      if (!matchesSearch) {
        return false;
      }
      if (!searchActive() && props.activeTab === "Unread") {
        return conversation.unreadCount > 0 && !conversation.isMuted;
      }
      return true;
    }),
  );

  const filteredPeople = createMemo<MessageUserDTO[]>(() =>
    props.people.filter(
      (person: MessageUserDTO): boolean =>
        person.name.toLowerCase().includes(normalizedQuery()) ||
        person.handle.toLowerCase().includes(normalizedQuery()) ||
        person.headline.toLowerCase().includes(normalizedQuery()) ||
        person.bio.toLowerCase().includes(normalizedQuery()),
    ),
  );

  const showPeople = createMemo<boolean>(
    () =>
      searchActive() &&
      (props.activeTab === SEARCH_TABS[1] || props.activeTab === SEARCH_TABS[0]),
  );
  const showConversations = createMemo<boolean>(
    () =>
      !searchActive() ||
      props.activeTab === SEARCH_TABS[2] ||
      props.activeTab === SEARCH_TABS[0],
  );
  const peopleHasContent = createMemo<boolean>(
    () =>
      props.peopleLoading ||
      props.peopleError !== null ||
      filteredPeople().length > 0,
  );
  const messagesHasContent = createMemo<boolean>(
    () => filteredConversations().length > 0,
  );
  const allEmpty = createMemo<boolean>(
    () => searchActive() && !peopleHasContent() && !messagesHasContent(),
  );
  const pendingPerson = createMemo<MessageUserDTO | undefined>(() =>
    props.people.find(
      (person: MessageUserDTO): boolean =>
        person.id === props.pendingPersonId,
    ),
  );
  const peopleCountLabel = createMemo<string>(() =>
    countLabel(filteredPeople().length, "person found", "people found"),
  );
  const messagesCountLabel = createMemo<string>(() =>
    countLabel(
      filteredConversations().length,
      "conversation found",
      "conversations found",
    ),
  );
  const peopleStatusLabel = createMemo<string>(() => {
    if (props.peopleLoading) {
      return "Searching people";
    }
    if (props.peopleError !== null) {
      return props.peopleError.replace(/\.$/, "");
    }
    return peopleCountLabel();
  });
  const searchStatusText = createMemo<string>(() => {
    if (!searchActive()) {
      return "";
    }
    if (props.pendingPersonId !== null) {
      const name: string = pendingPerson()?.name ?? "the selected person";
      return `Opening conversation with ${name}.`;
    }
    if (props.activeTab === SEARCH_TABS[2]) {
      return `${messagesCountLabel()}.`;
    }
    if (props.activeTab === SEARCH_TABS[1]) {
      if (props.peopleLoading) {
        return "Searching people.";
      }
      if (props.peopleError !== null) {
        return props.peopleError;
      }
      return `${peopleCountLabel()}.`;
    }
    return `${peopleStatusLabel()}, ${messagesCountLabel()}.`;
  });
  const emptySearchMessage = createMemo<string>(() => {
    if (props.activeTab === SEARCH_TABS[1]) {
      return "No people found.";
    }
    if (props.activeTab === SEARCH_TABS[2]) {
      return "No messages found.";
    }
    return "No results found.";
  });
  const defaultEmptyMessage = createMemo<string>(() =>
    props.activeTab === "Unread"
      ? "No unread conversations."
      : "No conversations yet.",
  );

  return (
    <section
      id={style.conversations}
      ref={(element: HTMLElement): void => {
        rootElement = element;
      }}
    >
      <header
        id={style.conversationsHeader}
        ref={(element: HTMLElement): void => {
          headerElement = element;
        }}
        class={{ [style.stuck]: stuck() }}
      >
        <div id={style.titleRow}>
          <Show when={props.onBack}>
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
          </Show>
          <h1 id={style.conversationsTitle}>{props.title}</h1>
          <div id={style.titleActions}>
            <button
              type="button"
              id={style.newConversationButton}
              onClick={(): void => searchInputElement?.focus()}
              aria-label="New conversation"
              title="New conversation"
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
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>
        </div>
        <form
          id={style.searchForm}
          onSubmit={(event): void => event.preventDefault()}
          role="search"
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
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            id={style.searchInput}
            ref={(element: HTMLInputElement): void => {
              searchInputElement = element;
            }}
            type="search"
            placeholder="Search messages, names, or @handles..."
            value={props.searchQuery}
            onInput={(event): void =>
              props.onSearchChange(event.currentTarget.value)
            }
            aria-label="Search messages, names, or handles"
          />
        </form>
        <div id={style.filterTabs} role="group" aria-label="Filter results">
          <For each={props.tabs}>
            {(tab: string) => (
              <button
                type="button"
                aria-pressed={props.activeTab === tab ? "true" : "false"}
                class={
                  props.activeTab === tab ? style.activeTab : style.tabItem
                }
                onClick={(): void => props.onTabChange(tab)}
              >
                {tab}
              </button>
            )}
          </For>
        </div>
      </header>

      <p id={style.searchResultStatus} role="status">
        {searchStatusText()}
      </p>

      <Show when={!searchActive()}>
        <Show
          when={filteredConversations().length > 0}
          fallback={<p id={style.searchEmpty}>{defaultEmptyMessage()}</p>}
        >
          <ul id={style.conversationsList}>
            <For
              each={filteredConversations()}
              keyed={(conversation: ConversationDTO): string =>
                conversation.id
              }
            >
              {(conversation) => (
                <ConversationRow
                  conversation={conversation}
                  activeId={props.activeId}
                  onSelect={props.onSelectConversation}
                />
              )}
            </For>
          </ul>
        </Show>
      </Show>

      <Show when={searchActive()}>
        <Show when={allEmpty()}>
          <p id={style.searchEmpty}>{emptySearchMessage()}</p>
        </Show>
        <Show when={!allEmpty()}>
          <Show
            when={
              showPeople() &&
              (peopleHasContent() || props.activeTab === SEARCH_TABS[1])
            }
          >
            <section
              id={style.searchGroup}
              aria-labelledby={style.peopleHeading}
            >
              <h2 id={style.peopleHeading}>People</h2>
              <Switch>
                <Match when={props.peopleLoading}>
                  <p id={style.searchStatus}>Searching people...</p>
                </Match>
                <Match when={props.peopleError !== null}>
                  <p id={style.searchError}>{props.peopleError}</p>
                </Match>
                <Match when={filteredPeople().length === 0}>
                  <p id={style.searchEmpty}>No people found.</p>
                </Match>
                <Match when={true}>
                  <ul id={style.conversationsList}>
                    <For
                      each={filteredPeople()}
                      keyed={(person: MessageUserDTO): string => person.id}
                    >
                      {(person) => (
                        <PersonRow
                          person={person}
                          pendingPersonId={props.pendingPersonId}
                          onSelect={props.onSelectPerson}
                        />
                      )}
                    </For>
                  </ul>
                </Match>
              </Switch>
            </section>
          </Show>

          <Show
            when={
              showConversations() &&
              (messagesHasContent() || props.activeTab === SEARCH_TABS[2])
            }
          >
            <section
              id={style.searchGroup}
              aria-labelledby={style.messagesHeading}
            >
              <h2 id={style.messagesHeading}>Messages</h2>
              <Show
                when={messagesHasContent()}
                fallback={<p id={style.searchEmpty}>No messages found.</p>}
              >
                <ul id={style.conversationsList}>
                  <For
                    each={filteredConversations()}
                    keyed={(conversation: ConversationDTO): string =>
                      conversation.id
                    }
                  >
                    {(conversation) => (
                      <ConversationRow
                        conversation={conversation}
                        activeId={props.activeId}
                        onSelect={props.onSelectConversation}
                      />
                    )}
                  </For>
                </ul>
              </Show>
            </section>
          </Show>
        </Show>
      </Show>
    </section>
  );
}