import { describe, expect, it } from "vitest";
import * as BuildOrigin from "../src/build-origin.ts";

// Every address here is invented.

describe("build-time origin", () => {
  it.each([
    ["https://stash.example.com", "https://stash.example.com"],
    ["https://stash.example.com/", "https://stash.example.com"],
    ["  http://localhost:8791/connect  ", "http://localhost:8791"],
    ["stash.example.com", ""],
    ["ftp://stash.example.com", ""],
    ["https://", ""],
    ["", ""],
    [undefined, ""],
  ])("normalizes %j", (value, origin) => {
    expect(BuildOrigin.normalize(value)).toBe(origin);
  });

  it("defines the origin for the bundle, as a JSON string", () => {
    expect(BuildOrigin.define({ STASH_WEB_ORIGIN: "https://stash.example.com/" })).toEqual({
      "import.meta.env.STASH_WEB_ORIGIN": '"https://stash.example.com"',
    });
    // A build without the variable has no built-in origin.
    expect(BuildOrigin.define({})).toEqual({ "import.meta.env.STASH_WEB_ORIGIN": '""' });
  });
});
