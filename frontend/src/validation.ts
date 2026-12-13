import type { ChatMessage, SendMessageRequest } from "./types";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Narrows an unknown payload to a {@link ChatMessage}. */
export function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    isNonEmptyString(candidate.id) &&
    typeof candidate.timestamp === "string" &&
    typeof candidate.sender === "string" &&
    typeof candidate.content === "string"
  );
}

/** Returns a clean {@link ChatMessage} or `null` when the payload is invalid. */
export function parseChatMessage(value: unknown): ChatMessage | null {
  if (!isChatMessage(value)) {
    return null;
  }

  return {
    id: value.id,
    timestamp: value.timestamp,
    sender: value.sender,
    content: value.content,
  };
}

/**
 * Returns valid history entries, drops malformed entries, and returns `null`
 * when the top-level payload is not an array.
 */
export function parseHistory(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const messages: ChatMessage[] = [];
  for (const entry of value) {
    const message = parseChatMessage(entry);
    if (message) {
      messages.push(message);
    }
  }
  return messages;
}

/** A draft is sendable when both fields contain non-whitespace text. */
export function isValidDraft(draft: SendMessageRequest): boolean {
  return draft.sender.trim().length > 0 && draft.content.trim().length > 0;
}
