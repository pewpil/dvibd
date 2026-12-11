import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  type Accessor,
} from "solid-js";
import { uploadFile } from "../lib/chatApi";
import type {
  ConversationDTO,
  MessageAttachmentDTO,
  MessageDTO,
  UploadDTO,
} from "../types/message";
import { useStuckScroll } from "../hooks/useStuckScroll";
import style from "../styles/components/CurrentConversation.module.css";
import type { JSX } from "@solidjs/web";

interface CurrentConversationProps {
  conversation: ConversationDTO;
  messages: MessageDTO[];
  loaded: boolean;
  visible: boolean;
  focusRequest: number | null;
  onSendMessage(text: string, uploadIds: string[]): Promise<boolean>;
  onToggleInfo?: () => void;
  infoOpen?: boolean;
  threadInert?: boolean;
  infoPanelId?: string;
  onInfoRef?: (element: HTMLButtonElement) => void;
  onBack?: () => void;
  backLabel?: string;
  autoFocusBack?: boolean;
}

function trimDecimal(value: number): string {
  const rounded: number = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatSize(bytes: number): string {
  if (bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1_048_576) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${trimDecimal(bytes / 1_048_576)} MB`;
}

function receiptLabel(status: MessageDTO["status"]): string {
  if (status === "read") {
    return "Message read";
  }
  if (status === "delivered") {
    return "Message delivered";
  }
  return "Message sent";
}

function separatorLabel(messages: MessageDTO[]): string {
  const first: MessageDTO | undefined = messages[0];
  if (first === undefined) {
    return "";
  }
  const date: Date = new Date(first.createdAt);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now: Date = new Date();
  const isToday: boolean =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) {
    return "Today";
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function renderAttachment(attachment: MessageAttachmentDTO): JSX.Element {
  return (
    <Switch>
      <Match when={attachment.kind === "image"}>
        <li id={style.imageAttachment}>
          <img
            id={style.attachmentImage}
            src={attachment.url}
            alt={attachment.name}
          />
          <span id={style.attachmentImageName}>{attachment.name}</span>
        </li>
      </Match>
      <Match when={attachment.kind === "link"}>
        <li id={style.linkAttachment}>
          <a
            id={style.attachmentLink}
            href={attachment.url}
            target="_blank"
            rel="noreferrer"
          >
            <span id={style.attachmentLinkTitle}>{attachment.name}</span>
            <span id={style.attachmentLinkDomain}>{attachment.domain}</span>
          </a>
        </li>
      </Match>
      <Match when={true}>
        <li id={style.fileAttachment}>
          <span id={style.attachmentExtension}>
            {attachment.extension.length > 0 ? attachment.extension : "FILE"}
          </span>
          <div id={style.attachmentFileMeta}>
            <span id={style.attachmentFileName}>{attachment.name}</span>
            <span id={style.attachmentFileSize}>{attachment.size}</span>
          </div>
          <a
            id={style.attachmentDownload}
            href={attachment.url}
            download={attachment.name}
            aria-label={`Download ${attachment.name}`}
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
      </Match>
    </Switch>
  );
}

export default function CurrentConversation(
  props: CurrentConversationProps,
): JSX.Element {
  const [inputText, setInputText] = createSignal<string>("");
  const [sending, setSending] = createSignal<boolean>(false);
  const [sendError, setSendError] = createSignal<string | null>(null);
  const [pendingUploads, setPendingUploads] = createSignal<UploadDTO[]>([]);
  const [uploading, setUploading] = createSignal<boolean>(false);
  const [uploadError, setUploadError] = createSignal<string | null>(null);

  let inputElement: HTMLTextAreaElement | undefined;
  let fileInputElement: HTMLInputElement | undefined;
  let imageInputElement: HTMLInputElement | undefined;
  let rootElement: HTMLElement | undefined;
  let headerElement: HTMLElement | undefined;
  let backButtonElement: HTMLButtonElement | undefined;
  let composerMinHeight: number = 0;
  let handledFocusRequest: number | null = null;
  let atBottom: boolean = true;
  let previousConversationId: string | null = null;
  let previousLoaded: boolean = false;

  const stuck = useStuckScroll(
    () => rootElement ?? null,
    () => headerElement ?? null,
    () => props.visible,
  );

  createEffect(
    () => props.autoFocusBack,
    (autoFocus: boolean | undefined) => {
      if (autoFocus === true) {
        backButtonElement?.focus();
      }
    },
  );

  createEffect(
    () => ({ text: inputText(), visible: props.visible }),
    (state: { text: string; visible: boolean }) => {
      if (!state.visible) {
        composerMinHeight = 0;
        return;
      }
      const element: HTMLTextAreaElement | undefined = inputElement;
      if (element === undefined || element.offsetParent === null) {
        return;
      }
      element.style.height = "auto";
      const measured: number = element.scrollHeight;
      if (measured <= 0) {
        return;
      }
      if (state.text.length === 0) {
        composerMinHeight = measured;
      }
      element.style.height = `${Math.max(measured, composerMinHeight)}px`;
    },
  );

  const updateAtBottom = (): void => {
    const element: HTMLElement | undefined = rootElement;
    if (element === undefined) {
      atBottom = true;
      return;
    }
    atBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight <= 32;
  };

  createEffect(
    () => ({
      conversationId: props.conversation.id,
      messages: props.messages,
      loaded: props.loaded,
      visible: props.visible,
    }),
    (state: {
      conversationId: string;
      messages: MessageDTO[];
      loaded: boolean;
      visible: boolean;
    }) => {
      const conversationChanged: boolean =
        previousConversationId !== null &&
        previousConversationId !== state.conversationId;
      const justLoaded: boolean =
        state.loaded && (!previousLoaded || conversationChanged);
      previousConversationId = state.conversationId;
      previousLoaded = state.loaded;
      if (!state.visible) {
        return;
      }
      const element: HTMLElement | undefined = rootElement;
      if (element === undefined) {
        return;
      }
      if (justLoaded || atBottom) {
        element.scrollTop = element.scrollHeight;
        atBottom = true;
      }
    },
  );

  createEffect(
    () => ({ loaded: props.loaded, request: props.focusRequest }),
    (state: { loaded: boolean; request: number | null }) => {
      if (!state.loaded || state.request === null) {
        return;
      }
      if (handledFocusRequest === state.request) {
        return;
      }
      handledFocusRequest = state.request;
      inputElement?.focus();
    },
  );

  const subtitleText = createMemo<string>(() => {
    if (props.conversation.type === "channel") {
      return `${props.conversation.memberCount} members`;
    }
    if (props.conversation.presenceStatus === "online") {
      return "Online";
    }
    if (props.conversation.presenceStatus === "idle") {
      return "Away";
    }
    return "Offline";
  });
  const separator = createMemo<string>(() =>
    separatorLabel(props.messages),
  );
  const isDirect = createMemo<boolean>(
    () => props.conversation.type === "direct",
  );
  const directHandle = createMemo<string>(() =>
    props.conversation.handle.length > 0
      ? props.conversation.handle
      : props.conversation.title,
  );
  const visibleHandle = createMemo<string>(() =>
    isDirect() && props.conversation.handle.length > 0
      ? props.conversation.handle
      : "",
  );
  const showDirectPrompt = createMemo<boolean>(
    () =>
      props.loaded &&
      props.messages.length === 0 &&
      isDirect() &&
      props.conversation.handle.length > 0,
  );
  const showEmptyStream = createMemo<boolean>(
    () =>
      props.loaded &&
      props.messages.length === 0 &&
      (!isDirect() || props.conversation.handle.length === 0),
  );
  const showSeparator = createMemo<boolean>(
    () => props.loaded && separator().length > 0,
  );
  const streamStatusText = createMemo<string>(() => {
    if (!props.loaded) {
      return "Loading messages.";
    }
    if (props.messages.length > 0) {
      return "";
    }
    if (isDirect() && props.conversation.handle.length > 0) {
      return `You haven't messaged @${directHandle()} before. Say hello to start the conversation.`;
    }
    return "No messages yet.";
  });
  const canSubmit = createMemo<boolean>(
    () =>
      (inputText().trim().length > 0 || pendingUploads().length > 0) &&
      !sending() &&
      !uploading(),
  );

  const handleKeyDown = (
    event: KeyboardEvent & { currentTarget: HTMLTextAreaElement },
  ): void => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }
    if (event.isComposing) {
      return;
    }
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  const handleFileSelected = async (
    input: HTMLInputElement,
  ): Promise<void> => {
    const selected: File | undefined = input.files?.[0];
    input.value = "";
    if (selected === undefined) {
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const uploaded: UploadDTO = await uploadFile(selected);
      setPendingUploads((current: UploadDTO[]): UploadDTO[] => [
        ...current,
        uploaded,
      ]);
    } catch (cause: unknown) {
      setUploadError(
        cause instanceof Error && cause.message.length > 0
          ? cause.message
          : "The file could not be uploaded.",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveUpload = (id: string): void => {
    setPendingUploads((current: UploadDTO[]): UploadDTO[] =>
      current.filter((upload: UploadDTO): boolean => upload.id !== id),
    );
  };

  const submit = async (): Promise<void> => {
    const trimmed: string = inputText().trim();
    if (trimmed.length === 0 && pendingUploads().length === 0) {
      return;
    }
    if (sending() || uploading()) {
      return;
    }
    const uploadIds: string[] = pendingUploads().map(
      (upload: UploadDTO): string => upload.id,
    );
    setSending(true);
    setSendError(null);
    const sent: boolean = await props.onSendMessage(trimmed, uploadIds);
    setSending(false);
    if (!sent) {
      setSendError("The message could not be sent.");
      return;
    }
    setInputText("");
    setPendingUploads([]);
    setSendError(null);
    setUploadError(null);
  };

  return (
    <section
      id={style.current}
      ref={(element: HTMLElement): void => {
        rootElement = element;
      }}
      onScroll={updateAtBottom}
      inert={props.threadInert === true}
    >
      <header
        id={style.conversationHeader}
        ref={(element: HTMLElement): void => {
          headerElement = element;
        }}
        class={{ [style.stuck]: stuck() }}
      >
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
        <div id={style.headerEntity}>
          <img
            id={style.headerAvatar}
            src={props.conversation.avatar}
            alt=""
            referrerpolicy="no-referrer"
          />
          <div id={style.headerDetails}>
            <h2 id={style.headerTitle}>{props.conversation.title}</h2>
            <Show when={visibleHandle().length > 0}>
              <span id={style.headerHandle} title={`@${visibleHandle()}`}>
                @{visibleHandle()}
              </span>
            </Show>
            <span id={style.headerSubtitle}>{subtitleText()}</span>
          </div>
        </div>
        <div id={style.headerActions}>
          <button
            type="button"
            class={style.actionButton}
            aria-label="Start voice call"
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
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
          </button>
          <button
            type="button"
            class={style.actionButton}
            aria-label="Start video call"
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
              <polygon points="23 7 16 12 23 17 23 7" />
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
          </button>
          <button
            type="button"
            class={style.actionButton}
            aria-label="Search conversation"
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
          </button>
          <Show when={props.onToggleInfo}>
            <button
              type="button"
              class={[style.actionButton, style.infoAction]}
              ref={(element: HTMLButtonElement): void => {
                props.onInfoRef?.(element);
              }}
              onClick={(): void => props.onToggleInfo?.()}
              aria-label="Conversation details"
              aria-expanded={props.infoOpen === true ? "true" : "false"}
              aria-controls={props.infoPanelId}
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
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </button>
          </Show>
        </div>
      </header>

      <section id={style.messageStream} aria-labelledby={style.headerTitle}>
        <p id={style.streamStatus} role="status">
          {streamStatusText()}
        </p>
        <Show when={showSeparator()}>
          <div id={style.dateSeparator}>
            <time id={style.dateText}>{separator()}</time>
          </div>
        </Show>
        <Show
          when={props.loaded}
          fallback={<p id={style.emptyStream}>Loading messages...</p>}
        >
          <ol id={style.messageList}>
            <For each={props.messages}>
              {(message: MessageDTO) => (
                <li
                  id={style.messageItem}
                  class={
                    message.isOutgoing ? style.outgoing : style.incoming
                  }
                >
                  <Show when={!message.isOutgoing}>
                    <img
                      id={style.senderAvatar}
                      src={message.senderAvatar}
                      alt={
                        props.conversation.type === "channel"
                          ? ""
                          : message.senderName
                      }
                      referrerpolicy="no-referrer"
                    />
                  </Show>
                  <article id={style.bubbleContainer}>
                    <Show
                      when={
                        !message.isOutgoing &&
                        props.conversation.type === "channel"
                      }
                    >
                      <span id={style.senderName}>{message.senderName}</span>
                    </Show>
                    <Show
                      when={message.attachments.length > 0}
                      fallback={
                        <Show when={message.mediaUrl}>
                          {(url: Accessor<string>) => (
                            <div id={style.mediaAttachment}>
                              <img
                                id={style.mediaImage}
                                src={url()}
                                alt={message.mediaName ?? "Attachment"}
                              />
                              <Show when={message.mediaName}>
                                {(name: Accessor<string>) => (
                                  <span id={style.mediaName}>{name()}</span>
                                )}
                              </Show>
                            </div>
                          )}
                        </Show>
                      }
                    >
                      <ul id={style.attachmentList}>
                        <For each={message.attachments}>
                          {(attachment: MessageAttachmentDTO) =>
                            renderAttachment(attachment)
                          }
                        </For>
                      </ul>
                    </Show>
                    <Show when={message.content.trim().length > 0}>
                      <p id={style.messageText}>{message.content}</p>
                    </Show>
                    <div id={style.metaRow}>
                      <time id={style.messageTime}>{message.timestamp}</time>
                      <Show when={message.isOutgoing}>
                        <span
                          id={style.receiptIcon}
                          class={{
                            [style.receiptRead]: message.status === "read",
                          }}
                          role="img"
                          aria-label={receiptLabel(message.status)}
                          title={receiptLabel(message.status)}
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
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      </Show>
                    </div>
                  </article>
                </li>
              )}
            </For>
          </ol>
        </Show>
        <Show when={showDirectPrompt()}>
          <div id={style.newConversation}>
            <h3 id={style.newConversationTitle}>
              {`You haven't messaged @${directHandle()} before.`}
            </h3>
            <p id={style.newConversationText}>
              Say hello to start the conversation.
            </p>
          </div>
        </Show>
        <Show when={showEmptyStream()}>
          <p id={style.emptyStream}>No messages yet. Say hello.</p>
        </Show>
      </section>

      <footer id={style.composer}>
        <Show when={uploadError() !== null}>
          <p id={style.uploadError} role="alert">
            {uploadError()}
          </p>
        </Show>
        <Show when={pendingUploads().length > 0}>
          <ul id={style.pendingUploads}>
            <For each={pendingUploads()}>
              {(upload: UploadDTO) => (
                <li id={style.pendingUpload}>
                  <Show
                    when={upload.mimeType.startsWith("image/")}
                    fallback={
                      <span id={style.pendingExtension}>
                        {upload.extension ?? "FILE"}
                      </span>
                    }
                  >
                    <img
                      id={style.pendingThumbnail}
                      src={upload.url}
                      alt={upload.name}
                    />
                  </Show>
                  <div id={style.pendingMeta}>
                    <span id={style.pendingName}>{upload.name}</span>
                    <span id={style.pendingSize}>
                      {formatSize(upload.sizeBytes)}
                    </span>
                  </div>
                  <button
                    type="button"
                    id={style.pendingRemove}
                    onClick={(): void => handleRemoveUpload(upload.id)}
                    aria-label={`Remove ${upload.name}`}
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
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={sendError() !== null}>
          <p id={style.sendError} role="alert">
            {sendError()}
          </p>
        </Show>
        <form
          id={style.composerForm}
          onSubmit={(event): void => {
            event.preventDefault();
            void submit();
          }}
        >
          <input
            ref={(element: HTMLInputElement): void => {
              fileInputElement = element;
            }}
            id={style.fileInput}
            type="file"
            hidden
            onChange={(event): void => {
              void handleFileSelected(event.currentTarget);
            }}
          />
          <input
            ref={(element: HTMLInputElement): void => {
              imageInputElement = element;
            }}
            id={style.imageInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(event): void => {
              void handleFileSelected(event.currentTarget);
            }}
          />
          <button
            type="button"
            class={style.toolButton}
            onClick={(): void => fileInputElement?.click()}
            disabled={uploading() || sending()}
            aria-label="Attach file"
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
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <button
            type="button"
            class={[style.toolButton, style.secondaryTool]}
            onClick={(): void => imageInputElement?.click()}
            disabled={uploading() || sending()}
            aria-label="Send image"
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
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
          </button>
          <textarea
            id={style.messageInput}
            ref={(element: HTMLTextAreaElement): void => {
              inputElement = element;
            }}
            rows={1}
            placeholder="Type a message..."
            value={inputText()}
            onInput={(event): void => {
              setInputText(event.currentTarget.value);
              if (sendError() !== null) {
                setSendError(null);
              }
            }}
            onKeyDown={handleKeyDown}
            disabled={sending()}
            aria-label="Message text"
          />
          <button
            type="button"
            class={[style.toolButton, style.secondaryTool]}
            aria-label="Choose emoji"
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
              <path d="M8 14s1.5 2 4 2 4-2 4-2" />
              <line x1="9" y1="9" x2="9.01" y2="9" />
              <line x1="15" y1="9" x2="15.01" y2="9" />
            </svg>
          </button>
          <button
            type="submit"
            id={style.sendButton}
            disabled={!canSubmit()}
            aria-label="Send message"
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
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        </form>
      </footer>
    </section>
  );
}