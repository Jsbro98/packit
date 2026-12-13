// @vitest-environment jsdom
import type { Client, IFrame } from "@stomp/stompjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createConnectionHandler,
  createOnSendHandler,
} from "../../src/handlers";
import { getMessageHistory } from "../../src/history";
import { createRenderer } from "../../src/render";
import { createSendTracker } from "../../src/sendTracker";
import type { ChatMessage } from "../../src/types";
import { loadAppDom } from "./dom";

vi.mock("../../src/history", () => ({
  getMessageHistory: vi.fn(),
}));

const mockedGetMessageHistory = vi.mocked(getMessageHistory);

type SubscriptionCallback = (frame: { body: string }) => void;

interface PublishedFrame {
  destination: string;
  body: string;
  headers?: Record<string, string>;
}

function message(
  id: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    timestamp: "2026-01-01T00:00:00Z",
    sender: "tester",
    content: `content-${id}`,
    ...overrides,
  };
}

function createFakeClient() {
  const subscriptions: {
    destination: string;
    callback: SubscriptionCallback;
    unsubscribe: ReturnType<typeof vi.fn>;
  }[] = [];
  const published: PublishedFrame[] = [];

  const fake = {
    connected: true,
    subscribe(destination: string, callback: SubscriptionCallback) {
      const unsubscribe = vi.fn();
      subscriptions.push({ destination, callback, unsubscribe });
      return { unsubscribe };
    },
    publish(frame: PublishedFrame) {
      published.push(frame);
    },
  };

  return {
    client: fake as unknown as Client,
    fake,
    subscriptions,
    published,
    emit(index: number, chatMessage: ChatMessage) {
      subscriptions[index]?.callback({ body: JSON.stringify(chatMessage) });
    },
  };
}

function byId<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }
  return element;
}

function submitMessage(sender: string, content: string): void {
  byId<HTMLInputElement>("#username").value = sender;
  byId<HTMLTextAreaElement>("#user-textbox").value = content;
  byId<HTMLFormElement>(".main-form").dispatchEvent(
    new Event("submit", { bubbles: true, cancelable: true }),
  );
}

