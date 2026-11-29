import { Client } from "@stomp/stompjs";
import type { OnConnectHandler } from "./types";

/**
 * Used to configure a STOMP client for STOMP operations
 *
 * @returns a STOMP client configured as needed
 */
export function createStompClient(): Client {
  const client = new Client();

  // using '/ws' for now to allow ngrok
  client.brokerURL = "/ws";

  return client;
}

/**
 * Wires logic for listening to the server to a STOMP client using a callback
 * Extra logic is used for error handling and closing of the WebSocket
 *
 * @param client - STOMP client
 * @param onConnectHandler - callback used for when a client connects
 * @param onDisconnectHandler - callback used when the client disconnects
 * @param onReconnectingHandler - callback used to indicate reconnect is possible
 */
export function setClientHandler(
  client: Client,
  onConnectHandler: OnConnectHandler,
  onDisconnectHandler: () => void,
  onReconnectingHandler: () => void,
): void {
  let failures: number = 0;

  client.onConnect = (frame) => {
    failures = 0; // reset on success
    return onConnectHandler(frame);
  };

  client.onStompError = (event) => {
    console.error("Stomp error: ", event);
  };

  client.onWebSocketError = (event) => {
    console.error("WebSocket error:", event);
  };

  client.onWebSocketClose = (event) => {
    console.log("WebSocket close:", event);
    failures++;

    if (client.active && failures < 3) {
      onReconnectingHandler();
    } else {
      onDisconnectHandler();
    }
  };
}
