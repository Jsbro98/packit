import type { ChatMessage } from "./types";

export interface MessageWindowOffer {
  message: ChatMessage;
  evictedIds: string[];
}

export interface MessageWindow {
  /** Accepts a new message, returning it plus any ids evicted to honor the cap. */
  offer(message: ChatMessage): MessageWindowOffer | null;
  /** Accepts a batch, returning accepted messages and ids evicted across the batch. */
  offerAll(messages: ChatMessage[]): {
    accepted: ChatMessage[];
    evictedIds: string[];
  };
  /** Number of messages currently inside the window. */
  size(): number;
  /** Ids currently inside the window, oldest first. */
  ids(): string[];
}

/**
 * Deduplicates by id and keeps at most `maxMessages` entries, evicting oldest
 * first. Evicting removes the id from the seen set too, so a message dropped
 * from the window can be rendered again later if it is re-delivered.
 *
 * @throws {RangeError} When `maxMessages` is not a positive integer.
 */
export function createMessageWindow(maxMessages: number): MessageWindow {
  if (!Number.isInteger(maxMessages) || maxMessages <= 0) {
    throw new RangeError("maxMessages must be a positive integer");
  }

  const order: string[] = [];
  const seen = new Set<string>();

  function offer(message: ChatMessage): MessageWindowOffer | null {
    if (seen.has(message.id)) {
      return null;
    }

    seen.add(message.id);
    order.push(message.id);

    const evictedIds: string[] = [];
    while (order.length > maxMessages) {
      const evictedId = order.shift();
      if (evictedId !== undefined) {
        seen.delete(evictedId);
        evictedIds.push(evictedId);
      }
    }

    return { message, evictedIds };
  }

  return {
    offer,
    offerAll(messages) {
      const accepted: ChatMessage[] = [];
      const evictedIds: string[] = [];

      for (const message of messages) {
        const result = offer(message);
        if (result) {
          accepted.push(result.message);
          evictedIds.push(...result.evictedIds);
        }
      }

      return { accepted, evictedIds };
    },
    size: () => order.length,
    ids: () => [...order],
  };
}
