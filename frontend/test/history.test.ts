import { afterEach, describe, expect, it, vi } from "vitest";
import { getMessageHistory } from "../src/history";
import type { ChatMessage } from "../src/types";

const sample: ChatMessage[] = [
  {
    id: "1",
    timestamp: "2026-01-01T00:00:00Z",
    sender: "tester",
    content: "hello",
  },
];

function stubFetch(response: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("getMessageHistory", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches history without caching and returns valid messages", async () => {
    const fetchMock = stubFetch({
      ok: true,
      json: () => Promise.resolve(sample),
    });

    await expect(getMessageHistory()).resolves.toEqual(sample);
    expect(fetchMock).toHaveBeenCalledWith("/api/history", {
      cache: "no-store",
    });
  });

  it("throws when the response is not ok", async () => {
    stubFetch({
      ok: false,
      status: 500,
      json: () => Promise.resolve([]),
    });

    await expect(getMessageHistory()).rejects.toThrow(
      "Failed to fetch history: 500",
    );
  });

  it("throws when the payload is not an array", async () => {
    stubFetch({
      ok: true,
      json: () => Promise.resolve({ messages: sample }),
    });

    await expect(getMessageHistory()).rejects.toThrow(
      "History response was not an array",
    );
  });

  it("drops malformed history entries", async () => {
    stubFetch({
      ok: true,
      json: () => Promise.resolve([...sample, { id: "" }, "nope"]),
    });

    await expect(getMessageHistory()).resolves.toEqual(sample);
  });

  it("propagates malformed JSON failures", async () => {
    stubFetch({
      ok: true,
      json: () => Promise.reject(new SyntaxError("bad json")),
    });

    await expect(getMessageHistory()).rejects.toBeInstanceOf(SyntaxError);
  });
});
