import { Client, ReconnectionTimeMode } from "@stomp/stompjs";
import {
  CONNECTION_TIMEOUT_MS,
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
} from "./config";
import type { OnConnectHandler } from "./types";

interface ReconnectOptions {
  /** Maximum number of failed connection closes before giving up. */
  maxAttempts: number;
}

export interface ReconnectControl {
  /** Restarts the connection after the retry budget was exhausted. */
  retry(): void;
}

/**
 * Used to configure a STOMP client for STOMP operations.
 *
 * @returns a STOMP client configured as needed
 */
export function createStompClient(): Client {
  return new Client({
    // using '/ws' for now to allow ngrok
    brokerURL: "/ws",
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    reconnectDelay: RECONNECT_BASE_DELAY_MS,
    maxReconnectDelay: RECONNECT_MAX_DELAY_MS,
    reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
    debug: () => {},
  });
}

/**
 * Wires server-listening logic to a STOMP client using callbacks.
 *
 * @remarks
 * The library keeps retrying while the client is active, so a close while
 * active means "reconnecting" rather than a terminal disconnect. Reconnection
 * stops after `maxAttempts` failed closes; the user can restart it with the
 * returned control. The disconnected state is also reported after an explicit
 * deactivate.
 *
 * @param client - STOMP client
 * @param onConnectHandler - callback used for when a client connects
 * @param onDisconnectHandler - callback used when reconnection stops or the client is deactivated
 * @param onReconnectingHandler - callback used while retries continue
 * @param options - reconnect budget configuration
 * @returns A control used to retry after the budget is exhausted
 */
export function setClientHandler(
  client: Client,
  onConnectHandler: OnConnectHandler,
  onDisconnectHandler: () => void,
  onReconnectingHandler: () => void,
  options: ReconnectOptions,
): ReconnectControl {
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts));
  let attempts = 0;

  client.onConnect = (frame) => {
    attempts = 0;
    onConnectHandler(frame);
  };

  client.onStompError = (event) => {
    console.error("Stomp error:", event);
  };

  client.onWebSocketError = (event) => {
    console.error("WebSocket error:", event);
  };

  client.onWebSocketClose = (event) => {
    console.log("WebSocket close:", event);

    if (!client.active) {
      onDisconnectHandler();
      return;
    }

    attempts += 1;
    if (attempts >= maxAttempts) {
      console.warn(
        `Reconnection stopped after ${attempts} failed connection attempts.`,
      );
      client.deactivate().catch((error) => {
        console.error("Failed to stop reconnection attempts:", error);
      });
      onDisconnectHandler();
      return;
    }

    onReconnectingHandler();
  };

  return {
    retry() {
      if (client.active) {
        return;
      }

      attempts = 0;
      client.activate();
    },
  };
}
