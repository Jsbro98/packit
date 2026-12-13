import type { ChatMessage, SendMessageRequest } from "./types";

export interface SendTrackerOptions {
  /** How long to wait for the server echo before reporting a timeout. */
  timeoutMs: number;
  /** Called when the server echo for a pending send arrives. */
  onConfirmed?: (draft: SendMessageRequest) => void;
  /** Called when a pending send is not echoed before the timeout. */
  onTimeout: (draft: SendMessageRequest) => void;
}

export interface SendTracker {
  /** Registers a sent draft and starts its confirmation timer. */
  track(draft: SendMessageRequest): void;
  /** Resolves the oldest pending send matching the echoed message. */
  confirm(message: ChatMessage): void;
  /** True while at least one send is awaiting confirmation. */
  hasPending(): boolean;
  /** Holds confirmation timers while the connection is down. */
  pause(): void;
  /** Restarts confirmation timers after a reconnect. */
  resume(): void;
  /** Clears every pending timer (used on teardown). */
  cancelAll(): void;
}

interface PendingSend {
  draft: SendMessageRequest;
  timer?: ReturnType<typeof setTimeout>;
}

function keyFor(payload: { sender: string; content: string }): string {
  return `${payload.sender}\u0000${payload.content}`;
}

/**
 * Tracks sends until the server echoes them on `/topic/messages`.
 *
 * @remarks
 * Spring's simple broker does not support STOMP receipts, but it saves before
 * broadcasting. An echo therefore proves acceptance. Identical sends are
 * matched FIFO by sender and content. Timers pause while disconnected so slow
 * reconnects do not restore a draft the server may already have saved.
 */
export function createSendTracker(options: SendTrackerOptions): SendTracker {
  const pending = new Map<string, PendingSend[]>();
  let pendingCount = 0;

  function remove(key: string, entry: PendingSend): void {
    const queue = pending.get(key);
    if (!queue) {
      return;
    }

    const index = queue.indexOf(entry);
    if (index === -1) {
      return;
    }

    queue.splice(index, 1);
    if (queue.length === 0) {
      pending.delete(key);
    }
    if (entry.timer !== undefined) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }
    pendingCount -= 1;
  }

  function scheduleTimeout(key: string, entry: PendingSend): void {
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      remove(key, entry);
      options.onTimeout(entry.draft);
    }, options.timeoutMs);
  }

  return {
    track(draft) {
      const key = keyFor(draft);
      const entry: PendingSend = { draft };
      const queue = pending.get(key);
      if (queue) {
        queue.push(entry);
      } else {
        pending.set(key, [entry]);
      }
      pendingCount += 1;
      scheduleTimeout(key, entry);
    },

    confirm(message) {
      const key = keyFor(message);
      const queue = pending.get(key);
      if (!queue || queue.length === 0) {
        return;
      }

      const entry = queue[0];
      remove(key, entry);
      options.onConfirmed?.(entry.draft);
    },

    hasPending: () => pendingCount > 0,

    pause() {
      for (const queue of pending.values()) {
        for (const entry of queue) {
          if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
          }
        }
      }
    },

    resume() {
      for (const [key, queue] of pending) {
        for (const entry of queue) {
          if (entry.timer === undefined) {
            scheduleTimeout(key, entry);
          }
        }
      }
    },

    cancelAll() {
      for (const queue of pending.values()) {
        for (const entry of queue) {
          if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
          }
        }
      }
      pending.clear();
      pendingCount = 0;
    },
  };
}
