import { describe, expect, it } from "@effect/vitest";
import { DateTime, Schema } from "effect";
import * as Timestamp from "../src/timestamp.ts";

describe("Timestamp", () => {
  it("decodes an ISO 8601 string to a DateTime.Utc and encodes it back", () => {
    const text = "2026-01-02T03:04:05.000Z";
    const decoded = Schema.decodeUnknownSync(Timestamp.Timestamp)(text);
    expect(DateTime.isUtc(decoded)).toBe(true);
    expect(Schema.encodeSync(Timestamp.Timestamp)(decoded)).toBe(text);
  });

  it("rejects a string that is not a date", () => {
    expect(() => Schema.decodeUnknownSync(Timestamp.Timestamp)("yesterday")).toThrow();
  });

  it("carries its identifier on the encoded side", () => {
    expect(Schema.toEncoded(Timestamp.Timestamp).ast.annotations?.identifier).toBe("Timestamp");
  });
});
