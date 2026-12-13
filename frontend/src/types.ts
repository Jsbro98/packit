import type { IFrame } from "@stomp/stompjs";

/** Payload the client sends to `/app/send`. */
export interface SendMessageRequest {
  sender: string;
  content: string;
}

/** A chat message as broadcast by the server. Mirrors the backend `ChatMessage` record. */
export interface ChatMessage {
  /** UUID assigned by the server. Unique per message, safe for deduping. */
  id: string;
  /** ISO-8601 instant stamped by the server. Parse with `new Date(...)`. */
  timestamp: string;
  sender: string;
  content: string;
}

/** DOM object for the chat UI handling. Holds no connection logic. */
export interface Renderer {
  /** Appends one live message to the end of the chat. */
  appendToChat(message: ChatMessage): void;
  /** Appends a batch of messages, oldest first. */
  appendHistory(messages: ChatMessage[]): void;
  /** Reads the current username and message box, trimmed. */
  getDraft(): SendMessageRequest;
  /** Empties the message box (not the username). */
  clearDraft(): void;
  /** Restores a draft's content when the message box is still empty. */
  restoreDraft(draft: SendMessageRequest): void;
  /** Registers the send handler. Called for every submit; the handler validates empty fields. */
  onSend(callback: (draft: SendMessageRequest) => void): void;
  /** Registers the retry handler used by the connection status control. */
  onRetry(callback: () => void): void;
  /** Disables the send button and marks the form busy while a send is pending. */
  setSending(sending: boolean): void;
  /** Shows or clears the inline send error message. */
  showSendError(message: string | null): void;
  /** Changes connection div to say `connected` and display a green circle. */
  displayConnect(): void;
  /** Changes connection div to say `disconnected` and display a red circle. */
  displayDisconnect(): void;
  /** Changes connection div to say `connecting...` and display a yellow circle. */
  displayConnecting(): void;
  /** Changes connection div to say `reconnecting...` and display a yellow circle. */
  displayReconnecting(): void;
}

/** Runs on every (re)connect, not just the first. */
export type OnConnectHandler = (frame: IFrame) => void;
export type OnSendHandler = (draft: SendMessageRequest) => void;
