import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSendTracker } from "../src/sendTracker";
import type { ChatMessage, SendMessageRequest } from "../src/types";

const draft: SendMessageRequest = { sender: "tester", content: "hello" };

function echoed(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "id-1",
    timestamp: "2026-01-01T00:00:00Z",
    sender: draft.sender,
    content: draft.content,
    ...overrides,
  };
}

describe("createSendTracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("confirms a pending send when the matching echo arrives", async () => {
    const onConfirmed = vi.fn();
    const onTimeout = vi.fn();
    const tracker = createSendTracker({
      timeoutMs: 100,
      onConfirmed,
      onTimeout,
    });

    tracker.track(draft);
    expect(tracker.hasPending()).toBe(true);

    tracker.confirm(echoed());
    expect(onConfirmed).toHaveBeenCalledWith(draft);
    expect(tracker.hasPending()).toBe(false);

    await vi.advanceTimersByTimeAsync(100);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("reports a timeout and clears the pending send", async () => {
    const onTimeout = vi.fn();
    const tracker = createSendTracker({ timeoutMs: 100, onTimeout });

    tracker.track(draft);
    await vi.advanceTimersByTimeAsync(100);

    expect(onTimeout).toHaveBeenCalledWith(draft);
    expect(tracker.hasPending()).toBe(false);
  });

  it("holds the timeout while paused and restarts it on resume", async () => {
    const onTimeout = vi.fn();
    const tracker = createSendTracker({ timeoutMs: 100, onTimeout });

    tracker.track(draft);
    await vi.advanceTimersByTimeAsync(50);
    tracker.pause();
    await vi.advanceTimersByTimeAsync(200);

    expect(onTimeout).not.toHaveBeenCalled();
    expect(tracker.hasPending()).toBe(true);

    tracker.resume();
    await vi.advanceTimersByTimeAsync(100);

    expect(onTimeout).toHaveBeenCalledWith(draft);
    expect(tracker.hasPending()).toBe(false);
  });

  it("can confirm while paused without firing a later timeout", async () => {
    const onConfirmed = vi.fn();
    const onTimeout = vi.fn();
    const tracker = createSendTracker({
      timeoutMs: 100,
      onConfirmed,
      onTimeout,
    });

    tracker.track(draft);
    tracker.pause();
    tracker.confirm(echoed());

    expect(onConfirmed).toHaveBeenCalledWith(draft);
    expect(tracker.hasPending()).toBe(false);

    tracker.resume();
    await vi.advanceTimersByTimeAsync(100);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("matches identical sends FIFO", () => {
    const onConfirmed = vi.fn();
    const tracker = createSendTracker({
      timeoutMs: 100,
      onConfirmed,
      onTimeout: vi.fn(),
    });

    tracker.track(draft);
    tracker.track({ ...draft });

    tracker.confirm(echoed({ id: "first" }));
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(tracker.hasPending()).toBe(true);

    tracker.confirm(echoed({ id: "second" }));
    expect(onConfirmed).toHaveBeenCalledTimes(2);
    expect(tracker.hasPending()).toBe(false);
  });

  it("ignores echoes that do not match a pending send", async () => {
    const onConfirmed = vi.fn();
    const onTimeout = vi.fn();
    const tracker = createSendTracker({
      timeoutMs: 100,
      onConfirmed,
      onTimeout,
    });

    tracker.track(draft);
    tracker.confirm(echoed({ content: "different" }));

    expect(onConfirmed).not.toHaveBeenCalled();
    expect(tracker.hasPending()).toBe(true);

    await vi.advanceTimersByTimeAsync(100);
    expect(onTimeout).toHaveBeenCalledWith(draft);
  });

  it("cancelAll clears timers without firing timeouts", async () => {
    const onTimeout = vi.fn();
    const tracker = createSendTracker({ timeoutMs: 100, onTimeout });

    tracker.track(draft);
    tracker.cancelAll();

    expect(tracker.hasPending()).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
