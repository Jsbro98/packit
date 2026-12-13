import type { Client, IFrame } from "@stomp/stompjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createConnectionHandler, createOnSendHandler } from "../src/handlers";
import { getMessageHistory } from "../src/history";
import type { SendTracker } from "../src/sendTracker";
import type { ChatMessage, Renderer, SendMessageRequest } from "../src/types";

vi.mock("../src/history", () => ({
  getMessageHistory: vi.fn(),
}));

const mockedGetMessageHistory = vi.mocked(getMessageHistory);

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

type SubscriptionCallback = (frame: { body: string }) => void;

interface FakeSubscription {
  destination: string;
  callback: SubscriptionCallback;
  unsubscribe: ReturnType<typeof vi.fn>;
}

interface PublishedFrame {
  destination: string;
  body: string;
  headers?: Record<string, string>;
}

function createFakeClient(
  options: { connected?: boolean; failPublish?: boolean } = {},
) {
  const subscriptions: FakeSubscription[] = [];
  const published: PublishedFrame[] = [];

  const fake = {
    connected: options.connected ?? true,
    subscribe(destination: string, callback: SubscriptionCallback) {
      const unsubscribe = vi.fn();
      subscriptions.push({ destination, callback, unsubscribe });
      return { unsubscribe };
    },
    publish(frame: PublishedFrame) {
      if (options.failPublish) {
        throw new Error("publish failed");
      }
      published.push(frame);
    },
  };

  return {
    client: fake as unknown as Client,
    published,
    subscriptions,
    emit(index: number, chatMessage: ChatMessage) {
      subscriptions[index]?.callback({ body: JSON.stringify(chatMessage) });
    },
    emitRaw(index: number, body: string) {
      subscriptions[index]?.callback({ body });
    },
  };
}

function createFakeRenderer() {
  const appended: ChatMessage[] = [];
  const history: ChatMessage[][] = [];
  const errorMessages: (string | null)[] = [];
  const sendingStates: boolean[] = [];
  const restoredDrafts: SendMessageRequest[] = [];
  const calls = {
    connect: 0,
    disconnect: 0,
    connecting: 0,
    reconnecting: 0,
    cleared: 0,
  };
  let submit: ((draft: SendMessageRequest) => void) | undefined;

  const renderer: Renderer = {
    appendToChat(chatMessage) {
      appended.push(chatMessage);
    },
    appendHistory(messages) {
      history.push(messages);
    },
    getDraft() {
      return { sender: "tester", content: "hello" };
    },
    clearDraft() {
      calls.cleared += 1;
    },
    restoreDraft(draft) {
      restoredDrafts.push(draft);
    },
    onSend(callback) {
      submit = callback;
    },
    onRetry() {},
    setSending(sending) {
      sendingStates.push(sending);
    },
    showSendError(errorMessage) {
      errorMessages.push(errorMessage);
    },
    displayConnect() {
      calls.connect += 1;
    },
    displayDisconnect() {
      calls.disconnect += 1;
    },
    displayConnecting() {
      calls.connecting += 1;
    },
    displayReconnecting() {
      calls.reconnecting += 1;
    },
  };

  return {
    renderer,
    appended,
    history,
    errorMessages,
    sendingStates,
    restoredDrafts,
    calls,
    getSubmit: () => submit,
  };
}

function createFakeTracker() {
  const tracked: SendMessageRequest[] = [];
  const confirmed: ChatMessage[] = [];
  const lifecycle = { pause: 0, resume: 0 };
  let pending = false;

  const tracker: SendTracker = {
    track(draft) {
      tracked.push(draft);
      pending = true;
    },
    confirm(chatMessage) {
      confirmed.push(chatMessage);
      pending = false;
    },
    hasPending: () => pending,
    pause() {
      lifecycle.pause += 1;
    },
    resume() {
      lifecycle.resume += 1;
    },
    cancelAll() {
      pending = false;
    },
  };

  return {
    tracker,
    tracked,
    confirmed,
    lifecycle,
    setPending(value: boolean) {
      pending = value;
    },
  };
}

