import "./style.css";
import { MAX_RECONNECT_ATTEMPTS, SEND_CONFIRM_TIMEOUT_MS } from "./config";
import { createConnectionHandler, createOnSendHandler } from "./handlers";
import { createRenderer } from "./render";
import { createSendTracker } from "./sendTracker";
import { createStompClient, setClientHandler } from "./stomp";

// ####
main();
// ####

/** main application function. All wiring for setup is done here */
function main() {
  // prepare the set pieces
  const renderer = createRenderer();
  const client = createStompClient();
  const tracker = createSendTracker({
    timeoutMs: SEND_CONFIRM_TIMEOUT_MS,
    onConfirmed: () => {
      renderer.setSending(false);
      renderer.showSendError(null);
    },
    onTimeout: (draft) => {
      renderer.setSending(false);
      renderer.showSendError(
        "Message not confirmed. Check your connection and try again.",
      );
      renderer.restoreDraft(draft);
    },
  });

  // create the handlers
  const connectionHandler = createConnectionHandler(client, renderer, tracker);
  const onSendHandler = createOnSendHandler(client, renderer, tracker);

  // wire everything together
  const reconnectControl = setClientHandler(
    client,
    connectionHandler,
    () => {
      tracker.resume();
      renderer.displayDisconnect();
    },
    () => {
      tracker.pause();
      renderer.displayReconnecting();
    },
    { maxAttempts: MAX_RECONNECT_ATTEMPTS },
  );
  renderer.onSend(onSendHandler);
  renderer.onRetry(retryConnection);
  window.addEventListener("online", retryConnection);
  window.addEventListener("beforeunload", () => tracker.cancelAll(), {
    once: true,
  });

  // start the client side
  renderer.displayConnecting();
  client.activate();

  function retryConnection() {
    if (client.active) {
      return;
    }

    tracker.pause();
    renderer.showSendError(null);
    renderer.displayConnecting();
    reconnectControl.retry();
  }
}
