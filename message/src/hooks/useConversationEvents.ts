import type { MessageDTO } from "../types/message";

export interface ReceiptUpdate {
  messageId: string;
  status: MessageDTO["status"];
}

export interface UseConversationEventsOptions {
  conversationId: string | null;
  enabled: boolean;
  after: string | null;
  onMessage(message: MessageDTO): void;
  onReceipt(receipt: ReceiptUpdate): void;
}

/**
 * Demo build: there is no live transport. The old EventSource stream is
 * intentionally absent. Conversation reads still happen on selection, and
 * locally sent messages are returned by the demo store.
 */
export function useConversationEvents(
  _options: UseConversationEventsOptions,
): void {
  // No-op in the demo build.
}
