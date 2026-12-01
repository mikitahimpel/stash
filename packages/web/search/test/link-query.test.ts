import { describe, expect, it } from "vitest";
import * as LinkQuery from "../src/link-query.ts";

describe("LinkQuery.url", () => {
  it.each([
    ["https://example.com/a", "https://example.com/a"],
    ["  http://example.com/a?x=1#top  ", "http://example.com/a?x=1#top"],
    ["example.com/new", "https://example.com/new"],
    ["www.example.com", "https://www.example.com"],
    ["localhost:3000/a", "https://localhost:3000/a"],
    ["example.com:8080/a", "https://example.com:8080/a"],
  ])("reads %s as one link", (text, url) => {
    expect(LinkQuery.url(text)).toBe(url);
  });

  it.each([
    ["words", "rust async"],
    ["one word", "rust"],
    ["a number", "3.5"],
    ["a version", "v1.2"],
    ["two URLs", "https://example.com/a https://example.com/b"],
    ["a URL among words", "read https://example.com/a"],
    ["another scheme", "mailto:someone@example.com"],
    ["nothing", "   "],
  ])("searches for %s", (_, text) => {
    expect(LinkQuery.url(text)).toBeUndefined();
  });
});

describe("LinkQuery.label", () => {
  const label = (text: string) => {
    const url = LinkQuery.url(text);
    return url === undefined ? undefined : LinkQuery.label(url);
  };

  it("names a link by its site and path", () => {
    expect(label("https://www.example.com/post/")).toBe("example.com/post");
    expect(label("https://example.com/")).toBe("example.com");
    expect(label("localhost:3000/a")).toBe("localhost:3000/a");
  });
});
