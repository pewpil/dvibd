import { createEffect, type Accessor } from "solid-js";
import type { MessageDTO } from "../types/message";

export interface ReceiptUpdate {
  messageId: string;
  status: MessageDTO["status"];
}

export interface UseConversationEventsOptions {
  conversationId: Accessor<string | null>;
  enabled: Accessor<boolean>;
  after: Accessor<string | null>;
  onMessage(message: MessageDTO): void;
  onReceipt(receipt: ReceiptUpdate): void;
}

interface MessageFields {
  id?: string;
  createdAt?: string;
}

interface ReceiptFields {
  messageId?: string;
  status?: unknown;
}

const RECONNECT_DELAY_MS: number = 2000;

function isMessageStatus(value: unknown): value is MessageDTO["status"] {
  return value === "sent" || value === "delivered" || value === "read";
}

function eventData(event: Event): string | null {
  if (event instanceof MessageEvent && typeof event.data === "string") {
    return event.data;
  }
  return null;
}

function parseMessage(data: string | null): MessageDTO | null {
  if (data === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const fields: MessageFields = parsed as MessageFields;
  if (typeof fields.id !== "string" || typeof fields.createdAt !== "string") {
    return null;
  }
  return parsed as MessageDTO;
}

function parseReceipt(data: string | null): ReceiptUpdate | null {
  if (data === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const fields: ReceiptFields = parsed as ReceiptFields;
  if (
    typeof fields.messageId !== "string" ||
    !isMessageStatus(fields.status)
  ) {
    return null;
  }
  return { messageId: fields.messageId, status: fields.status };
}

/**
 * Subscribes to the conversation event stream. The connection stays open
 * while the conversation is visible and joined; a transport or stream error
 * closes it and retries after two seconds.
 */
export function useConversationEvents(
  options: UseConversationEventsOptions,
): void {
  let seedCursor: string | null = null;
  let connectedConversationId: string | null = null;
  let afterCursor: string = new Date().toISOString();

  createEffect(
    () => options.after(),
    (value: string | null) => {
      seedCursor = value;
    },
  );

  createEffect(
    () => ({
      conversationId: options.conversationId(),
      enabled: options.enabled(),
    }),
    (state: { conversationId: string | null; enabled: boolean }) => {
      const conversationId: string | null = state.conversationId;
      if (
        !state.enabled ||
        conversationId === null ||
        typeof EventSource === "undefined"
      ) {
        return;
      }

      if (connectedConversationId !== conversationId) {
        afterCursor = seedCursor ?? new Date().toISOString();
        connectedConversationId = conversationId;
      }

      let source: EventSource | null = null;
      let reconnectTimer: number | null = null;
      let stopped: boolean = false;
      let receiptCursor: string = new Date().toISOString();

      const closeSource = (): void => {
        if (source === null) {
          return;
        }
        source.onerror = null;
        source.close();
        source = null;
      };

      const scheduleReconnect = (): void => {
        if (stopped || reconnectTimer !== null) {
          return;
        }
        reconnectTimer = window.setTimeout((): void => {
          reconnectTimer = null;
          if (!stopped) {
            connect();
          }
        }, RECONNECT_DELAY_MS);
      };

      const fail = (): void => {
        closeSource();
        scheduleReconnect();
      };

      const handleReady = (): void => {
        // The ready frame marks a live stream. The cursors stay as sent so no
        // message or receipt can fall between the request and the first poll.
        return;
      };

      const handleMessage = (event: Event): void => {
        const message: MessageDTO | null = parseMessage(eventData(event));
        if (message === null) {
          return;
        }
        afterCursor = message.createdAt;
        options.onMessage(message);
      };

      const handleReceipt = (event: Event): void => {
        const receipt: ReceiptUpdate | null = parseReceipt(eventData(event));
        if (receipt === null) {
          return;
        }
        receiptCursor = new Date().toISOString();
        options.onReceipt(receipt);
      };

      const handleStreamError = (): void => {
        fail();
      };

      const handleTransportError = (): void => {
        fail();
      };

      const connect = (): void => {
        if (stopped) {
          return;
        }
        closeSource();
        const query: string = `after=${encodeURIComponent(
          afterCursor,
        )}&receiptAfter=${encodeURIComponent(receiptCursor)}`;
        const url: string = `/api/conversations/${encodeURIComponent(
          conversationId,
        )}/events?${query}`;
        const next: EventSource = new EventSource(url);
        next.addEventListener("ready", handleReady);
        next.addEventListener("message", handleMessage);
        next.addEventListener("receipt", handleReceipt);
        next.addEventListener("error", handleStreamError);
        next.onerror = handleTransportError;
        source = next;
      };

      connect();

      return (): void => {
        stopped = true;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        closeSource();
      };
    },
  );
}
