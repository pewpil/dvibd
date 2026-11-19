import {
  useEffect,
  useRef,
  type ReactNode,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { ConversationDTO, MessageUserDTO } from "../types/message";
import { SEARCH_TABS } from "../types/message";
import { useStuckScroll } from "../hooks/useStuckScroll";
import style from "../styles/components/ConversationsList.module.css";

interface ConversationsListProps {
  conversations: ConversationDTO[];
  activeId: string | null;
  onSelectConversation: (id: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  activeTab: string;
  onTabChange: (tab: string) => void;
  title: string;
  tabs: string[];
  people: MessageUserDTO[];
  peopleLoading: boolean;
  peopleError: string | null;
  pendingPersonId: string | null;
  onSelectPerson: (person: MessageUserDTO) => void;
  onBack?: () => void;
  backLabel?: string;
  autoFocusBack?: boolean;
}

function presenceClassFor(status: MessageUserDTO["status"]): string {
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

export default function ConversationsList(props: ConversationsListProps): ReactNode {
  const rootRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const backButtonRef = useRef<HTMLButtonElement | null>(null);
  const stuck: boolean = useStuckScroll(rootRef, headerRef);

  useEffect((): void => {
    if (props.autoFocusBack === true) {
      backButtonRef.current?.focus();
    }
  }, [props.autoFocusBack]);

  const normalizedQuery: string = props.searchQuery
    .trim()
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
  const searchActive: boolean = normalizedQuery.length > 0;

  const handleSearchInput = (event: ChangeEvent<HTMLInputElement>): void => {
    props.onSearchChange(event.target.value);
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
  };

  const filteredConversations: ConversationDTO[] = props.conversations.filter(
    (conv: ConversationDTO): boolean => {
      const matchesSearch: boolean =
        !searchActive ||
        conv.title.toLowerCase().includes(normalizedQuery) ||
        conv.lastMessage.toLowerCase().includes(normalizedQuery) ||
        conv.handle.toLowerCase().includes(normalizedQuery);

      if (!matchesSearch) {
        return false;
      }

      if (!searchActive && props.activeTab === "Unread") {
        return conv.unreadCount > 0 && !conv.isMuted;
      }
      return true;
    },
  );

  const filteredPeople: MessageUserDTO[] = props.people.filter(
    (person: MessageUserDTO): boolean =>
      person.name.toLowerCase().includes(normalizedQuery) ||
      person.handle.toLowerCase().includes(normalizedQuery) ||
      person.headline.toLowerCase().includes(normalizedQuery) ||
      person.bio.toLowerCase().includes(normalizedQuery),
  );

  const showPeople: boolean =
    searchActive &&
    (props.activeTab === SEARCH_TABS[1] || props.activeTab === SEARCH_TABS[0]);
  const showConversations: boolean =
    !searchActive ||
    props.activeTab === SEARCH_TABS[2] ||
    props.activeTab === SEARCH_TABS[0];
  const peopleHasContent: boolean =
    props.peopleLoading ||
    props.peopleError !== null ||
    filteredPeople.length > 0;
  const messagesHasContent: boolean = filteredConversations.length > 0;
  const allEmpty: boolean =
    searchActive && !peopleHasContent && !messagesHasContent;
  const anyPending: boolean = props.pendingPersonId !== null;
  const pendingPerson: MessageUserDTO | undefined = props.people.find(
    (person: MessageUserDTO): boolean => person.id === props.pendingPersonId,
  );
  const peopleCountLabel: string = countLabel(
    filteredPeople.length,
    "person found",
    "people found",
  );
  const messagesCountLabel: string = countLabel(
    filteredConversations.length,
    "conversation found",
    "conversations found",
  );
  const peopleStatusLabel: string = props.peopleLoading
    ? "Searching people"
    : props.peopleError !== null
      ? props.peopleError.replace(/\.$/, "")
      : peopleCountLabel;

  const buildSearchStatus = (): string => {
    if (!searchActive) {
      return "";
    }
    if (props.pendingPersonId !== null) {
      const name: string = pendingPerson?.name ?? "the selected person";
      return `Opening conversation with ${name}.`;
    }
    if (props.activeTab === SEARCH_TABS[2]) {
      return `${messagesCountLabel}.`;
    }
    if (props.activeTab === SEARCH_TABS[1]) {
      if (props.peopleLoading) {
        return "Searching people.";
      }
      if (props.peopleError !== null) {
        return props.peopleError;
      }
      return `${peopleCountLabel}.`;
    }
    return `${peopleStatusLabel}, ${messagesCountLabel}.`;
  };

  const searchStatusText: string = buildSearchStatus();

  const renderConversationRow = (conv: ConversationDTO): ReactNode => {
    const isActive: boolean = props.activeId === conv.id;
    const presenceClass: string = presenceClassFor(conv.presenceStatus);

    return (
      <li key={conv.id} id={style.conversationItem}>
        <button
          type="button"
          id={style.conversationButton}
          className={isActive ? style.activeConversation : undefined}
          aria-current={isActive ? "true" : undefined}
          onClick={(): void => props.onSelectConversation(conv.id)}
        >
          <div id={style.avatarContainer}>
            <img
              id={style.avatarImage}
              src={conv.avatar}
              alt=""
              referrerPolicy="no-referrer"
            />
            <span
              id={style.presenceDot}
              className={presenceClass}
              aria-hidden="true"
            />
          </div>
          <div id={style.conversationContent}>
            <div id={style.conversationTopLine}>
              <span id={style.conversationTitle}>{conv.title}</span>
              {conv.type === "direct" && conv.handle.length > 0 ? (
                <span
                  id={style.conversationHandle}
                  title={`@${conv.handle}`}
                >
                  @{conv.handle}
                </span>
              ) : null}
              <time id={style.conversationTimestamp}>{conv.timestamp}</time>
            </div>
            <div id={style.conversationBottomLine}>
              <p id={style.lastMessageSnippet}>{conv.lastMessage}</p>
              {conv.joined ? null : <span id={style.joinBadge}>Join</span>}
              {conv.unreadCount > 0 && !conv.isMuted ? (
                <span id={style.unreadBadge}>{conv.unreadCount}</span>
              ) : null}
            </div>
          </div>
        </button>
      </li>
    );
  };

  const renderPersonRow = (person: MessageUserDTO): ReactNode => {
    const isPending: boolean = props.pendingPersonId === person.id;
    const presenceClass: string = presenceClassFor(person.status);
    const presenceLabel: string = presenceLabelFor(person.status);
    const subtitle: string =
      person.headline.length > 0
        ? person.headline
        : person.bio.length > 0
          ? person.bio
          : "Start a conversation";

    return (
      <li key={person.id} id={style.conversationItem}>
        <button
          type="button"
          id={style.conversationButton}
          aria-label={`Message ${person.name} (@${person.handle}), ${presenceLabel}`}
          aria-busy={isPending ? true : undefined}
          aria-disabled={anyPending ? true : undefined}
          onClick={(): void => props.onSelectPerson(person)}
        >
          <div id={style.avatarContainer}>
            <img
              id={style.avatarImage}
              src={person.avatar}
              alt=""
              referrerPolicy="no-referrer"
            />
            <span
              id={style.presenceDot}
              className={presenceClass}
              aria-hidden="true"
            />
          </div>
          <div id={style.conversationContent}>
            <div id={style.conversationTopLine}>
              <span id={style.conversationTitle}>{person.name}</span>
              <span id={style.personHandle} title={`@${person.handle}`}>
                @{person.handle}
              </span>
            </div>
            <div id={style.conversationBottomLine}>
              <p id={style.lastMessageSnippet}>{subtitle}</p>
            </div>
          </div>
        </button>
      </li>
    );
  };

  const renderPeopleGroup = (): ReactNode => {
    if (props.peopleLoading) {
      return <p id={style.searchStatus}>Searching people...</p>;
    }
    if (props.peopleError !== null) {
      return <p id={style.searchError}>{props.peopleError}</p>;
    }
    if (filteredPeople.length === 0) {
      return <p id={style.searchEmpty}>No people found.</p>;
    }
    return (
      <ul id={style.conversationsList}>
        {filteredPeople.map(renderPersonRow)}
      </ul>
    );
  };

  const renderMessagesGroup = (): ReactNode => {
    if (!messagesHasContent) {
      return <p id={style.searchEmpty}>No messages found.</p>;
    }
    return (
      <ul id={style.conversationsList}>
        {filteredConversations.map(renderConversationRow)}
      </ul>
    );
  };

  const renderEmptySearch = (): ReactNode => {
    let message: string = "No results found.";
    if (props.activeTab === SEARCH_TABS[1]) {
      message = "No people found.";
    } else if (props.activeTab === SEARCH_TABS[2]) {
      message = "No messages found.";
    }
    return <p id={style.searchEmpty}>{message}</p>;
  };

  const renderPeopleSection = (): ReactNode => {
    if (!searchActive || !showPeople) {
      return null;
    }
    if (allEmpty) {
      return null;
    }
    if (!peopleHasContent && props.activeTab !== SEARCH_TABS[1]) {
      return null;
    }
    return (
      <section id={style.searchGroup} aria-labelledby={style.peopleHeading}>
        <h2 id={style.peopleHeading}>People</h2>
        {renderPeopleGroup()}
      </section>
    );
  };

  const renderMessagesSection = (): ReactNode => {
    if (!searchActive || !showConversations) {
      return null;
    }
    if (allEmpty) {
      return null;
    }
    if (!messagesHasContent && props.activeTab !== SEARCH_TABS[2]) {
      return null;
    }
    return (
      <section id={style.searchGroup} aria-labelledby={style.messagesHeading}>
        <h2 id={style.messagesHeading}>Messages</h2>
        {renderMessagesGroup()}
      </section>
    );
  };

  return (
    <section id={style.conversations} ref={rootRef}>
      <header
        id={style.conversationsHeader}
        ref={headerRef}
        className={stuck ? style.stuck : undefined}
      >
        <div id={style.titleRow}>
          {props.onBack ? (
            <button
              type="button"
              id={style.backButton}
              ref={backButtonRef}
              onClick={props.onBack}
              aria-label={props.backLabel ?? "Back"}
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
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </button>
          ) : null}
          <h1 id={style.conversationsTitle}>{props.title}</h1>
          <div id={style.titleActions}>
            <button
              type="button"
              id={style.newConversationButton}
              aria-label="New conversation"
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
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>
        </div>
        <form id={style.searchForm} onSubmit={handleSearchSubmit} role="search">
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
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            id={style.searchInput}
            type="search"
            placeholder="Search messages, names, or @handles..."
            value={props.searchQuery}
            onChange={handleSearchInput}
            aria-label="Search messages, names, or handles"
          />
        </form>
        <div id={style.filterTabs} role="group" aria-label="Filter results">
          {props.tabs.map((tab: string): ReactNode => {
            const isSelected: boolean = props.activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                aria-pressed={isSelected}
                className={isSelected ? style.activeTab : style.tabItem}
                onClick={(): void => props.onTabChange(tab)}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </header>
      <p id={style.searchResultStatus} role="status">
        {searchStatusText}
      </p>
      {searchActive ? null : (
        <ul id={style.conversationsList}>
          {filteredConversations.map(renderConversationRow)}
        </ul>
      )}
      {allEmpty ? renderEmptySearch() : null}
      {renderPeopleSection()}
      {renderMessagesSection()}
    </section>
  );
}