describe("chat flow integration", () => {
  beforeEach(() => {
    loadAppDom();
    vi.clearAllMocks();
  });

  it("loads history, sends, confirms the echo, and ignores duplicates on reconnect", async () => {
    const historyMessage = message("history");
    const liveMessage = message("live");
    const sentMessage = message("sent", {
      sender: "alice",
      content: "hello",
    });

    mockedGetMessageHistory.mockResolvedValueOnce([historyMessage]);

    const { client, published, emit } = createFakeClient();
    const renderer = createRenderer();
    const tracker = createSendTracker({
      timeoutMs: 1000,
      onConfirmed: () => {
        renderer.setSending(false);
        renderer.showSendError(null);
      },
      onTimeout: (draft) => {
        renderer.setSending(false);
        renderer.showSendError("timeout");
        renderer.restoreDraft(draft);
      },
    });

    const connectionHandler = createConnectionHandler(
      client,
      renderer,
      tracker,
    );
    const sendHandler = createOnSendHandler(client, renderer, tracker);
    renderer.onSend(sendHandler);

    connectionHandler({} as IFrame);

    await vi.waitFor(() => {
      expect(document.querySelectorAll(".chat-message")).toHaveLength(1);
    });
    expect(byId<HTMLDivElement>("#connection").textContent).toBe("Connected");

    emit(0, liveMessage);
    expect(document.querySelectorAll(".chat-message")).toHaveLength(2);

    submitMessage("alice", "hello");

    expect(published).toEqual([
      {
        destination: "/app/send",
        body: JSON.stringify({ sender: "alice", content: "hello" }),
        headers: { "content-type": "application/json" },
      },
    ]);
    expect(byId<HTMLTextAreaElement>("#user-textbox").value).toBe("");
    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(true);

    emit(0, sentMessage);

    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(false);
    expect(byId<HTMLButtonElement>("#send-button").textContent).toBe("Send");
    expect(byId<HTMLDivElement>("#composer-error").hidden).toBe(true);
    expect(document.querySelectorAll(".chat-message")).toHaveLength(3);

    emit(0, sentMessage);
    expect(document.querySelectorAll(".chat-message")).toHaveLength(3);

    mockedGetMessageHistory.mockResolvedValueOnce([
      historyMessage,
      liveMessage,
      sentMessage,
    ]);
    connectionHandler({} as IFrame);

    await vi.waitFor(() => {
      expect(mockedGetMessageHistory).toHaveBeenCalledTimes(2);
    });
    expect(document.querySelectorAll(".chat-message")).toHaveLength(3);
    expect(byId<HTMLDivElement>("#connection").textContent).toBe("Connected");

    emit(1, message("after-reconnect"));
    await vi.waitFor(() => {
      expect(document.querySelectorAll(".chat-message")).toHaveLength(4);
    });
  });

  it("holds a pending send while reconnecting and confirms it from history", async () => {
    const sentMessage = message("saved-during-reconnect", {
      sender: "alice",
      content: "hello during reconnect",
    });
    mockedGetMessageHistory.mockResolvedValueOnce([]);

    const { client, fake } = createFakeClient();
    const renderer = createRenderer();
    const onConfirmed = vi.fn();
    const tracker = createSendTracker({
      timeoutMs: 30,
      onConfirmed: () => {
        onConfirmed();
        renderer.setSending(false);
        renderer.showSendError(null);
      },
      onTimeout: (draft) => {
        renderer.setSending(false);
        renderer.showSendError("timeout");
        renderer.restoreDraft(draft);
      },
    });

    const connectionHandler = createConnectionHandler(
      client,
      renderer,
      tracker,
    );
    renderer.onSend(createOnSendHandler(client, renderer, tracker));

    connectionHandler({} as IFrame);
    await vi.waitFor(() => {
      expect(mockedGetMessageHistory).toHaveBeenCalledTimes(1);
    });

    submitMessage("alice", "hello during reconnect");
    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(true);

    fake.connected = false;
    tracker.pause();
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(true);
    expect(byId<HTMLDivElement>("#composer-error").hidden).toBe(true);
    expect(byId<HTMLTextAreaElement>("#user-textbox").value).toBe("");

    mockedGetMessageHistory.mockResolvedValueOnce([sentMessage]);
    fake.connected = true;
    connectionHandler({} as IFrame);

    await vi.waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => {
      expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(false);
    });
    expect(byId<HTMLDivElement>("#composer-error").hidden).toBe(true);
    expect(byId<HTMLTextAreaElement>("#user-textbox").value).toBe("");
    expect(document.querySelectorAll(".chat-message")).toHaveLength(1);
  });

  it("does not let an older identical message confirm a new send", async () => {
    const oldMessage = message("old-lol", {
      sender: "alice",
      content: "lol",
    });
    const marker = message("marker", { sender: "bob", content: "marker" });
    mockedGetMessageHistory.mockResolvedValueOnce([oldMessage]);

    const { client, fake } = createFakeClient();
    const renderer = createRenderer();
    const onConfirmed = vi.fn();
    const tracker = createSendTracker({
      timeoutMs: 30,
      onConfirmed: () => {
        onConfirmed();
        renderer.setSending(false);
        renderer.showSendError(null);
      },
      onTimeout: (draft) => {
        renderer.setSending(false);
        renderer.showSendError("timeout");
        renderer.restoreDraft(draft);
      },
    });

    const connectionHandler = createConnectionHandler(
      client,
      renderer,
      tracker,
    );
    renderer.onSend(createOnSendHandler(client, renderer, tracker));

    connectionHandler({} as IFrame);
    await vi.waitFor(() => {
      expect(document.querySelectorAll(".chat-message")).toHaveLength(1);
    });

    submitMessage("alice", "lol");
    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(true);

    fake.connected = false;
    tracker.pause();
    mockedGetMessageHistory.mockResolvedValueOnce([oldMessage, marker]);
    fake.connected = true;
    connectionHandler({} as IFrame);

    await vi.waitFor(() => {
      expect(document.querySelectorAll(".chat-message")).toHaveLength(2);
    });
    await vi.waitFor(() => {
      expect(byId<HTMLDivElement>("#composer-error").textContent).toBe(
        "timeout",
      );
    });

    expect(onConfirmed).not.toHaveBeenCalled();
    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(false);
    expect(byId<HTMLTextAreaElement>("#user-textbox").value).toBe("lol");
  });

  it("shows validation feedback when the draft is empty", async () => {
    mockedGetMessageHistory.mockResolvedValueOnce([]);

    const { client, published } = createFakeClient();
    const renderer = createRenderer();
    const tracker = createSendTracker({
      timeoutMs: 1000,
      onTimeout: vi.fn(),
    });

    const connectionHandler = createConnectionHandler(
      client,
      renderer,
      tracker,
    );
    renderer.onSend(createOnSendHandler(client, renderer, tracker));
    connectionHandler({} as IFrame);

    submitMessage("alice", "   ");

    expect(published).toHaveLength(0);
    expect(byId<HTMLDivElement>("#composer-error").hidden).toBe(false);
    expect(byId<HTMLDivElement>("#composer-error").textContent).toBe(
      "Enter a username and a message.",
    );
  });

  it("confirms a pending send when it appears in history after reconnecting", async () => {
    const sentMessage = message("saved-while-disconnected", {
      sender: "alice",
      content: "hello again",
    });
    mockedGetMessageHistory.mockResolvedValueOnce([]);

    const { client } = createFakeClient();
    const renderer = createRenderer();
    const tracker = createSendTracker({
      timeoutMs: 1000,
      onConfirmed: () => {
        renderer.setSending(false);
        renderer.showSendError(null);
      },
      onTimeout: (draft) => {
        renderer.setSending(false);
        renderer.showSendError("timeout");
        renderer.restoreDraft(draft);
      },
    });

    const connectionHandler = createConnectionHandler(
      client,
      renderer,
      tracker,
    );
    const sendHandler = createOnSendHandler(client, renderer, tracker);
    renderer.onSend(sendHandler);

    connectionHandler({} as IFrame);
    await vi.waitFor(() => {
      expect(mockedGetMessageHistory).toHaveBeenCalledTimes(1);
    });

    submitMessage("alice", "hello again");
    expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(true);

    mockedGetMessageHistory.mockResolvedValueOnce([sentMessage]);
    connectionHandler({} as IFrame);

    await vi.waitFor(() => {
      expect(byId<HTMLButtonElement>("#send-button").disabled).toBe(false);
    });
    expect(byId<HTMLButtonElement>("#send-button").textContent).toBe("Send");
    expect(byId<HTMLDivElement>("#composer-error").hidden).toBe(true);
    expect(document.querySelectorAll(".chat-message")).toHaveLength(1);
    expect(document.querySelector(".message-content")?.textContent).toBe(
      "hello again",
    );
  });
});