const frame = {} as IFrame;
const draft: SendMessageRequest = { sender: "tester", content: "hello" };

describe("createConnectionHandler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("buffers live messages until history loads, then appends merged history", async () => {
    let resolveHistory!: (messages: ChatMessage[]) => void;
    mockedGetMessageHistory.mockReturnValue(
      new Promise<ChatMessage[]>((resolve) => {
        resolveHistory = resolve;
      }),
    );

    const { client, emit } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker, confirmed, lifecycle } = createFakeTracker();
    const handler = createConnectionHandler(client, fake.renderer, tracker);

    handler(frame);
    emit(0, message("live"));

    expect(fake.history).toHaveLength(0);
    expect(confirmed.map((entry) => entry.id)).toEqual(["live"]);
    expect(lifecycle.resume).toBe(0);

    resolveHistory([message("hist")]);

    await vi.waitFor(() => expect(fake.history).toHaveLength(1));
    expect(fake.history[0].map((entry) => entry.id)).toEqual(["hist", "live"]);
    expect(fake.appended).toHaveLength(0);
    expect(fake.calls.connect).toBe(1);
    expect(lifecycle.resume).toBe(1);
  });

  it("does not reconfirm from history messages that were already seen", async () => {
    const old = message("old", { sender: "tester", content: "hello" });
    mockedGetMessageHistory
      .mockResolvedValueOnce([old])
      .mockResolvedValueOnce([old]);

    const { client } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker, confirmed } = createFakeTracker();
    const handler = createConnectionHandler(client, fake.renderer, tracker);

    handler(frame);
    await vi.waitFor(() => expect(fake.history).toHaveLength(1));
    expect(confirmed.map((entry) => entry.id)).toEqual(["old"]);

    handler(frame);
    await vi.waitFor(() => expect(fake.history).toHaveLength(2));
    expect(confirmed.map((entry) => entry.id)).toEqual(["old"]);
  });

  it("sorts merged history and buffer oldest-first", async () => {
    mockedGetMessageHistory.mockResolvedValue([
      message("late", { timestamp: "2026-01-01T00:00:03Z" }),
      message("early", { timestamp: "2026-01-01T00:00:01Z" }),
    ]);

    const { client, emit } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker } = createFakeTracker();
    const handler = createConnectionHandler(client, fake.renderer, tracker);

    handler(frame);
    emit(0, message("mid", { timestamp: "2026-01-01T00:00:02Z" }));

    await vi.waitFor(() => expect(fake.history).toHaveLength(1));
    expect(fake.history[0].map((entry) => entry.id)).toEqual([
      "early",
      "mid",
      "late",
    ]);
  });

  it("ignores stale history and old subscriptions after a reconnect", async () => {
    let resolveFirst!: (messages: ChatMessage[]) => void;
    let resolveSecond!: (messages: ChatMessage[]) => void;
    mockedGetMessageHistory
      .mockReturnValueOnce(
        new Promise<ChatMessage[]>((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<ChatMessage[]>((resolve) => {
          resolveSecond = resolve;
        }),
      );

    const { client, subscriptions, emit } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker } = createFakeTracker();
    const handler = createConnectionHandler(client, fake.renderer, tracker);

    handler(frame);
    handler(frame);

    expect(subscriptions).toHaveLength(2);
    expect(subscriptions[1].destination).toBe("/topic/messages");

    resolveFirst([message("stale")]);
    await Promise.resolve();
    await Promise.resolve();

    expect(fake.history).toHaveLength(0);

    emit(0, message("old"));
    expect(fake.appended).toHaveLength(0);

    resolveSecond([message("fresh")]);
    await vi.waitFor(() => expect(fake.history).toHaveLength(1));
    expect(fake.history[0].map((entry) => entry.id)).toEqual(["fresh"]);

    emit(1, message("live"));
    expect(fake.appended.map((entry) => entry.id)).toEqual(["live"]);
  });

  it("flushes the buffer and goes live when history fails after retries", async () => {
    vi.useFakeTimers();
    mockedGetMessageHistory.mockRejectedValue(new Error("down"));

    const { client, emit } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker } = createFakeTracker();
    const handler = createConnectionHandler(client, fake.renderer, tracker);

    handler(frame);
    emit(0, message("buffered"));

    await vi.runAllTimersAsync();

    expect(fake.history).toHaveLength(1);
    expect(fake.history[0].map((entry) => entry.id)).toEqual(["buffered"]);

    emit(0, message("live"));
    expect(fake.appended.map((entry) => entry.id)).toEqual(["live"]);
  });

  it("skips malformed frames and payloads instead of throwing", async () => {
    mockedGetMessageHistory.mockResolvedValue([]);

    const { client, emit, emitRaw } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker } = createFakeTracker();
    const handler = createConnectionHandler(client, fake.renderer, tracker);

    handler(frame);
    await vi.waitFor(() => expect(fake.history).toHaveLength(1));

    expect(() => emitRaw(0, "{not json")).not.toThrow();
    emitRaw(0, JSON.stringify({ id: "" }));

    expect(fake.appended).toHaveLength(0);
    expect(vi.mocked(console.error)).toHaveBeenCalled();

    emit(0, message("ok"));
    expect(fake.appended.map((entry) => entry.id)).toEqual(["ok"]);
  });
});

