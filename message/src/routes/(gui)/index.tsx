import { Title } from "@solidjs/meta";
import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import AppRail from "../../components/AppRail";
import MobileBar, { type BottomSection } from "../../components/MobileBar";
import ConversationsList from "../../components/ConversationsList";
import CommunitiesList from "../../components/CommunitiesList";
import AccountPanel from "../../components/AccountPanel";
import CurrentConversation from "../../components/CurrentConversation";
import ConversationInfo from "../../components/ConversationInfo";
import { useAuth } from "../../contexts/AuthContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import {
  useConversationEvents,
  type ReceiptUpdate,
} from "../../hooks/useConversationEvents";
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
} from "../../lib/chatApi";
import type {
  CommunityDTO,
  ConversationDTO,
  ConversationInfoDTO,
  MessageDTO,
  MessageUserDTO,
  MessagesResponse,
  WorkspaceDTO,
} from "../../types/message";
import { SEARCH_TABS } from "../../types/message";
import infoStyle from "../../styles/components/ConversationInfo.module.css";
import style from "../../styles/pages/(gui)/index.module.css";
import type { JSX } from "@solidjs/web";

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
    (conversation: ConversationDTO): boolean =>
      conversation.id !== excludeId,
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

function applyConversation(
  workspace: WorkspaceDTO | null,
  updated: ConversationDTO,
): WorkspaceDTO | null {
  if (workspace === null) {
    return null;
  }
  return {
    communities: workspace.communities,
    conversations: workspace.conversations.map(
      (conversation: ConversationDTO): ConversationDTO =>
        conversation.id === updated.id ? updated : conversation,
    ),
  };
}

