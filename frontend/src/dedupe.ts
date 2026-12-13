import type { ChatMessage } from "./types";

export interface MessageDedupe {
  /** Returns true and records the id the first time it is seen. */
  isNew(message: ChatMessage): boolean;
  /** Returns only the messages not seen before, recording each. */
  filterNew(messages: ChatMessage[]): ChatMessage[];
}

export function createMessageDedupe(): MessageDedupe {
  const seen = new Set<string>();

  function isNew(message: ChatMessage): boolean {
    if (seen.has(message.id)) return false;
    seen.add(message.id);
    return true;
  }

  return {
    isNew,
    filterNew(messages) {
      return messages.filter(isNew);
    },
  };
}
