"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import AppRail from "../components/AppRail";
import MobileBar, { type BottomSection } from "../components/MobileBar";
import ConversationsList from "../components/ConversationsList";
import CommunitiesList from "../components/CommunitiesList";
import AccountPanel from "../components/AccountPanel";
import CurrentConversation from "../components/CurrentConversation";
import ConversationInfo from "../components/ConversationInfo";
import { useMediaQuery } from "../hooks/useMediaQuery";
import infoStyle from "../styles/components/ConversationInfo.module.css";
import {
  createDirectConversation,
  fetchInfo,
  fetchMessages,
  fetchWorkspace,
  joinConversation,
  leaveConversation,
  markRead,
  searchUsers,
  sendMessage,
  setMute,
} from "../lib/chatApi";
import {
  useConversationEvents,
  type ReceiptUpdate,
} from "../hooks/useConversationEvents";
import { SEARCH_TABS } from "../types/message";
import type {
  CommunityDTO,
  ConversationDTO,
  ConversationInfoDTO,
  MessageDTO,
  MessageUserDTO,
  MessagesResponse,
  WorkspaceDTO,
} from "../types/message";
import style from "./page.module.css";

const ACCOUNT_SOURCE: string = "account";
const DIRECT_SOURCE: string = "direct";

type MobileScreen =
  | "direct"
  | "thread"
  | "communities"
  | "channels"
  | "channel-thread"
  | "account";

function bottomSectionFor(screen: MobileScreen): BottomSection {
  if (
    screen === "communities" ||
    screen === "channels" ||
    screen === "channel-thread"
  ) {
    return "communities";
  }
  if (screen === "account") {
    return "account";
  }
  return "conversations";
}

function accountBackLabel(screen: MobileScreen): string {
  if (screen === "thread") {
    return "Back to conversation";
  }
  if (screen === "communities") {
    return "Back to communities";
  }
  if (screen === "channels") {
    return "Back to channels";
  }
  if (screen === "channel-thread") {
    return "Back to channel";
  }
  return "Back to messages";
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message.length > 0) {
    return cause.message;
  }
  return "Something went wrong.";
}

function findConversation(
  workspace: WorkspaceDTO | null,
  id: string | null,
): ConversationDTO | null {
  if (workspace === null || id === null) {
    return null;
  }
  return (
    workspace.conversations.find(
      (conversation: ConversationDTO): boolean => conversation.id === id,
    ) ?? null
  );
}

function conversationsOf(
  workspace: WorkspaceDTO | null,
  source: string,
): ConversationDTO[] {
  if (workspace === null) {
    return [];
  }
  if (source === DIRECT_SOURCE) {
    return workspace.conversations.filter(
      (conversation: ConversationDTO): boolean =>
        conversation.type === "direct",
    );
  }
  return workspace.conversations.filter(
    (conversation: ConversationDTO): boolean =>
      conversation.communityId === source,
  );
}

function pickConversation(
  workspace: WorkspaceDTO | null,
  source: string,
  excludeId?: string,
): string | null {
  const candidates: ConversationDTO[] = conversationsOf(
    workspace,
    source,
  ).filter(
    (conversation: ConversationDTO): boolean => conversation.id !== excludeId,
  );
  if (source === DIRECT_SOURCE) {
    return candidates[0]?.id ?? null;
  }
  const joined: ConversationDTO | undefined = candidates.find(
    (conversation: ConversationDTO): boolean => conversation.joined,
  );
  return joined?.id ?? candidates[0]?.id ?? null;
}

function clearUnread(
  workspace: WorkspaceDTO | null,
  id: string,
): WorkspaceDTO | null {
  if (workspace === null) {
    return null;
  }
  return {
    communities: workspace.communities,
    conversations: workspace.conversations.map(
      (conversation: ConversationDTO): ConversationDTO =>
        conversation.id === id
          ? { ...conversation, unreadCount: 0 }
          : conversation,
    ),
  };
}

