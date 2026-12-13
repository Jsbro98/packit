import { describe, expect, it } from "vitest";
import { createMessageWindow } from "../src/messageWindow";
import type { ChatMessage } from "../src/types";

function message(id: string): ChatMessage {
  return {
    id,
    timestamp: "2026-01-01T00:00:00Z",
    sender: "tester",
    content: `content-${id}`,
  };
}

describe("createMessageWindow", () => {
  it("deduplicates by id", () => {
    const window = createMessageWindow(10);

    expect(window.offer(message("a"))).not.toBeNull();
    expect(window.offer(message("a"))).toBeNull();
    expect(window.size()).toBe(1);
  });

  it("evicts oldest ids once the cap is exceeded", () => {
    const window = createMessageWindow(2);

    window.offer(message("a"));
    const result = window.offer(message("b"));
    const overflow = window.offer(message("c"));

    expect(result?.evictedIds).toEqual([]);
    expect(overflow?.evictedIds).toEqual(["a"]);
    expect(window.ids()).toEqual(["b", "c"]);
  });

  it("allows an evicted id to be offered again", () => {
    const window = createMessageWindow(1);

    window.offer(message("a"));
    window.offer(message("b"));
    expect(window.offer(message("a"))).not.toBeNull();
    expect(window.ids()).toEqual(["a"]);
  });

  it("aggregates accepted messages and evictions across a batch", () => {
    const window = createMessageWindow(2);

    const result = window.offerAll([
      message("a"),
      message("b"),
      message("a"),
      message("c"),
    ]);

    expect(result.accepted.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(result.evictedIds).toEqual(["a"]);
    expect(window.ids()).toEqual(["b", "c"]);
  });

  it("rejects invalid caps", () => {
    expect(() => createMessageWindow(0)).toThrow(RangeError);
    expect(() => createMessageWindow(-1)).toThrow(RangeError);
    expect(() => createMessageWindow(1.5)).toThrow(RangeError);
  });
});
