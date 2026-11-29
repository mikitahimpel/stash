import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import * as Space from "../src/space.ts";
import * as Tab from "../src/tab.ts";

describe("SpaceName", () => {
  it.each([
    ["Learning", "Learning"],
    ["  leetcode ", "leetcode"],
    ["Учёба", "Учёба"],
    ["x".repeat(200), "x".repeat(200)],
  ])("decodes %j as %j", (input, name) => {
    expect(Schema.decodeUnknownSync(Space.SpaceName)(input)).toBe(name);
  });

  it.each(["", "   ", "x".repeat(201), 3])("rejects %j", (input) => {
    expect(() => Schema.decodeUnknownSync(Space.SpaceName)(input)).toThrow();
  });
});

describe("Space", () => {
  it("round-trips with and without a color", () => {
    for (const space of [{ name: "Learning", color: "green" }, { name: "Work" }]) {
      const decoded = Schema.decodeUnknownSync(Space.Space)(space);
      expect(Schema.encodeSync(Space.Space)(decoded)).toEqual(space);
    }
  });

  it("rejects a color outside the tab group palette", () => {
    expect(() => Schema.decodeUnknownSync(Space.Space)({ name: "Work", color: "teal" })).toThrow();
  });

  it("is a summary with a count", () => {
    const summary = { name: "Learning", linkCount: 4 };
    const decoded = Schema.decodeUnknownSync(Space.SpaceSummary)(summary);
    expect(Schema.encodeSync(Space.SpaceSummary)(decoded)).toEqual(summary);
    expect(() =>
      Schema.decodeUnknownSync(Space.SpaceSummary)({ name: "Learning", linkCount: -1 }),
    ).toThrow();
  });
});

describe("OpenTab.space", () => {
  it("travels beside the window", () => {
    const tab = {
      url: "https://example.com/problems/two-sum",
      title: "Two Sum",
      openedAt: null,
      lastSeenAt: "2026-01-02T03:04:05.000Z",
      window: { id: "w-1", name: "Learning" },
      space: { name: "Learning", color: "blue" },
    };
    const decoded = Schema.decodeUnknownSync(Tab.OpenTab)(tab);
    expect(decoded.space).toEqual({ name: "Learning", color: "blue" });
    expect(Schema.encodeSync(Tab.OpenTab)(decoded)).toEqual(tab);
  });
});
