import { describe, expect, it } from "@effect/vitest";
import * as Links from "@stash/contracts-api/links";
import * as BatchImporter from "../src/batch-importer.ts";

describe("collect", () => {
  it("dedupes by URL, drops invalid URLs and keeps the first title", () => {
    const set = BatchImporter.collect([
      { url: "https://example.com/a", title: null },
      { url: "https://example.com/b", title: "  B  " },
      { url: "https://example.com/a", title: "A, found later" },
      { url: "https://example.com/b", title: "B again" },
      { url: "about:blank", title: "Not a link" },
      { url: "file:///tmp/x", title: null },
      { url: "https://example.com/c", title: "x".repeat(1200) },
    ]);
    expect(set.duplicates).toBe(2);
    expect(set.invalid).toBe(2);
    expect(set.links).toEqual([
      { url: "https://example.com/a", title: "A, found later" },
      { url: "https://example.com/b", title: "B" },
      { url: "https://example.com/c", title: "x".repeat(1000) },
    ]);
  });
});

describe("toBatches", () => {
  const links = BatchImporter.collect(
    Array.from({ length: 5 }, (_, i) => ({ url: `https://example.com/${i}`, title: null })),
  ).links;

  it("chunks links, the last batch carrying the rest", () => {
    expect(BatchImporter.toBatches(links, 2).map((batch) => batch.length)).toEqual([2, 2, 1]);
  });

  it("clamps the batch size to what the api accepts", () => {
    expect(BatchImporter.toBatches(links, 0)).toHaveLength(5);
    const many = BatchImporter.collect(
      Array.from({ length: Links.maxBatchSize + 1 }, (_, i) => ({
        url: `https://example.com/${i}`,
        title: null,
      })),
    ).links;
    expect(BatchImporter.toBatches(many, 10_000).map((batch) => batch.length)).toEqual([
      Links.maxBatchSize,
      1,
    ]);
  });
});
