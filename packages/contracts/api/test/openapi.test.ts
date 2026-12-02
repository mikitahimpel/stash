import { describe, expect, it } from "@effect/vitest";
import { OpenApi } from "effect/http-api";
import * as Api from "../src/stash-api.ts";

// `openapi.json` is what non-TypeScript clients (the Swift generator) read. `pnpm openapi` in this
// package rewrites it; this test fails when it is stale.

const spec = OpenApi.fromApi(Api.StashApi);
const specText = `${JSON.stringify(spec, null, 2)}\n`;
const components: Record<string, any> = spec.components.schemas;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

describe("openapi.json", () => {
  it("is up to date (run `pnpm --filter @stash/contracts-api openapi` to rewrite it)", async () => {
    await expect(specText).toMatchFileSnapshot("../openapi.json");
  });

  it("names every component without effect's Encoded suffix", () => {
    const encoded = Object.keys(components).filter((name) => name.endsWith("Encoded"));
    expect(encoded).toEqual([]);
  });

  it("refers to components only, never to JSON Schema $defs", () => {
    expect(specText).not.toContain("$defs");
  });

  it("names the domain schemas", () => {
    for (const name of ["Link", "LinkId", "Device", "DeviceId", "Timestamp", "TagName", "Url"]) {
      expect(components).toHaveProperty(name);
    }
    expect(components.LinkId).toEqual({ type: "string", minLength: 1 });
  });

  it("uses Timestamp for time fields", () => {
    expect(components.Timestamp).toEqual({ type: "string" });
    expect(components.Link.properties.createdAt).toEqual(ref("Timestamp"));
  });

  it("names the error schemas", () => {
    expect(spec.paths["/links/{id}"]?.get?.responses["404"]).toMatchObject({
      content: { "application/json": { schema: ref("NotFound") } },
    });
  });

  it("adds LinkEvent, which only the WebSocket of GET /events carries", () => {
    expect(components.LinkEvent).toEqual({
      anyOf: ["LinkUpdated", "LinkDeleted", "TabsUpdated", "DeviceUpdated", "StreamReady"].map(ref),
    });
    expect(components.LinkUpdated.properties.link).toEqual(ref("Link"));
  });
});
