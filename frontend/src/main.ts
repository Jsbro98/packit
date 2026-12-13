import "./style.css";
import { createStompClient, setClientHandler } from "./stomp";
import { createRenderer } from "./render";
import type { Client, IFrame } from "@stomp/stompjs";
import { getMessageHistory } from "./history";
import type {
  SendMessageRequest,
  OnConnectHandler,
  OnSendHandler,
  Renderer,
  ChatMessage,
} from "./types";
import { createMessageDedupe } from "./dedupe";

// ####
main();
// ####

/** main application function. All wiring for setup is done here */
function main() {
  // prepare the set pieces
  const renderer: Renderer = createRenderer();
  const client: Client = createStompClient();

  // create the handlers
  const connectionHandler: OnConnectHandler = createConnectionHandler(
    client,
    renderer,
  );
  const onSendHandler: OnSendHandler = createOnSendHandler(client, renderer);

  // wire everything together
  setClientHandler(
    client,
    connectionHandler,
    renderer.displayDisconnect,
    renderer.displayConnecting,
  );
  renderer.onSend(onSendHandler);

  // start the client side
  client.activate();
}

// ---------- functions ----------

/**
 * Builds the handler that runs on every (re)connect.
 *
 * Subscribes to live messages first, buffering anything that arrives while
 * history loads, then fetches history (with retries), flushes the buffer, and
 * switches to streaming live messages. Rendered messages are deduplicated by
 * `id` for the lifetime of the handler (the seen-id set is kept across
 * reconnects), so a message already on screen is never appended again.
 *
 * @remarks
 * Safe to re-run on reconnect: already-rendered messages, including buffered
 * ones, are skipped by id. If history cannot be loaded after all retries, the
 * failure is logged and the handler goes live with whatever was buffered.
 *
 * @param client - STOMP client to subscribe on
 * @param renderer - UI layer that receives messages
 * @returns A synchronous connect handler to pass to `setClientHandler`; all
 *   async work is handled internally and never rejects into the library.
 */
function createConnectionHandler(
  client: Client,
  renderer: Renderer,
): OnConnectHandler {
  const dedupe = createMessageDedupe();

  return function (_: IFrame) {
    let live = false;
    const buffer: ChatMessage[] = [];
    renderer.displayConnect();

    client.subscribe("/topic/messages", (request) => {
      const message: ChatMessage = JSON.parse(request.body);
      if (!live) {
        buffer.push(message);
      } else if (dedupe.isNew(message)) {
        renderer.appendToChat(message);
      }
    });

    syncHistory().catch((error) => {
      console.error("Failed to load message history:", error);
    });

    async function syncHistory(): Promise<void> {
      const history = await withRetries<ChatMessage[]>(5, getMessageHistory);

      if (history instanceof Error) {
        console.error("Failed to load message history:", history);
        renderer.appendHistory(dedupe.filterNew(buffer));
      } else {
        renderer.appendHistory(dedupe.filterNew(history.concat(buffer)));
      }
      live = true;
    }
  };
}

/**
 * Takes in a STOMP client and Renderer object and creates a callback used
 * for the send STOMP event
 *
 * @param client - STOMP client
 * @param renderer - DOM object for UI handling
 * @returns The send handler to pass to Renderer
 */
function createOnSendHandler(
  client: Client,
  renderer: Renderer,
): OnSendHandler {
  return function (draft: SendMessageRequest) {
    if (!client.connected) return; // connect guard
    client.publish({
      destination: "/app/send",
      body: JSON.stringify(draft),
    });
    renderer.clearDraft();
  };
}

/**
 * Retries an async operation, returning the first success
 *
 * @param attempts - Max tries. Must be positive
 * @param callback - Operation to run, called fresh on each try
 * @returns The result, or the last error if every attempt failed
 * @throws {RangeError} If `attempts` is not positive
 *
 * @example
 * const history = await withRetries(5, getMessageHistory);
 */
async function withRetries<T>(
  attempts: number,
  callback: () => Promise<T>,
): Promise<T | Error> {
  if (attempts <= 0) {
    throw new RangeError("Retry count must be positive");
  }

  let returnError: Error;

  for (let retries = 0; retries < attempts; retries++) {
    try {
      return await callback();
    } catch (error) {
      returnError = error as Error;
    }
  }

  return returnError!;
}
