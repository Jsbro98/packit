import type { Client, IFrame } from "@stomp/stompjs";
import {
  HISTORY_FETCH_ATTEMPTS,
  HISTORY_FETCH_TIMEOUT_MS,
  HISTORY_RETRY_BASE_DELAY_MS,
  HISTORY_RETRY_MAX_DELAY_MS,
} from "./config";
import { getMessageHistory } from "./history";
import { withRetries } from "./retry";
import type { SendTracker } from "./sendTracker";
import type {
  ChatMessage,
  OnConnectHandler,
  OnSendHandler,
  Renderer,
  SendMessageRequest,
} from "./types";
import { isValidDraft, parseChatMessage } from "./validation";

/**
 * Builds the handler that runs on every (re)connect.
 *
 * Subscribes to live messages first, buffering anything that arrives while
 * history loads, then fetches history (with retries), merges it with the
 * buffer, sorts oldest-first, and hands it to the renderer. The renderer owns
 * deduplication and the bounded message window.
 *
 * @remarks
 * Safe to re-run on reconnect: a stale in-flight history request is ignored via
 * a generation counter, and subscriptions do not survive a reconnect. Incoming
 * messages and unseen history entries confirm any pending send, because the
 * server saves before it broadcasts. Seen IDs are tracked so an older identical
 * message cannot confirm a newer send after a reconnect.
 *
 * @param client - STOMP client to subscribe on
 * @param renderer - UI layer that receives messages
 * @param tracker - send tracker notified when an echoed message arrives
 * @returns A synchronous connect handler; async work never rejects into the library.
 */
export function createConnectionHandler(
  client: Client,
  renderer: Renderer,
  tracker: SendTracker,
): OnConnectHandler {
  let generation = 0;
  const seenIds = new Set<string>();

  return (_: IFrame) => {
    const currentGeneration = ++generation;
    let live = false;
    const buffer: ChatMessage[] = [];

    renderer.displayConnect();

    client.subscribe("/topic/messages", (request) => {
      if (currentGeneration !== generation) {
        return;
      }

      let payload: unknown;
      try {
        payload = JSON.parse(request.body);
      } catch (error) {
        console.error("Skipping malformed message frame:", error);
        return;
      }

      const message = parseChatMessage(payload);
      if (!message) {
        console.error("Skipping malformed message payload:", payload);
        return;
      }

      tracker.confirm(message);
      seenIds.add(message.id);

      if (!live) {
        buffer.push(message);
      } else {
        renderer.appendToChat(message);
      }
    });

    syncHistory().catch((error) => {
      console.error("Failed to apply message history:", error);
    });

    async function syncHistory(): Promise<void> {
      try {
        const history = await withRetries<ChatMessage[]>(
          HISTORY_FETCH_ATTEMPTS,
          getMessageHistory,
          {
            baseDelayMs: HISTORY_RETRY_BASE_DELAY_MS,
            maxDelayMs: HISTORY_RETRY_MAX_DELAY_MS,
            timeoutMs: HISTORY_FETCH_TIMEOUT_MS,
          },
        );

        if (currentGeneration !== generation) {
          return;
        }

        if (history instanceof Error) {
          console.error("Failed to load message history:", history);
          renderer.appendHistory(sortByTimestamp(buffer));
        } else {
          for (const message of history) {
            if (!seenIds.has(message.id)) {
              tracker.confirm(message);
            }
            seenIds.add(message.id);
          }
          renderer.appendHistory(sortByTimestamp(history.concat(buffer)));
        }
      } finally {
        if (currentGeneration === generation) {
          live = true;
          if (client.connected) {
            tracker.resume();
          }
        }
      }
    }
  };
}

/**
 * Creates the handler used when the user submits the form.
 *
 * @remarks
 * Spring's simple broker does not support STOMP receipts, so a send is
 * considered accepted when the server echoes it on `/topic/messages`. The
 * tracker owns that timeout; this handler only publishes, tracks, and updates
 * the composer state.
 *
 * @param client - STOMP client
 * @param renderer - DOM object for UI handling
 * @param tracker - registers the send until its echo arrives
 * @returns The send handler to pass to Renderer
 */
export function createOnSendHandler(
  client: Client,
  renderer: Renderer,
  tracker: SendTracker,
): OnSendHandler {
  return (draft: SendMessageRequest) => {
    if (tracker.hasPending()) {
      return;
    }

    if (!isValidDraft(draft)) {
      renderer.showSendError("Enter a username and a message.");
      return;
    }

    if (!client.connected) {
      renderer.showSendError("Not connected. Retry the connection.");
      renderer.restoreDraft(draft);
      return;
    }

    renderer.showSendError(null);
    renderer.setSending(true);

    try {
      client.publish({
        destination: "/app/send",
        body: JSON.stringify(draft),
        headers: { "content-type": "application/json" },
      });
    } catch (error) {
      console.error("Failed to publish message:", error);
      renderer.setSending(false);
      renderer.showSendError("Could not send message. Try again.");
      renderer.restoreDraft(draft);
      return;
    }

    tracker.track(draft);
    renderer.clearDraft();
  };
}

function sortByTimestamp(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => {
    const aTime = Date.parse(a.timestamp);
    const bTime = Date.parse(b.timestamp);
    if (Number.isNaN(aTime) || Number.isNaN(bTime)) {
      return 0;
    }
    return aTime - bTime;
  });
}
