import { afterEach, describe, expect, it, vi } from "vitest";
import { withRetries } from "../src/retry";

const noDelay = { baseDelayMs: 0, jitterRatio: 0 };

describe("withRetries", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns the first successful result without retrying", async () => {
    const callback = vi.fn().mockResolvedValue("ok");

    await expect(withRetries(3, callback, noDelay)).resolves.toBe("ok");
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("retries until a call succeeds", async () => {
    const callback = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce("ok");

    await expect(withRetries(3, callback, noDelay)).resolves.toBe("ok");
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("returns the last error when every attempt fails", async () => {
    const lastError = new Error("last");
    const callback = vi
      .fn()
      .mockRejectedValueOnce(new Error("first"))
      .mockRejectedValueOnce(lastError);

    await expect(withRetries(2, callback, noDelay)).resolves.toBe(lastError);
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("normalizes non-Error throws into Errors", async () => {
    const callback = vi.fn().mockRejectedValue("nope");

    const result = await withRetries(1, callback, noDelay);

    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toBe("nope");
  });

  it("throws a RangeError when attempts is not positive", async () => {
    await expect(withRetries(0, vi.fn(), noDelay)).rejects.toBeInstanceOf(
      RangeError,
    );
  });

  it("uses deterministic exponential backoff when jitter is disabled", async () => {
    vi.useFakeTimers();
    const callback = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce("ok");

    const promise = withRetries(2, callback, {
      baseDelayMs: 100,
      maxDelayMs: 1000,
      jitterRatio: 0,
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(callback).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe("ok");
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("caps the backoff delay at maxDelayMs", async () => {
    vi.useFakeTimers();
    const callback = vi
      .fn()
      .mockRejectedValueOnce(new Error("one"))
      .mockRejectedValueOnce(new Error("two"))
      .mockResolvedValueOnce("ok");

    const promise = withRetries(3, callback, {
      baseDelayMs: 100,
      maxDelayMs: 150,
      jitterRatio: 0,
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(callback).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(150);
    await expect(promise).resolves.toBe("ok");
    expect(callback).toHaveBeenCalledTimes(3);
  });

  it("returns a timeout error when an attempt exceeds timeoutMs", async () => {
    vi.useFakeTimers();
    const callback = vi.fn(() => new Promise<string>(() => {}));

    const promise = withRetries(1, callback, {
      baseDelayMs: 0,
      jitterRatio: 0,
      timeoutMs: 50,
    });

    await vi.advanceTimersByTimeAsync(50);
    const result = await promise;

    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain("timed out");
  });
});
