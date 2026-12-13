import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../src/types";
import {
  isChatMessage,
  isValidDraft,
  parseChatMessage,
  parseHistory,
} from "../src/validation";

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "id-1",
    timestamp: "2026-01-01T00:00:00Z",
    sender: "tester",
    content: "hello",
    ...overrides,
  };
}

describe("isChatMessage", () => {
  it("accepts a well-formed message", () => {
    expect(isChatMessage(message())).toBe(true);
  });

  it("rejects non-objects, missing fields, and empty ids", () => {
    expect(isChatMessage(null)).toBe(false);
    expect(isChatMessage([])).toBe(false);
    expect(isChatMessage({})).toBe(false);
    expect(isChatMessage({ ...message(), id: "" })).toBe(false);
    expect(isChatMessage({ ...message(), timestamp: 1 })).toBe(false);
  });
});

describe("parseChatMessage", () => {
  it("returns a clean copy and drops unrelated fields", () => {
    const parsed = parseChatMessage({ ...message(), extra: "drop me" });

    expect(parsed).toEqual(message());
    expect(parsed).not.toHaveProperty("extra");
  });

  it("returns null for invalid payloads", () => {
    expect(parseChatMessage("nope")).toBeNull();
  });
});

describe("parseHistory", () => {
  it("returns null when the top-level payload is not an array", () => {
    expect(parseHistory({})).toBeNull();
    expect(parseHistory("nope")).toBeNull();
  });

  it("keeps valid entries and drops malformed ones", () => {
    const parsed = parseHistory([
      message(),
      { id: "" },
      message({ id: "id-2" }),
    ]);

    expect(parsed?.map((entry) => entry.id)).toEqual(["id-1", "id-2"]);
  });
});

describe("isValidDraft", () => {
  it("requires non-whitespace sender and content", () => {
    expect(isValidDraft({ sender: "tester", content: "hello" })).toBe(true);
    expect(isValidDraft({ sender: "   ", content: "hello" })).toBe(false);
    expect(isValidDraft({ sender: "tester", content: "\n\t" })).toBe(false);
  });
});
