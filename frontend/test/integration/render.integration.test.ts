// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRenderer } from "../../src/render";
import type { ChatMessage, SendMessageRequest } from "../../src/types";
import { loadAppDom } from "./dom";

function message(id: string, content = `content-${id}`): ChatMessage {
  return {
    id,
    timestamp: "2026-01-01T00:00:00Z",
    sender: "tester",
    content,
  };
}

function byId<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }
  return element;
}

describe("renderer integration", () => {
  beforeEach(() => {
    loadAppDom();
  });

  it("shows the retry control only while disconnected", () => {
    const renderer = createRenderer();
    const connection = byId<HTMLDivElement>("#connection");
    const retryButton = byId<HTMLButtonElement>("#retry-button");
    const onRetry = vi.fn();

    renderer.onRetry(onRetry);
    expect(retryButton.hidden).toBe(true);

    renderer.displayConnecting();
    expect(connection.textContent).toBe("Connecting...");
    expect(retryButton.hidden).toBe(true);

    renderer.displayReconnecting();
    expect(connection.textContent).toBe("Reconnecting...");
    expect(retryButton.hidden).toBe(true);

    renderer.displayDisconnect();
    expect(connection.textContent).toBe("Disconnected");
    expect(retryButton.hidden).toBe(false);

    retryButton.click();
    expect(onRetry).toHaveBeenCalledTimes(1);

    renderer.displayConnect();
    expect(connection.textContent).toBe("Connected");
    expect(retryButton.hidden).toBe(true);
  });

  it("deduplicates and caps the real DOM at the message-window size", () => {
    const renderer = createRenderer();
    const messages = Array.from({ length: 55 }, (_, index) =>
      message(`m${index}`),
    );

    renderer.appendHistory(messages);

    let nodes = [...document.querySelectorAll<HTMLElement>(".chat-message")];
    expect(nodes).toHaveLength(50);
    expect(nodes[0].textContent).toContain("content-m5");
    expect(nodes.at(-1)?.textContent).toContain("content-m54");

    renderer.appendToChat(messages[54]);
    nodes = [...document.querySelectorAll<HTMLElement>(".chat-message")];
    expect(nodes).toHaveLength(50);

    renderer.appendToChat(message("newest"));
    nodes = [...document.querySelectorAll<HTMLElement>(".chat-message")];
    expect(nodes).toHaveLength(50);
    expect(nodes[0].textContent).toContain("content-m6");
    expect(nodes.at(-1)?.textContent).toContain("newest");
  });

  it("wires composer draft, sending, and error state to the real DOM", () => {
    const renderer = createRenderer();
    const form = byId<HTMLFormElement>(".main-form");
    const username = byId<HTMLInputElement>("#username");
    const textbox = byId<HTMLTextAreaElement>("#user-textbox");
    const sendButton = byId<HTMLButtonElement>("#send-button");
    const error = byId<HTMLDivElement>("#composer-error");

    username.value = " alice ";
    textbox.value = " hello ";
    expect(renderer.getDraft()).toEqual({ sender: "alice", content: "hello" });

    const submitted: SendMessageRequest[] = [];
    renderer.onSend((draft) => submitted.push(draft));

    username.value = "alice";
    textbox.value = "hello";
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    expect(submitted).toEqual([{ sender: "alice", content: "hello" }]);

    textbox.value = "   ";
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    expect(submitted).toEqual([
      { sender: "alice", content: "hello" },
      { sender: "alice", content: "" },
    ]);

    renderer.clearDraft();
    expect(textbox.value).toBe("");
    expect(username.value).toBe("alice");

    renderer.restoreDraft({ sender: "alice", content: "restored" });
    expect(textbox.value).toBe("restored");
    expect(document.activeElement).toBe(textbox);

    renderer.restoreDraft({ sender: "alice", content: "ignored" });
    expect(textbox.value).toBe("restored");

    renderer.setSending(true);
    expect(sendButton.disabled).toBe(true);
    expect(sendButton.textContent).toBe("Sending...");
    expect(form.getAttribute("aria-busy")).toBe("true");

    renderer.setSending(false);
    expect(sendButton.disabled).toBe(false);
    expect(sendButton.textContent).toBe("Send");

    renderer.showSendError("boom");
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe("boom");

    renderer.showSendError(null);
    expect(error.hidden).toBe(true);
  });
});
