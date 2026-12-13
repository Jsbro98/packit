/** Options controlling how `withRetries` backs off between attempts. */
export interface RetryOptions {
  /** Initial delay before the first retry. Doubles after each failure. Defaults to 100ms. */
  baseDelayMs?: number;
  /** Upper bound for any single backoff delay. Defaults to 2000ms. */
  maxDelayMs?: number;
  /** Fraction of the delay to randomize, 0-1. Defaults to 0.2. */
  jitterRatio?: number;
  /** Per-attempt timeout in milliseconds. No timeout when omitted or non-positive. */
  timeoutMs?: number;
}

/**
 * Retries an async operation, returning the first success or the last error.
 *
 * @remarks
 * Waits with exponential backoff plus jitter between attempts (capped at
 * `maxDelayMs`). All thrown values are normalized to `Error` so callers can
 * rely on `instanceof Error`.
 *
 * @param attempts - Max tries. Must be positive.
 * @param callback - Operation to run, called fresh on each try.
 * @param options - Optional backoff and timeout configuration.
 * @returns The result, or the last error if every attempt failed.
 * @throws {RangeError} If `attempts` is not positive.
 */
export async function withRetries<T>(
  attempts: number,
  callback: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T | Error> {
  if (attempts <= 0) {
    throw new RangeError("Retry count must be positive");
  }

  const baseDelayMs = options.baseDelayMs ?? 100;
  const maxDelayMs = options.maxDelayMs ?? 2000;
  const jitterRatio = clamp(options.jitterRatio ?? 0.2, 0, 1);
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await runAttempt(callback, options.timeoutMs);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      const isLastAttempt = attempt === attempts - 1;
      if (!isLastAttempt) {
        await sleep(nextDelay(attempt, baseDelayMs, maxDelayMs, jitterRatio));
      }
    }
  }

  return lastError ?? new Error("Retry attempts exhausted");
}

async function runAttempt<T>(
  callback: () => Promise<T>,
  timeoutMs: number | undefined,
): Promise<T> {
  if (timeoutMs === undefined || timeoutMs <= 0) {
    return callback();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      callback(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Operation timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function nextDelay(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  jitterRatio: number,
): number {
  const delay = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
  const jitter = delay * jitterRatio;
  return Math.max(0, delay - jitter + Math.random() * jitter * 2);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
