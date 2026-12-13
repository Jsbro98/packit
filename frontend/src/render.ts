import { MAX_RENDERED_MESSAGES } from "./config";
import { createMessageWindow } from "./messageWindow";
import { formatTimestamp } from "./time";
import type { ChatMessage, Renderer, SendMessageRequest } from "./types";

/**
 * Creates and returns a Renderer object used as a UI layer for messaging logic.
 * Gets the required elements and then configures the Renderer object using those
 * elements.
 *
 * @throws {Error} if `requireElement` fails
 * @see requireElement
 * @returns a Renderer object
 */
export function createRenderer(): Renderer {
  const form = requireElement<HTMLFormElement>(".main-form");
  const inputTextBox = requireElement<HTMLTextAreaElement>("#user-textbox");
  const usernameInput = requireElement<HTMLInputElement>("#username");
  const chatBox = requireElement<HTMLDivElement>(".chat-box");
  const connectionElem = requireElement<HTMLDivElement>("#connection");
  const retryButton = requireElement<HTMLButtonElement>("#retry-button");
  const sendButton = requireElement<HTMLButtonElement>("#send-button");
  const errorElem = requireElement<HTMLDivElement>("#composer-error");

  // how close to the bottom counts as "following" the conversation
  const SCROLL_THRESHOLD_PX = 40;

  const messageWindow = createMessageWindow(MAX_RENDERED_MESSAGES);
  const nodes = new Map<string, HTMLElement>();
  let retryHandler: (() => void) | undefined;

  retryButton.addEventListener("click", () => {
    retryHandler?.();
  });

  function getDraft(): SendMessageRequest {
    return {
      sender: usernameInput.value.trim(),
      content: inputTextBox.value.trim(),
    };
  }

  function isNearBottom(): boolean {
    const distance =
      chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight;
    return distance <= SCROLL_THRESHOLD_PX;
  }

  function scrollToBottom() {
    chatBox.scrollTop = chatBox.scrollHeight;
  }

  function removeNode(id: string) {
    const node = nodes.get(id);
    if (!node) {
      return;
    }

    node.remove();
    nodes.delete(id);
  }

  function appendAccepted(messages: ChatMessage[], evictedIds: string[]) {
    for (const message of messages) {
      const node = createChatMessageNode(message);
      nodes.set(message.id, node);
      chatBox.appendChild(node);
    }

    for (const id of evictedIds) {
      removeNode(id);
    }
  }

  function setRetryVisible(visible: boolean) {
    retryButton.hidden = !visible;
  }

  return {
    appendToChat(message: ChatMessage) {
      const shouldScroll = isNearBottom();
      const result = messageWindow.offer(message);
      if (!result) {
        return;
      }

      appendAccepted([result.message], result.evictedIds);
      if (shouldScroll) {
        scrollToBottom();
      }
    },

    appendHistory(messageHistory: ChatMessage[]) {
      const shouldScroll = isNearBottom();
      const { accepted, evictedIds } = messageWindow.offerAll(messageHistory);
      appendAccepted(accepted, evictedIds);

      if (shouldScroll) {
        scrollToBottom();
      }
    },

    getDraft,
    clearDraft() {
      inputTextBox.value = "";
    },

    restoreDraft(draft: SendMessageRequest) {
      if (inputTextBox.value.trim() !== "") {
        return;
      }

      inputTextBox.value = draft.content;
      inputTextBox.focus();
    },

    onSend(callback: (draft: SendMessageRequest) => void) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        callback(getDraft());
      });
    },

    onRetry(callback: () => void) {
      retryHandler = callback;
    },

    setSending(sending: boolean) {
      sendButton.disabled = sending;
      sendButton.textContent = sending ? "Sending..." : "Send";
      form.setAttribute("aria-busy", String(sending));
    },

    showSendError(message: string | null) {
      const text = message?.trim() ?? "";
      errorElem.textContent = text;
      errorElem.hidden = text.length === 0;
    },

    displayConnect() {
      connectionElem.textContent = "Connected";
      connectionElem.classList.remove("disconnected");
      connectionElem.classList.add("connected");
      setRetryVisible(false);
    },

    displayDisconnect() {
      connectionElem.textContent = "Disconnected";
      connectionElem.classList.remove("connected");
      connectionElem.classList.add("disconnected");
      setRetryVisible(true);
    },

    displayConnecting() {
      connectionElem.classList.remove("connected", "disconnected");
      connectionElem.textContent = "Connecting...";
      setRetryVisible(false);
    },

    displayReconnecting() {
      connectionElem.classList.remove("connected", "disconnected");
      connectionElem.textContent = "Reconnecting...";
      setRetryVisible(false);
    },
  };
}

/**
 * Creates a message element for the renderer.
 *
 * @param message - ChatMessage type that was sent from the server
 * @returns DOM element representing the ChatMessage that was used in the parameter
 */
function createChatMessageNode(message: ChatMessage): HTMLDivElement {
  const result: HTMLDivElement = document.createElement("div");
  result.classList.add("chat-message");

  const username: HTMLDivElement = document.createElement("div");
  username.textContent = `From: ${message.sender}`;
  username.appendChild(createTimestamp(message.timestamp));

  const messageContent: HTMLParagraphElement = document.createElement("p");
  messageContent.classList.add("message-content");
  messageContent.textContent = message.content;

  result.appendChild(username);
  result.appendChild(messageContent);

  return result;
}

/**
 * @throws {Error} If a required element is not in the DOM.
 * @param selector - CSS selector
 * @returns the element used for the selector
 */
function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Required DOM element non-existent: "${selector}"`);
  }
  return element;
}

/**
 * Uses a `timestamp` field from a ChatMessage object to create a span to use
 * as a timestamp element.
 *
 * @param timestamp - Instant instance converted from Jackson to a string
 * @returns span element with normalized timestamp textContent
 */
function createTimestamp(timestamp: string): HTMLSpanElement {
  const timeStamp: HTMLSpanElement = document.createElement("span");
  timeStamp.classList.add("date-time");
  const parsed = formatTimestamp(timestamp);
  timeStamp.textContent = parsed ? ` | ${parsed.time} ${parsed.date}` : "";

  return timeStamp;
}