describe("createOnSendHandler", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publishes with JSON content type, tracks the send, and clears the draft", () => {
    const { client, published } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker, tracked } = createFakeTracker();
    const onSend = createOnSendHandler(client, fake.renderer, tracker);

    onSend(draft);

    expect(published).toEqual([
      {
        destination: "/app/send",
        body: JSON.stringify(draft),
        headers: { "content-type": "application/json" },
      },
    ]);
    expect(tracked).toEqual([draft]);
    expect(fake.calls.cleared).toBe(1);
    expect(fake.sendingStates).toEqual([true]);
    expect(fake.errorMessages).toEqual([null]);
  });

  it("ignores a new send while one is pending", () => {
    const { client, published } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker, setPending } = createFakeTracker();
    setPending(true);

    const onSend = createOnSendHandler(client, fake.renderer, tracker);
    onSend(draft);

    expect(published).toHaveLength(0);
  });

  it("rejects a blank draft", () => {
    const { client, published } = createFakeClient();
    const fake = createFakeRenderer();
    const { tracker, tracked } = createFakeTracker();
    const onSend = createOnSendHandler(client, fake.renderer, tracker);

    onSend({ sender: " ", content: "hello" });

    expect(published).toHaveLength(0);
    expect(tracked).toHaveLength(0);
    expect(fake.errorMessages.at(-1)).toBe("Enter a username and a message.");
  });

  it("restores the draft and reports the problem when disconnected", () => {
    const { client, published } = createFakeClient({ connected: false });
    const fake = createFakeRenderer();
    const { tracker, tracked } = createFakeTracker();
    const onSend = createOnSendHandler(client, fake.renderer, tracker);

    onSend(draft);

    expect(published).toHaveLength(0);
    expect(tracked).toHaveLength(0);
    expect(fake.errorMessages.at(-1)).toBe(
      "Not connected. Retry the connection.",
    );
    expect(fake.restoredDrafts).toEqual([draft]);
  });

  it("recovers when publish throws", () => {
    const { client, published } = createFakeClient({ failPublish: true });
    const fake = createFakeRenderer();
    const { tracker, tracked } = createFakeTracker();
    const onSend = createOnSendHandler(client, fake.renderer, tracker);

    onSend(draft);

    expect(published).toHaveLength(0);
    expect(tracked).toHaveLength(0);
    expect(fake.sendingStates).toEqual([true, false]);
    expect(fake.restoredDrafts).toEqual([draft]);
    expect(fake.errorMessages.at(-1)).toBe(
      "Could not send message. Try again.",
    );
  });
});
