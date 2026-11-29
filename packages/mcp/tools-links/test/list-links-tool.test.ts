import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Fixtures from "./link-fixtures.ts";
import * as McpClient from "./mcp-client.ts";

const ids = (result: McpClient.CallToolResult) =>
  result.structuredContent.items.map((link: any) => link.id);

describe("list_links", () => {
  it.effect("lists recent links", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const result = yield* client.callTool("list_links", {});
      assert.isFalse(result.isError);
      assert.deepStrictEqual(ids(result), [
        Fixtures.video.id,
        Fixtures.article.id,
        Fixtures.bare.id,
      ]);
      assert.match(result.content[0]!.text, /^3 links, newest first:\n- A video about economics/);
      // Each link carries its preview image, `null` when it has none.
      assert.deepStrictEqual(
        result.structuredContent.items.map((link: any) => link.imageUrl),
        ["https://example.com/videos/economics.jpg", null, null],
      );
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );

  it.effect("lists links not yet seen", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const result = yield* client.callTool("list_links", { view: "unseen" });
      assert.deepStrictEqual(ids(result), [Fixtures.video.id, Fixtures.bare.id]);
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );

  it.effect("lists the inbox: every link that is not done", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      yield* client.callTool("set_link_status", { id: Fixtures.article.id, status: "done" });
      const result = yield* client.callTool("list_links", { view: "inbox" });
      assert.deepStrictEqual(ids(result), [Fixtures.video.id, Fixtures.bare.id]);
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );

  it.effect("lists links by tag", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const result = yield* client.callTool("list_links", { tag: "garden" });
      assert.deepStrictEqual(ids(result), [Fixtures.article.id]);
      assert.strictEqual(
        result.content[0]!.text,
        "1 link, newest first:\n- Gardening basics — https://example.com/articles/gardening (id seed-article, seen, article, #garden)",
      );
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );

  it.effect("pages with the cursor from the text", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const first = yield* client.callTool("list_links", { limit: 2 });
      assert.deepStrictEqual(ids(first), [Fixtures.video.id, Fixtures.article.id]);
      const cursor = first.structuredContent.nextCursor;
      assert.include(first.content[0]!.text, `call again with cursor "${cursor}"`);

      const rest = yield* client.callTool("list_links", { limit: 2, cursor });
      assert.deepStrictEqual(ids(rest), [Fixtures.bare.id]);
      assert.isNull(rest.structuredContent.nextCursor);
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );

  it.effect("says so when the stash is empty", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const result = yield* client.callTool("list_links", {});
      assert.strictEqual(result.content[0]!.text, "No saved links match.");
    }).pipe(Effect.provide(McpClient.layer())),
  );
});

describe("spaces", () => {
  it.effect("list_spaces names each space with its count, and list_links filters by one", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const spaces = yield* client.callTool("list_spaces", {});
      assert.isFalse(spaces.isError);
      assert.deepStrictEqual(spaces.structuredContent.spaces, [
        { name: "Learning", color: "green", linkCount: 1 },
      ]);
      assert.strictEqual(
        spaces.content[0]!.text,
        "1 space, most links first:\n- Learning (1 link)",
      );
      const result = yield* client.callTool("list_links", { space: "learning" });
      assert.deepStrictEqual(ids(result), [Fixtures.video.id]);
      assert.match(
        result.content[0]!.text,
        /\(id seed-video, new, video, space Learning, #economics\)/,
      );
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );

  it.effect("search_links filters by space, and get_link shows it", () =>
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const found = yield* client.callTool("search_links", {
        query: "economics",
        space: "Learning",
      });
      assert.deepStrictEqual(
        found.structuredContent.hits.map((hit: any) => hit.link.id),
        [Fixtures.video.id],
      );
      const link = yield* client.callTool("get_link", { id: Fixtures.video.id });
      assert.include(link.content[0]!.text, "Space: Learning");
    }).pipe(Effect.provide(McpClient.layer(Fixtures.seed))),
  );
});
