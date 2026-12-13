import { describe, expect, it } from "vitest";
import { formatTimestamp } from "../src/time";

describe("formatTimestamp", () => {
  it("formats local time with compact lowercase am/pm and a short date", () => {
    const localNoon = new Date(2026, 0, 1, 12, 34);
    expect(formatTimestamp(localNoon.toISOString())).toEqual({
      time: "12:34pm",
      date: "1/1/26",
    });

    const localMorning = new Date(2026, 0, 2, 0, 5);
    expect(formatTimestamp(localMorning.toISOString())).toEqual({
      time: "12:05am",
      date: "1/2/26",
    });
  });

  it("returns null for unparseable timestamps", () => {
    expect(formatTimestamp("not-a-date")).toBeNull();
    expect(formatTimestamp("")).toBeNull();
  });
});
