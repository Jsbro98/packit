/** Maximum number of chat messages kept in the DOM. Mirrors the server's in-memory window. */
export const MAX_RENDERED_MESSAGES = 50;

/** How many times history is fetched before giving up. */
export const HISTORY_FETCH_ATTEMPTS = 5;

/** Backoff settings for history fetch retries. */
export const HISTORY_RETRY_BASE_DELAY_MS = 100;
export const HISTORY_RETRY_MAX_DELAY_MS = 2000;

/** Per-attempt timeout for a history fetch. */
export const HISTORY_FETCH_TIMEOUT_MS = 5000;

/** How long to wait for the server echo before treating a send as unconfirmed. */
export const SEND_CONFIRM_TIMEOUT_MS = 8000;

/** STOMP connection tuning. */
export const MAX_RECONNECT_ATTEMPTS = readPositiveInteger(
  "VITE_MAX_RECONNECT_ATTEMPTS",
  6,
);
export const RECONNECT_BASE_DELAY_MS = readPositiveNumber(
  "VITE_RECONNECT_BASE_DELAY_MS",
  1000,
);
export const RECONNECT_MAX_DELAY_MS = readPositiveNumber(
  "VITE_RECONNECT_MAX_DELAY_MS",
  15000,
);
export const CONNECTION_TIMEOUT_MS = readPositiveNumber(
  "VITE_CONNECTION_TIMEOUT_MS",
  10000,
);

function readPositiveNumber(name: string, fallback: number): number {
  const raw = import.meta.env[name] as string | undefined;
  if (!raw) {
    return fallback;
  }

  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function readPositiveInteger(name: string, fallback: number): number {
  return Math.max(1, Math.floor(readPositiveNumber(name, fallback)));
}
