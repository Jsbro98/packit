import type { ChatMessage } from "./types";
import { parseHistory } from "./validation";

/**
 * Fetches the current chat history from the server using the '/api/history' path.
 *
 * @throws {Error} If the response is non-OK or its body is not a JSON array.
 * @returns a Promise with the valid messages in server order (oldest first)
 */
export async function getMessageHistory(): Promise<ChatMessage[]> {
  const response = await fetch("/api/history", { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`Failed to fetch history: ${response.status}`);
  }

  const payload: unknown = await response.json();
  const history = parseHistory(payload);
  if (history === null) {
    throw new Error("History response was not an array");
  }

  return history;
}