function applyMute(
  workspace: WorkspaceDTO | null,
  id: string,
  isMuted: boolean,
): WorkspaceDTO | null {
  if (workspace === null) {
    return null;
  }
  return {
    communities: workspace.communities,
    conversations: workspace.conversations.map(
      (conversation: ConversationDTO): ConversationDTO =>
        conversation.id === id
          ? { ...conversation, isMuted: isMuted }
          : conversation,
    ),
  };
}

export default function MessagePage(): ReactNode {
  const [workspace, setWorkspace] = useState<WorkspaceDTO | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null,
  );
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [info, setInfo] = useState<ConversationInfoDTO | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<string>("All");
  const [people, setPeople] = useState<MessageUserDTO[]>([]);
  const [peopleLoading, setPeopleLoading] = useState<boolean>(false);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [personPending, setPersonPending] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{
    id: string;
    token: number;
  } | null>(null);
  const [openedStatus, setOpenedStatus] = useState<string>("");
  const [infoOpen, setInfoOpen] = useState<boolean>(false);
  const [activeSource, setActiveSource] = useState<string>(DIRECT_SOURCE);
  const [mobileScreen, setMobileScreen] = useState<MobileScreen>("direct");
  const [mobileAccountReturn, setMobileAccountReturn] =
    useState<MobileScreen>("direct");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState<number>(0);
  const [threadRetryKey, setThreadRetryKey] = useState<number>(0);
  const [loadedConversationId, setLoadedConversationId] = useState<string | null>(
    null,
  );
  const wideLayout: boolean = useMediaQuery("(min-width: 60em)");
  const desktopLayout: boolean = useMediaQuery("(min-width: 75em)");
  const tabRefs = useRef<Map<BottomSection, HTMLButtonElement>>(new Map());
  const infoTriggerRef = useRef<HTMLButtonElement | null>(null);

  const accountActive: boolean = activeSource === ACCOUNT_SOURCE;
  const activeConversation: ConversationDTO | null = findConversation(
    workspace,
    activeConversationId,
  );
  const activeJoined: boolean = activeConversation?.joined ?? false;
  const threadLoaded: boolean =
    activeConversationId !== null &&
    loadedConversationId === activeConversationId;
  const lastMessageCreatedAt: string | null =
    messages.length > 0 ? messages[messages.length - 1].createdAt : null;
  const communities: CommunityDTO[] = workspace?.communities ?? [];
  const activeCommunity: CommunityDTO | undefined = communities.find(
    (community: CommunityDTO): boolean => community.id === activeSource,
  );
  const visibleConversations: ConversationDTO[] = conversationsOf(
    workspace,
    activeSource,
  );
  const listTitle: string =
    activeSource === DIRECT_SOURCE
      ? "Messages"
      : (activeCommunity?.name ?? "Channels");
  const searchActive: boolean =
    searchQuery.trim().replace(/^@/, "").trim().length > 0;
  const listTabs: string[] = searchActive ? [...SEARCH_TABS] : ["All", "Unread"];
  const activeListTab: string = listTabs.includes(activeTab) ? activeTab : "All";
  const bottomActive: BottomSection = bottomSectionFor(mobileScreen);
  const accountView: boolean = wideLayout
    ? accountActive
    : mobileScreen === "account";
  const communitiesView: boolean =
    !wideLayout && mobileScreen === "communities";
  const channelsView: boolean = !wideLayout && mobileScreen === "channels";
  const mobileThreadVisible: boolean =
    !wideLayout &&
    (mobileScreen === "thread" || mobileScreen === "channel-thread");
  const threadVisible: boolean = wideLayout || mobileThreadVisible;
  const panelVisible: boolean =
    wideLayout ||
    mobileScreen === "direct" ||
    mobileScreen === "communities" ||
    mobileScreen === "channels" ||
    mobileScreen === "account";
  const conversationVisible: boolean = wideLayout || mobileThreadVisible;
  const infoOverlayOpen: boolean = infoOpen && !desktopLayout;
  const conversationAreaClass: string | undefined =
    `${infoOpen ? style.infoOpen : ""} ${
      conversationVisible ? "" : style.mobileHidden
    }`.trim() || undefined;

  useEffect((): (() => void) => {
    let cancelled: boolean = false;
    setLoading(true);
    setError(null);
    void (async (): Promise<void> => {
      try {
        const next: WorkspaceDTO = await fetchWorkspace();
        if (cancelled) {
          return;
        }
        setWorkspace(next);
        setActiveConversationId(
          (current: string | null): string | null => {
            if (
              current !== null &&
              next.conversations.some(
                (conversation: ConversationDTO): boolean =>
                  conversation.id === current,
              )
            ) {
              return current;
            }
            return pickConversation(next, DIRECT_SOURCE);
          },
        );
      } catch (cause: unknown) {
        if (cancelled) {
          return;
        }
        setError(errorMessage(cause));
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect((): (() => void) => {
    if (!searchActive) {
      setPeople([]);
      setPeopleLoading(false);
      setPeopleError(null);
      return (): void => {};
    }
    setPeople([]);
    setPeopleLoading(true);
    setPeopleError(null);
    const controller: AbortController = new AbortController();
    const timer: ReturnType<typeof setTimeout> = setTimeout((): void => {
      void (async (): Promise<void> => {
        try {
          const users: MessageUserDTO[] = await searchUsers(
            searchQuery.trim(),
            controller.signal,
          );
          if (controller.signal.aborted) {
            return;
          }
          setPeople(users);
        } catch (cause: unknown) {
          if (controller.signal.aborted) {
            return;
          }
          setPeople([]);
          setPeopleError(
            cause instanceof TypeError
              ? "Could not search people. Try again."
              : errorMessage(cause),
          );
        } finally {
          if (!controller.signal.aborted) {
            setPeopleLoading(false);
          }
        }
      })();
    }, 250);
    return (): void => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchActive, searchQuery]);

  useEffect((): (() => void) => {
    const id: string | null = activeConversationId;
    setLoadedConversationId(null);
    setFocusRequest(
      (current: { id: string; token: number } | null): {
        id: string;
        token: number;
      } | null => (current !== null && current.id === id ? current : null),
    );
    if (id === null || !activeJoined || !threadVisible) {
      setMessages([]);
      setInfo(null);
      if (!threadVisible) {
        setFocusRequest(null);
      }
      return (): void => {};
    }
    setMessages([]);
    setInfo(null);
    let cancelled: boolean = false;
    void (async (): Promise<void> => {
      try {
        const infoRequest: Promise<ConversationInfoDTO | null> = fetchInfo(
          id,
        ).catch((): null => null);
        const [thread, details]: [MessagesResponse, ConversationInfoDTO | null] =
          await Promise.all([fetchMessages(id), infoRequest]);
        if (cancelled) {
          return;
        }
        setMessages(thread.messages);
        setInfo(details);
        setLoadedConversationId(id);
        await markRead(id).catch((): void => undefined);
        if (cancelled) {
          return;
        }
        setWorkspace(
          (current: WorkspaceDTO | null): WorkspaceDTO | null =>
            clearUnread(current, id),
        );
      } catch (cause: unknown) {
        if (cancelled) {
          return;
        }
        setError(errorMessage(cause));
        setMessages([]);
        setInfo(null);
        setFocusRequest(
          (current: { id: string; token: number } | null): {
            id: string;
            token: number;
          } | null => (current !== null && current.id === id ? null : current),
        );
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, [activeConversationId, activeJoined, threadVisible, threadRetryKey]);

  const refreshWorkspace = async (): Promise<void> => {
    const next: WorkspaceDTO | null = await fetchWorkspace().catch(
      (): null => null,
    );
    if (next !== null) {
      setWorkspace(next);
    }
  };

  const handleSelectConversation = async (id: string): Promise<void> => {
    setError(null);
    const conversation: ConversationDTO | null = findConversation(workspace, id);
    if (conversation === null) {
      return;
    }
    if (conversation.type === "channel" && !conversation.joined) {
      try {
        await joinConversation(id);
        const next: WorkspaceDTO = await fetchWorkspace();
        setWorkspace(next);
      } catch (cause: unknown) {
        setError(errorMessage(cause));
        return;
      }
    }
    setActiveConversationId(id);
    if (!wideLayout) {
      if (conversation.type === "direct") {
        setActiveSource(DIRECT_SOURCE);
        setMobileScreen("thread");
      } else {
        setActiveSource(conversation.communityId ?? activeSource);
        setMobileScreen("channel-thread");
      }
    }
  };

  const handleSearchChange = (query: string): void => {
    const wasActive: boolean =
      searchQuery.trim().replace(/^@/, "").trim().length > 0;
    const willBeActive: boolean =
      query.trim().replace(/^@/, "").trim().length > 0;
    setSearchQuery(query);
    if (wasActive !== willBeActive) {
      setActiveTab(SEARCH_TABS[0]);
    }
  };

  const handleSelectPerson = async (person: MessageUserDTO): Promise<void> => {
    if (personPending !== null) {
      return;
    }
    setPersonPending(person.id);
    setPeopleError(null);
    try {
      const conversationId: string = await createDirectConversation(
        person.handle,
      );
      const next: WorkspaceDTO = await fetchWorkspace();
      setWorkspace(next);
      setActiveSource(DIRECT_SOURCE);
      setActiveTab("All");
      setSearchQuery("");
      setActiveConversationId(conversationId);
      setInfoOpen(false);
      setOpenedStatus(
        `Conversation with ${person.name} (@${person.handle}) opened.`,
      );
      if (!wideLayout) {
        setMobileScreen("thread");
      }
      setFocusRequest({ id: conversationId, token: Date.now() });
    } catch (cause: unknown) {
      setPeopleError(errorMessage(cause));
    } finally {
      setPersonPending(null);
    }
  };

  const handleSendMessage = async (
    text: string,
    uploadIds: string[],
  ): Promise<boolean> => {
    const id: string | null = activeConversationId;
    if (id === null) {
      return false;
    }
    let created: MessageDTO;
    try {
      created = await sendMessage(id, text, uploadIds);
    } catch {
      return false;
    }
    setMessages((current: MessageDTO[]): MessageDTO[] =>
      current.some((message: MessageDTO): boolean => message.id === created.id)
        ? current
        : [...current, created],
    );
    await refreshWorkspace();
    return true;
  };

  const handleIncomingMessage = (message: MessageDTO): void => {
    const id: string | null = activeConversationId;
    if (id === null) {
      return;
    }
    setMessages((current: MessageDTO[]): MessageDTO[] =>
      current.some(
        (existing: MessageDTO): boolean => existing.id === message.id,
      )
        ? current
        : [...current, message],
    );
    if (message.isOutgoing) {
      void refreshWorkspace();
      return;
    }
    setWorkspace(
      (current: WorkspaceDTO | null): WorkspaceDTO | null =>
        clearUnread(current, id),
    );
    void (async (): Promise<void> => {
      await markRead(id).catch((): void => undefined);
      await refreshWorkspace();
    })();
  };

  const handleReceipt = (receipt: ReceiptUpdate): void => {
    setMessages((current: MessageDTO[]): MessageDTO[] =>
      current.map(
        (message: MessageDTO): MessageDTO =>
          message.id === receipt.messageId
            ? { ...message, status: receipt.status }
            : message,
      ),
    );
  };

  useConversationEvents({
    conversationId: activeConversationId,
    enabled: threadVisible && threadLoaded && activeJoined && !accountActive,
    after: lastMessageCreatedAt,
    onMessage: handleIncomingMessage,
    onReceipt: handleReceipt,
  });

  const handleToggleMute = async (): Promise<void> => {
    const conversation: ConversationDTO | null = activeConversation;
    if (conversation === null) {
      return;
    }
    const nextMuted: boolean = !conversation.isMuted;
    try {
      await setMute(conversation.id, nextMuted);
    } catch (cause: unknown) {
      setError(errorMessage(cause));
      return;
    }
    setWorkspace(
      (current: WorkspaceDTO | null): WorkspaceDTO | null =>
        applyMute(current, conversation.id, nextMuted),
    );
  };

  const handleLeaveChannel = async (): Promise<void> => {
    const conversation: ConversationDTO | null = activeConversation;
    if (conversation === null || conversation.type !== "channel") {
      return;
    }
    try {
      await leaveConversation(conversation.id);
    } catch (cause: unknown) {
      setError(errorMessage(cause));
      return;
    }
    setInfoOpen(false);
    let next: WorkspaceDTO;
    try {
      next = await fetchWorkspace();
    } catch (cause: unknown) {
      setError(errorMessage(cause));
      return;
    }
    setWorkspace(next);
    const nextId: string | null = pickConversation(
      next,
      activeSource,
      conversation.id,
    );
    setActiveConversationId(nextId);
    if (!wideLayout) {
      setMobileScreen("channels");
    }
  };

  const handleRetry = (): void => {
    setReloadKey((current: number): number => current + 1);
    setThreadRetryKey((current: number): number => current + 1);
  };

  const handleToggleInfo = (): void => {
    setInfoOpen((current: boolean): boolean => !current);
  };

  const restoreInfoTriggerFocus = useCallback((): void => {
    window.setTimeout((): void => {
      infoTriggerRef.current?.focus();
    }, 0);
  }, []);

  const handleCloseInfo = useCallback((): void => {
    setInfoOpen(false);
    restoreInfoTriggerFocus();
  }, [restoreInfoTriggerFocus]);

  const focusTab = useCallback((section: BottomSection): void => {
    tabRefs.current.get(section)?.focus();
  }, []);

  const registerTab = useCallback(
    (section: BottomSection, element: HTMLButtonElement | null): void => {
      if (element === null) {
        tabRefs.current.delete(section);
      } else {
        tabRefs.current.set(section, element);
      }
    },
    [],
  );

  const handleFocusHandled = useCallback((): void => {
    setFocusRequest(null);
  }, []);

  const handleMobileConversations = (): void => {
    setActiveSource(DIRECT_SOURCE);
    setMobileScreen("direct");
    setSearchQuery("");
    setActiveTab("All");
    setInfoOpen(false);
    if (activeConversation === null || activeConversation.type !== "direct") {
      setActiveConversationId(pickConversation(workspace, DIRECT_SOURCE));
    }
  };

  const handleMobileCommunities = (): void => {
    setMobileScreen("communities");
    setSearchQuery("");
    setActiveTab("All");
    setInfoOpen(false);
  };

  const handleMobileAccount = (): void => {
    if (mobileScreen === "account") {
      return;
    }
    setMobileAccountReturn(mobileScreen);
    setMobileScreen("account");
    setInfoOpen(false);
  };

  const handleMobileSelectCommunity = (id: string): void => {
    setError(null);
    setActiveSource(id);
    setMobileScreen("channels");
    setSearchQuery("");
    setActiveTab("All");
    setInfoOpen(false);
  };

  const handleMobileThreadBack = (): void => {
    setInfoOpen(false);
    if (mobileScreen === "channel-thread") {
      setMobileScreen("channels");
      focusTab("communities");
      return;
    }
    if (mobileScreen === "thread") {
      setMobileScreen("direct");
      focusTab("conversations");
      return;
    }
    if (activeConversation !== null && activeConversation.type === "channel") {
      setMobileScreen("channels");
      focusTab("communities");
      return;
    }
    setMobileScreen("direct");
    focusTab("conversations");
  };

  const handleMobileChannelsBack = (): void => {
    setMobileScreen("communities");
    setSearchQuery("");
    setInfoOpen(false);
    focusTab("communities");
  };

  const handleMobileAccountBack = (): void => {
    setMobileScreen(mobileAccountReturn);
    setInfoOpen(false);
    focusTab(bottomSectionFor(mobileAccountReturn));
  };

  const handleSelectSource = (source: string): void => {
    if (activeSource !== source) {
      setError(null);
      setActiveSource(source);
      setActiveTab("All");
      setInfoOpen(false);
      if (source !== ACCOUNT_SOURCE) {
        setActiveConversationId(
          (current: string | null): string | null => {
            if (
              current !== null &&
              conversationsOf(workspace, source).some(
                (conversation: ConversationDTO): boolean =>
                  conversation.id === current,
              )
            ) {
              return current;
            }
            return pickConversation(workspace, source);
          },
        );
      }
    }
    if (source === ACCOUNT_SOURCE) {
      setMobileAccountReturn(
        (current: MobileScreen): MobileScreen =>
          mobileScreen === "account" ? current : mobileScreen,
      );
      setMobileScreen("account");
      return;
    }
    if (source === DIRECT_SOURCE) {
      setMobileScreen("direct");
      return;
    }
    setMobileScreen("channels");
  };

  const handleSelectAccount = (): void => {
    handleSelectSource(ACCOUNT_SOURCE);
  };

  const handleSelectDirect = (): void => {
    handleSelectSource(DIRECT_SOURCE);
  };

  const handleSelectCommunity = (id: string): void => {
    handleSelectSource(id);
  };

  useEffect((): (() => void) => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }
      if (infoOpen) {
        handleCloseInfo();
        return;
      }
      if (wideLayout) {
        return;
      }
      if (mobileScreen === "account") {
        handleMobileAccountBack();
        return;
      }
      if (mobileScreen === "thread" || mobileScreen === "channel-thread") {
        handleMobileThreadBack();
        return;
      }
      if (mobileScreen === "channels") {
        handleMobileChannelsBack();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return (): void => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    infoOpen,
    wideLayout,
    mobileScreen,
    mobileAccountReturn,
    activeConversation,
    focusTab,
    handleCloseInfo,
  ]);

  const renderConversationArea = (): ReactNode => {
    if (accountActive && wideLayout) {
      return null;
    }
    if (loading) {
      return (
        <section id={style.statePanel}>
          <p id={style.stateText}>Loading conversations...</p>
        </section>
      );
    }
    if (error !== null && workspace === null) {
      return null;
    }
    if (error !== null) {
      return (
        <section id={style.statePanel} role="alert">
          <p id={style.stateText}>{error}</p>
          <button type="button" id={style.stateAction} onClick={handleRetry}>
            Try again
          </button>
        </section>
      );
    }
    if (activeConversation === null) {
      return (
        <section id={style.statePanel}>
          <p id={style.stateText}>No conversation selected.</p>
          <p id={style.stateHint}>
            Choose a conversation from the list to start reading.
          </p>
        </section>
      );
    }
    if (!activeConversation.joined) {
      const channelId: string = activeConversation.id;
      return (
        <section id={style.statePanel}>
          <p id={style.stateText}>
            {activeConversation.title} is not joined yet.
          </p>
          <p id={style.stateHint}>
            Join the channel to read its messages and take part.
          </p>
          <button
            type="button"
            id={style.stateAction}
            onClick={(): void => {
              void handleSelectConversation(channelId);
            }}
          >
            Join channel
          </button>
        </section>
      );
    }
    return (
      <CurrentConversation
        conversation={activeConversation}
        messages={messages}
        loaded={threadLoaded}
        visible={threadVisible}
        focusRequest={
          focusRequest !== null && focusRequest.id === activeConversation.id
            ? focusRequest.token
            : null
        }
        onFocusHandled={handleFocusHandled}
        onSendMessage={handleSendMessage}
        onToggleInfo={handleToggleInfo}
        infoOpen={infoOpen}
        threadInert={infoOverlayOpen}
        infoPanelId={infoStyle.information}
        infoTriggerRef={infoTriggerRef}
        onBack={mobileThreadVisible ? handleMobileThreadBack : undefined}
        backLabel={
          activeConversation.type === "channel"
            ? "Back to channels"
            : "Back to messages"
        }
        autoFocusBack={mobileThreadVisible}
      />
    );
  };

  const renderInfo = (): ReactNode => {
    if (
      !infoOpen ||
      accountActive ||
      activeConversation === null ||
      info === null
    ) {
      return null;
    }
    return (
      <ConversationInfo
        conversation={activeConversation}
        participants={info.participants}
        sharedFiles={info.sharedFiles}
        sharedLinks={info.sharedLinks}
        directParticipant={info.directParticipant}
        muted={activeConversation.isMuted}
        onToggleMute={(): void => {
          void handleToggleMute();
        }}
        onLeave={
          activeConversation.type === "channel"
            ? (): void => {
                void handleLeaveChannel();
              }
            : undefined
        }
        onClose={handleCloseInfo}
        overlay={!desktopLayout}
      />
    );
  };

  const renderPanel = (): ReactNode => {
    if (accountView) {
      const accountMobile: boolean =
        !wideLayout && mobileScreen === "account";
      return (
        <AccountPanel
          onBack={accountMobile ? handleMobileAccountBack : undefined}
          backLabel={accountBackLabel(mobileAccountReturn)}
          autoFocusBack={accountMobile}
        />
      );
    }
    if (workspace === null) {
      if (error !== null) {
        return (
          <section id={style.panelStatePanel} role="alert">
            <p>{error}</p>
            <button type="button" onClick={handleRetry}>
              Try again
            </button>
          </section>
        );
      }
      return (
        <section id={style.panelStatePanel}>
          <p role="status">Loading conversations...</p>
        </section>
      );
    }
    if (communitiesView) {
      return (
        <CommunitiesList
          communities={communities}
          activeCommunityId={activeCommunity?.id ?? null}
          onSelectCommunity={handleMobileSelectCommunity}
        />
      );
    }
    return (
      <ConversationsList
        conversations={visibleConversations}
        activeId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        activeTab={activeListTab}
        onTabChange={setActiveTab}
        title={listTitle}
        tabs={listTabs}
        people={people}
        peopleLoading={peopleLoading}
        peopleError={peopleError}
        pendingPersonId={personPending}
        onSelectPerson={handleSelectPerson}
        onBack={channelsView ? handleMobileChannelsBack : undefined}
        backLabel="Back to communities"
        autoFocusBack={channelsView}
      />
    );
  };

  return (
    <main id={style.messageLayout}>
      <p id={style.announcer} role="status">
        {openedStatus}
      </p>
      <AppRail
        communities={communities}
        activeSource={activeSource}
        panelExpanded={true}
        panelId={style.panelRegion}
        onSelectAccount={handleSelectAccount}
        onSelectDirect={handleSelectDirect}
        onSelectCommunity={handleSelectCommunity}
      />
      <div
        id={style.panelRegion}
        className={panelVisible ? undefined : style.mobileHidden}
      >
        {renderPanel()}
      </div>
      <div
        id={style.conversationArea}
        className={conversationAreaClass}
      >
        {renderConversationArea()}
        {renderInfo()}
      </div>
      <MobileBar
        active={bottomActive}
        onSelectConversations={handleMobileConversations}
        onSelectCommunities={handleMobileCommunities}
        onSelectAccount={handleMobileAccount}
        onRegisterTab={registerTab}
      />
    </main>
  );
}