export default function MessageWorkspace(): JSX.Element {
  const auth = useAuth();
  const [workspace, setWorkspace] = createSignal<WorkspaceDTO | null>(null);
  const [activeConversationId, setActiveConversationId] = createSignal<
    string | null
  >(null);
  const [messages, setMessages] = createSignal<MessageDTO[]>([]);
  const [info, setInfo] = createSignal<ConversationInfoDTO | null>(null);
  const [searchQuery, setSearchQuery] = createSignal<string>("");
  const [activeTab, setActiveTab] = createSignal<string>("All");
  const [people, setPeople] = createSignal<MessageUserDTO[]>([]);
  const [peopleLoading, setPeopleLoading] = createSignal<boolean>(false);
  const [peopleError, setPeopleError] = createSignal<string | null>(null);
  const [personPending, setPersonPending] = createSignal<string | null>(null);
  const [focusRequest, setFocusRequest] = createSignal<{
    id: string;
    token: number;
  } | null>(null);
  const [openedStatus, setOpenedStatus] = createSignal<string>("");
  const [infoOpen, setInfoOpen] = createSignal<boolean>(false);
  const [activeSource, setActiveSource] = createSignal<string>(DIRECT_SOURCE);
  const [mobileScreen, setMobileScreen] =
    createSignal<MobileScreen>("direct");
  const [mobileAccountReturn, setMobileAccountReturn] =
    createSignal<MobileScreen>("direct");
  const [loading, setLoading] = createSignal<boolean>(true);
  const [error, setError] = createSignal<string | null>(null);
  const [threadRetryKey, setThreadRetryKey] = createSignal<number>(0);
  const [loadedConversationId, setLoadedConversationId] = createSignal<
    string | null
  >(null);

  const wideLayout = useMediaQuery("(min-width: 60em)");
  const desktopLayout = useMediaQuery("(min-width: 75em)");
  const tabRefs: Map<BottomSection, HTMLButtonElement> = new Map<
    BottomSection,
    HTMLButtonElement
  >();
  let infoTriggerElement: HTMLButtonElement | undefined;
  let searchTimer: number | undefined;
  let searchController: AbortController | undefined;
  let workspaceRequest: number = 0;

  const accountActive = createMemo<boolean>(
    () => activeSource() === ACCOUNT_SOURCE,
  );
  const activeConversation = createMemo<ConversationDTO | null>(() =>
    findConversation(workspace(), activeConversationId()),
  );
  const activeJoined = createMemo<boolean>(
    () => activeConversation()?.joined ?? false,
  );
  const threadLoaded = createMemo<boolean>(
    () =>
      activeConversationId() !== null &&
      loadedConversationId() === activeConversationId(),
  );
  const communities = createMemo<CommunityDTO[]>(
    () => workspace()?.communities ?? [],
  );
  const activeCommunity = createMemo<CommunityDTO | undefined>(() =>
    communities().find(
      (community: CommunityDTO): boolean =>
        community.id === activeSource(),
    ),
  );
  const visibleConversations = createMemo<ConversationDTO[]>(() =>
    conversationsOf(workspace(), activeSource()),
  );
  const listTitle = createMemo<string>(() =>
    activeSource() === DIRECT_SOURCE
      ? "Messages"
      : activeCommunity()?.name ?? "Channels",
  );
  const searchActive = createMemo<boolean>(
    () => searchQuery().trim().replace(/^@/, "").trim().length > 0,
  );
  const listTabs = createMemo<string[]>(() =>
    searchActive() ? [...SEARCH_TABS] : ["All", "Unread"],
  );
  const activeListTab = createMemo<string>(() =>
    listTabs().includes(activeTab()) ? activeTab() : "All",
  );
  const bottomActive = createMemo<BottomSection>(() =>
    bottomSectionFor(mobileScreen()),
  );
  const accountView = createMemo<boolean>(() =>
    wideLayout() ? accountActive() : mobileScreen() === "account",
  );
  const communitiesView = createMemo<boolean>(
    () => !wideLayout() && mobileScreen() === "communities",
  );
  const channelsView = createMemo<boolean>(
    () => !wideLayout() && mobileScreen() === "channels",
  );
  const mobileThreadVisible = createMemo<boolean>(
    () =>
      !wideLayout() &&
      (mobileScreen() === "thread" || mobileScreen() === "channel-thread"),
  );
  const threadVisible = createMemo<boolean>(
    () => wideLayout() || mobileThreadVisible(),
  );
  const panelVisible = createMemo<boolean>(
    () =>
      wideLayout() ||
      mobileScreen() === "direct" ||
      mobileScreen() === "communities" ||
      mobileScreen() === "channels" ||
      mobileScreen() === "account",
  );
  const conversationVisible = createMemo<boolean>(
    () => wideLayout() || mobileThreadVisible(),
  );
  const infoOverlayOpen = createMemo<boolean>(
    () => infoOpen() && !desktopLayout(),
  );
  const accountBackLabelValue = createMemo<string>(() =>
    accountBackLabel(mobileAccountReturn()),
  );
  const activeFocusToken = createMemo<number | null>(() => {
    const request: { id: string; token: number } | null = focusRequest();
    const conversation: ConversationDTO | null = activeConversation();
    if (request === null || conversation === null) {
      return null;
    }
    return request.id === conversation.id ? request.token : null;
  });

  const loadWorkspace = async (): Promise<void> => {
    workspaceRequest += 1;
    const request: number = workspaceRequest;
    setLoading(true);
    setError(null);
    try {
      const next: WorkspaceDTO = await fetchWorkspace();
      if (request !== workspaceRequest) {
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
          const source: string =
            activeSource() === ACCOUNT_SOURCE
              ? DIRECT_SOURCE
              : activeSource();
          return pickConversation(next, source);
        },
      );
    } catch (cause: unknown) {
      if (request !== workspaceRequest) {
        return;
      }
      setError(errorMessage(cause));
    } finally {
      if (request === workspaceRequest) {
        setLoading(false);
      }
    }
  };

  createEffect(
    () => auth.loggedIn(),
    (loggedIn: boolean | undefined) => {
      if (loggedIn === undefined) {
        return;
      }
      if (!loggedIn) {
        workspaceRequest += 1;
        setWorkspace(null);
        setMessages([]);
        setInfo(null);
        setActiveConversationId(null);
        setLoadedConversationId(null);
        setLoading(false);
        setError(null);
        setPeople([]);
        setPeopleError(null);
        setPeopleLoading(false);
        setPersonPending(null);
        setInfoOpen(false);
        return;
      }
      void loadWorkspace();
    },
  );

  createEffect(
    () => ({
      id: activeConversationId(),
      joined: activeJoined(),
      visible: threadVisible(),
      retry: threadRetryKey(),
    }),
    (state: {
      id: string | null;
      joined: boolean;
      visible: boolean;
      retry: number;
    }) => {
      const id: string | null = state.id;
      if (id === null || !state.joined || !state.visible) {
        return;
      }
      let cancelled: boolean = false;
      void (async (): Promise<void> => {
        try {
          const infoRequest: Promise<ConversationInfoDTO | null> = fetchInfo(
            id,
          ).catch((): null => null);
          const result: [MessagesResponse, ConversationInfoDTO | null] =
            await Promise.all([fetchMessages(id), infoRequest]);
          if (cancelled) {
            return;
          }
          setMessages(result[0].messages);
          setInfo(result[1]);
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
          setLoadedConversationId(null);
        }
      })();
      return (): void => {
        cancelled = true;
      };
    },
  );

  const refreshWorkspace = async (): Promise<void> => {
    const next: WorkspaceDTO | null = await fetchWorkspace().catch(
      (): null => null,
    );
    if (next !== null) {
      setWorkspace(next);
    }
  };

  const lastMessageCreatedAt = createMemo<string | null>(() => {
    const list: MessageDTO[] = messages();
    return list.length > 0 ? list[list.length - 1].createdAt : null;
  });

  const handleIncomingMessage = (message: MessageDTO): void => {
    const id: string | null = activeConversationId();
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
    conversationId: () => activeConversationId(),
    enabled: () =>
      auth.loggedIn() === true &&
      threadVisible() &&
      threadLoaded() &&
      activeJoined() &&
      !accountActive(),
    after: () => lastMessageCreatedAt(),
    onMessage: handleIncomingMessage,
    onReceipt: handleReceipt,
  });

  const handleSelectConversation = async (id: string): Promise<void> => {
    setError(null);
    const conversation: ConversationDTO | null = findConversation(
      workspace(),
      id,
    );
    if (conversation === null) {
      return;
    }
    if (conversation.type === "channel" && !conversation.joined) {
      try {
        const updated: ConversationDTO = await joinConversation(id);
        setWorkspace(
          (current: WorkspaceDTO | null): WorkspaceDTO | null =>
            applyConversation(current, updated),
        );
        await refreshWorkspace();
      } catch (cause: unknown) {
        setError(errorMessage(cause));
        return;
      }
    }
    setActiveConversationId(id);
    if (!wideLayout()) {
      if (conversation.type === "direct") {
        setActiveSource(DIRECT_SOURCE);
        setMobileScreen("thread");
      } else {
        setActiveSource(conversation.communityId ?? activeSource());
        setMobileScreen("channel-thread");
      }
    }
  };

  const cancelSearch = (): void => {
    if (searchTimer !== undefined) {
      window.clearTimeout(searchTimer);
      searchTimer = undefined;
    }
    searchController?.abort();
    searchController = undefined;
  };

  const clearSearch = (): void => {
    cancelSearch();
    setSearchQuery("");
    setPeople([]);
    setPeopleLoading(false);
    setPeopleError(null);
  };

  const handleSearchChange = (query: string): void => {
    const wasActive: boolean =
      searchQuery().trim().replace(/^@/, "").trim().length > 0;
    const willBeActive: boolean =
      query.trim().replace(/^@/, "").trim().length > 0;
    setSearchQuery(query);
    if (wasActive !== willBeActive) {
      setActiveTab(SEARCH_TABS[0]);
    }
    cancelSearch();
    if (!willBeActive) {
      setPeople([]);
      setPeopleLoading(false);
      setPeopleError(null);
      return;
    }
    setPeople([]);
    setPeopleLoading(true);
    setPeopleError(null);
    const controller: AbortController = new AbortController();
    searchController = controller;
    searchTimer = window.setTimeout((): void => {
      searchTimer = undefined;
      void (async (): Promise<void> => {
        try {
          const users: MessageUserDTO[] = await searchUsers(
            query.trim(),
            controller.signal,
          );
          if (!controller.signal.aborted) {
            setPeople(users);
            setPeopleLoading(false);
          }
        } catch (cause: unknown) {
          if (!controller.signal.aborted) {
            setPeople([]);
            setPeopleLoading(false);
            setPeopleError(
              cause instanceof TypeError
                ? "Could not search people. Try again."
                : errorMessage(cause),
            );
          }
        }
      })();
    }, 250);
  };

  const handleSelectPerson = async (
    person: MessageUserDTO,
  ): Promise<void> => {
    if (personPending() !== null) {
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
      clearSearch();
      setActiveConversationId(conversationId);
      setInfoOpen(false);
      setOpenedStatus(
        `Conversation with ${person.name} (@${person.handle}) opened.`,
      );
      if (!wideLayout()) {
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
    const id: string | null = activeConversationId();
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

  const handleToggleMute = async (): Promise<void> => {
    const conversation: ConversationDTO | null = activeConversation();
    if (conversation === null) {
      return;
    }
    const nextMuted: boolean = !conversation.isMuted;
    setWorkspace(
      (current: WorkspaceDTO | null): WorkspaceDTO | null =>
        applyMute(current, conversation.id, nextMuted),
    );
    try {
      await setMute(conversation.id, nextMuted);
    } catch (cause: unknown) {
      setWorkspace(
        (current: WorkspaceDTO | null): WorkspaceDTO | null =>
          applyMute(current, conversation.id, conversation.isMuted),
      );
      setError(errorMessage(cause));
      return;
    }
    await refreshWorkspace();
  };

  const handleLeaveChannel = async (): Promise<void> => {
    const conversation: ConversationDTO | null = activeConversation();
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
      activeSource(),
      conversation.id,
    );
    setActiveConversationId(nextId);
    if (!wideLayout()) {
      setMobileScreen("channels");
    }
  };

  const handleRetry = (): void => {
    void loadWorkspace();
    setThreadRetryKey((current: number): number => current + 1);
  };

  const handleToggleInfo = (): void => {
    setInfoOpen((current: boolean): boolean => !current);
  };

  const handleCloseInfo = (): void => {
    setInfoOpen(false);
    window.setTimeout((): void => {
      infoTriggerElement?.focus();
    }, 0);
  };

  const focusTab = (section: BottomSection): void => {
    tabRefs.get(section)?.focus();
  };

  const registerTab = (
    section: BottomSection,
    element: HTMLButtonElement,
  ): void => {
    tabRefs.set(section, element);
  };

  const handleMobileConversations = (): void => {
    setActiveSource(DIRECT_SOURCE);
    setMobileScreen("direct");
    clearSearch();
    setActiveTab("All");
    setInfoOpen(false);
    if (
      activeConversation() === null ||
      activeConversation()?.type !== "direct"
    ) {
      setActiveConversationId(pickConversation(workspace(), DIRECT_SOURCE));
    }
  };

  const handleMobileCommunities = (): void => {
    setMobileScreen("communities");
    clearSearch();
    setActiveTab("All");
    setInfoOpen(false);
  };

  const handleMobileAccount = (): void => {
    if (mobileScreen() === "account") {
      return;
    }
    setMobileAccountReturn(mobileScreen());
    setMobileScreen("account");
    setInfoOpen(false);
  };

  const handleMobileSelectCommunity = (id: string): void => {
    setError(null);
    setActiveSource(id);
    setMobileScreen("channels");
    clearSearch();
    setActiveTab("All");
    setInfoOpen(false);
  };

  const handleMobileThreadBack = (): void => {
    setInfoOpen(false);
    if (mobileScreen() === "channel-thread") {
      setMobileScreen("channels");
      focusTab("communities");
      return;
    }
    if (mobileScreen() === "thread") {
      setMobileScreen("direct");
      focusTab("conversations");
      return;
    }
    if (activeConversation()?.type === "channel") {
      setMobileScreen("channels");
      focusTab("communities");
      return;
    }
    setMobileScreen("direct");
    focusTab("conversations");
  };

  const handleMobileChannelsBack = (): void => {
    setMobileScreen("communities");
    clearSearch();
    setInfoOpen(false);
    focusTab("communities");
  };

  const handleMobileAccountBack = (): void => {
    const target: MobileScreen = mobileAccountReturn();
    setMobileScreen(target);
    setInfoOpen(false);
    focusTab(bottomSectionFor(target));
  };

  const handleSelectSource = (source: string): void => {
    if (activeSource() !== source) {
      setError(null);
      setActiveSource(source);
      setActiveTab("All");
      setInfoOpen(false);
      if (source !== ACCOUNT_SOURCE) {
        setActiveConversationId(
          (current: string | null): string | null => {
            if (
              current !== null &&
              conversationsOf(workspace(), source).some(
                (conversation: ConversationDTO): boolean =>
                  conversation.id === current,
              )
            ) {
              return current;
            }
            return pickConversation(workspace(), source);
          },
        );
      }
    }
    if (source === ACCOUNT_SOURCE) {
      setMobileAccountReturn(
        (current: MobileScreen): MobileScreen =>
          mobileScreen() === "account" ? current : mobileScreen(),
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

  onSettled(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }
      if (infoOpen()) {
        handleCloseInfo();
        return;
      }
      if (wideLayout()) {
        return;
      }
      if (mobileScreen() === "account") {
        handleMobileAccountBack();
        return;
      }
      if (
        mobileScreen() === "thread" ||
        mobileScreen() === "channel-thread"
      ) {
        handleMobileThreadBack();
        return;
      }
      if (mobileScreen() === "channels") {
        handleMobileChannelsBack();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return (): void => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  });

  onSettled(() => {
    return (): void => {
      cancelSearch();
    };
  });

  return (
    <main
      id={auth.loggedIn() === true ? style.messageLayout : style.sessionGate}
    >
      <Title>Message</Title>
      <Switch>
        <Match when={auth.loggedIn() === undefined}>
          <section id={style.sessionGatePanel} aria-busy="true">
            <p id={style.sessionGateText} role="status">
              Loading your session.
            </p>
          </section>
        </Match>
        <Match when={auth.loggedIn() === false}>
          <section id={style.sessionGatePanel}>
            <h1 id={style.sessionGateTitle}>You are signed out.</h1>
            <p id={style.sessionGateText}>
              Log in to read your conversations and send messages.
            </p>
            <nav id={style.sessionGateActions}>
              <a id={style.sessionGatePrimary} href="/login">
                Log in
              </a>
              <a id={style.sessionGateSecondary} href="/signup">
                Sign up
              </a>
            </nav>
          </section>
        </Match>
        <Match when={true}>
        <p id={style.announcer} role="status">
          {openedStatus()}
        </p>
        <AppRail
          communities={communities()}
          activeSource={activeSource()}
          panelExpanded={true}
          panelId={style.panelRegion}
          onSelectAccount={handleSelectAccount}
          onSelectDirect={handleSelectDirect}
          onSelectCommunity={handleSelectCommunity}
        />
        <div
          id={style.panelRegion}
          class={{ [style.mobileHidden]: !panelVisible() }}
        >
          <Switch>
            <Match when={accountView()}>
              <AccountPanel
                onBack={
                  !wideLayout() && mobileScreen() === "account"
                    ? handleMobileAccountBack
                    : undefined
                }
                backLabel={accountBackLabelValue()}
                autoFocusBack={
                  !wideLayout() && mobileScreen() === "account"
                }
              />
            </Match>
            <Match when={workspace() === null && error() !== null}>
              <section id={style.panelStatePanel} role="alert">
                <p>{error()}</p>
                <button type="button" onClick={handleRetry}>
                  Try again
                </button>
              </section>
            </Match>
            <Match when={workspace() === null}>
              <section id={style.panelStatePanel}>
                <p role="status">Loading conversations...</p>
              </section>
            </Match>
            <Match when={communitiesView()}>
              <CommunitiesList
                communities={communities()}
                activeCommunityId={activeCommunity()?.id ?? null}
                onSelectCommunity={handleMobileSelectCommunity}
              />
            </Match>
            <Match when={true}>
              <ConversationsList
                conversations={visibleConversations()}
                activeId={activeConversationId()}
                onSelectConversation={(id: string): void => {
                  void handleSelectConversation(id);
                }}
                searchQuery={searchQuery()}
                onSearchChange={handleSearchChange}
                activeTab={activeListTab()}
                onTabChange={setActiveTab}
                title={listTitle()}
                tabs={listTabs()}
                people={people()}
                peopleLoading={peopleLoading()}
                peopleError={peopleError()}
                pendingPersonId={personPending()}
                onSelectPerson={(person: MessageUserDTO): void => {
                  void handleSelectPerson(person);
                }}
                onBack={
                  channelsView() ? handleMobileChannelsBack : undefined
                }
                backLabel="Back to communities"
                autoFocusBack={channelsView()}
              />
            </Match>
          </Switch>
        </div>
        <div
          id={style.conversationArea}
          class={[
            style.conversationArea,
            {
              [style.infoOpen]: infoOpen(),
              [style.mobileHidden]: !conversationVisible(),
            },
          ]}
        >
          <Show when={!(accountActive() && wideLayout())}>
            <Show when={workspace() !== null || error() === null}>
              <Switch>
                <Match when={loading()}>
                  <section id={style.statePanel}>
                    <p id={style.stateText}>Loading conversations...</p>
                  </section>
                </Match>
                <Match when={error() !== null}>
                  <section id={style.statePanel} role="alert">
                    <p id={style.stateText}>{error()}</p>
                    <button
                      type="button"
                      id={style.stateAction}
                      onClick={handleRetry}
                    >
                      Try again
                    </button>
                  </section>
                </Match>
              <Match when={activeConversation() === null}>
                <section id={style.statePanel}>
                  <p id={style.stateText}>No conversation selected.</p>
                  <p id={style.stateHint}>
                    Choose a conversation from the list to start reading.
                  </p>
                </section>
              </Match>
              <Match
                when={
                  activeConversation() !== null &&
                  activeConversation()?.joined === false
                }
              >
                <section id={style.statePanel}>
                  <p id={style.stateText}>
                    {activeConversation()?.title} is not joined yet.
                  </p>
                  <p id={style.stateHint}>
                    Join the channel to read its messages and take part.
                  </p>
                  <button
                    type="button"
                    id={style.stateAction}
                    onClick={(): void => {
                      const id: string | null =
                        activeConversation()?.id ?? null;
                      if (id !== null) {
                        void handleSelectConversation(id);
                      }
                    }}
                  >
                    Join channel
                  </button>
                </section>
              </Match>
              <Match when={true}>
                <Show when={activeConversation()}>
                  {(conversation) => (
                    <CurrentConversation
                      conversation={conversation()}
                      messages={messages()}
                      loaded={threadLoaded()}
                      visible={threadVisible()}
                      focusRequest={activeFocusToken()}
                      onSendMessage={handleSendMessage}
                      onToggleInfo={handleToggleInfo}
                      infoOpen={infoOpen()}
                      threadInert={infoOverlayOpen()}
                      infoPanelId={infoStyle.information}
                      onInfoRef={(element: HTMLButtonElement): void => {
                        infoTriggerElement = element;
                      }}
                      onBack={
                        mobileThreadVisible()
                          ? handleMobileThreadBack
                          : undefined
                      }
                      backLabel={
                        conversation().type === "channel"
                          ? "Back to channels"
                          : "Back to messages"
                      }
                      autoFocusBack={mobileThreadVisible()}
                    />
                  )}
                </Show>
              </Match>
            </Switch>
            <Show
              when={
                infoOpen() && !accountActive() && threadLoaded()
                  ? activeConversation()
                  : null
              }
            >
              {(conversation) => (
                <Show when={info()}>
                  {(details) => (
                    <ConversationInfo
                      conversation={conversation()}
                      participants={details().participants}
                      sharedFiles={details().sharedFiles}
                      sharedLinks={details().sharedLinks}
                      directParticipant={details().directParticipant}
                      muted={conversation().isMuted}
                      onToggleMute={(): void => {
                        void handleToggleMute();
                      }}
                      onLeave={
                        conversation().type === "channel"
                          ? (): void => {
                              void handleLeaveChannel();
                            }
                          : undefined
                      }
                      onClose={handleCloseInfo}
                      overlay={!desktopLayout()}
                    />
                  )}
                </Show>
              )}
            </Show>
            </Show>
          </Show>
        </div>
        <MobileBar
          active={bottomActive()}
          onSelectConversations={handleMobileConversations}
          onSelectCommunities={handleMobileCommunities}
          onSelectAccount={handleMobileAccount}
          onRegisterTab={registerTab}
        />
        </Match>
      </Switch>
    </main>
  );
}