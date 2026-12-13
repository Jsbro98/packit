import type { Client, IFrame } from "@stomp/stompjs";
import { ReconnectionTimeMode } from "@stomp/stompjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONNECTION_TIMEOUT_MS,
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
} from "../src/config";
import { createStompClient, setClientHandler } from "../src/stomp";

interface FakeClient {
  active: boolean;
  activate: ReturnType<typeof vi.fn>;
  deactivate: ReturnType<typeof vi.fn>;
  onConnect?: (frame: IFrame) => void;
  onStompError?: (event: unknown) => void;
  onWebSocketError?: (event: unknown) => void;
  onWebSocketClose?: (event: CloseEvent) => void;
}

function createFakeClient(active = true): FakeClient {
  const fake: FakeClient = {
    active,
    activate: vi.fn(),
    deactivate: vi.fn(),
  };

  fake.activate.mockImplementation(() => {
    fake.active = true;
  });
  fake.deactivate.mockImplementation(async () => {
    fake.active = false;
  });

  return fake;
}

function asClient(fake: FakeClient): Client {
  return fake as unknown as Client;
}

function wire(fake: FakeClient, maxAttempts = 3) {
  const onConnect = vi.fn();
  const onDisconnect = vi.fn();
  const onReconnecting = vi.fn();
  const control = setClientHandler(
    asClient(fake),
    onConnect,
    onDisconnect,
    onReconnecting,
    { maxAttempts },
  );

  return { onConnect, onDisconnect, onReconnecting, control };
}

const frame = {} as IFrame;
const close = {} as CloseEvent;

describe("createStompClient", () => {
  it("configures capped exponential reconnects", () => {
    const client = createStompClient();

    expect(client.brokerURL).toBe("/ws");
    expect(client.connectionTimeout).toBe(CONNECTION_TIMEOUT_MS);
    expect(client.reconnectDelay).toBe(RECONNECT_BASE_DELAY_MS);
    expect(client.maxReconnectDelay).toBe(RECONNECT_MAX_DELAY_MS);
    expect(client.reconnectTimeMode).toBe(ReconnectionTimeMode.EXPONENTIAL);
  });
});

describe("setClientHandler", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports reconnecting for closes below the budget", () => {
    const fake = createFakeClient();
    const { onDisconnect, onReconnecting } = wire(fake, 3);

    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);

    expect(onReconnecting).toHaveBeenCalledTimes(2);
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(fake.deactivate).not.toHaveBeenCalled();
  });

  it("deactivates and reports disconnected when the budget is exhausted", async () => {
    const fake = createFakeClient();
    const { onDisconnect, onReconnecting } = wire(fake, 3);

    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);

    expect(onReconnecting).toHaveBeenCalledTimes(2);
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(fake.deactivate).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    expect(fake.active).toBe(false);
  });

  it("resets the budget after a successful connect", () => {
    const fake = createFakeClient();
    const { onConnect, onDisconnect, onReconnecting } = wire(fake, 3);

    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);
    fake.onConnect?.(frame);

    expect(onConnect).toHaveBeenCalledTimes(1);

    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);

    expect(onReconnecting).toHaveBeenCalledTimes(4);
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(fake.deactivate).not.toHaveBeenCalled();
  });

  it("retries with a fresh budget after exhaustion", async () => {
    const fake = createFakeClient();
    const { control, onDisconnect, onReconnecting } = wire(fake, 3);

    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);
    await Promise.resolve();

    expect(fake.active).toBe(false);

    control.retry();

    expect(fake.activate).toHaveBeenCalledTimes(1);
    expect(fake.active).toBe(true);

    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);
    fake.onWebSocketClose?.(close);
    await Promise.resolve();

    expect(onReconnecting).toHaveBeenCalledTimes(4);
    expect(onDisconnect).toHaveBeenCalledTimes(2);
    expect(fake.deactivate).toHaveBeenCalledTimes(2);
  });

  it("ignores retry while the client is active", () => {
    const fake = createFakeClient();
    const { control } = wire(fake, 3);

    control.retry();

    expect(fake.activate).not.toHaveBeenCalled();
  });

  it("does not count an intentional deactivate as a reconnect failure", () => {
    const fake = createFakeClient(false);
    const { onDisconnect, onReconnecting } = wire(fake, 3);

    fake.onWebSocketClose?.(close);

    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(onReconnecting).not.toHaveBeenCalled();
    expect(fake.deactivate).not.toHaveBeenCalled();
  });
});
