// End-to-end check of the `Mcp` Worker on Node: `src/worker.ts` as deployed, with KV in memory
// and `@stash/mcp-platform/testing` behind the `API` binding. It checks the entry's wiring: the
// MCP endpoint at its path with every tool, the token check against the api, and the 503 on the
// sign-in pages of an origin without the web sign-in. The OAuth flow itself is tested in
// `@stash/mcp-auth`. All values are synthetic.
import * as AuthTesting from "@stash/mcp-auth/testing";
import * as Testing from "@stash/mcp-platform/testing";
import { Context, Effect, Exit, Layer, Scope } from "effect";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { WorkerEnv } from "../src/worker-env.ts";
import * as CloudflareWorkers from "./cloudflare-workers-stub.ts";

const origin = "https://mcp.example.com";

// Every registered tool, in registration order.
const expectedTools = [
  { name: "save_link", annotations: { readOnlyHint: false, openWorldHint: false } },
  { name: "search_links", annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "list_links", annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "list_spaces", annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "get_link", annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "set_link_status", annotations: { destructiveHint: false, idempotentHint: true } },
  { name: "list_open_tabs", annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: "archive_tab", annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: "close_tab_on_device", annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "get_latest_digest", annotations: { readOnlyHint: true, destructiveHint: false } },
];

const fakeApiScope = Effect.runSync(Scope.make());
const fakeApi = await Effect.runPromise(Layer.buildWithScope(Testing.layerFetcher(), fakeApiScope));
const testApi = Context.get(fakeApi, Testing.TestApi);
afterAll(() => Effect.runPromise(Scope.close(fakeApiScope, Exit.void)));

// The site's own host: the MCP server shares the web origin, so the web sign-in works there.
let kvStore = new Map<string, string>();
const workerEnv = {
  API: Context.get(fakeApi, Testing.FetcherService),
  OAUTH_KV: AuthTesting.makeKv(kvStore),
  MCP_ORIGIN: origin,
  WEB_ORIGIN: origin,
} satisfies Partial<WorkerEnv>;
Object.assign(CloudflareWorkers.env, workerEnv);
const { default: worker } = await import("../src/worker.ts");

beforeEach(() => {
  kvStore = new Map();
  workerEnv.OAUTH_KV = AuthTesting.makeKv(kvStore);
});

const ctx = (): ExecutionContext =>
  ({ waitUntil: () => {}, passThroughOnException: () => {}, props: {} }) as never;

const sendTo = async (at: string, path: string, init?: RequestInit) =>
  worker.fetch(new Request(new URL(path, at), init) as never, workerEnv as never, ctx());

const client = AuthTesting.makeClient(origin, (path, init) => sendTo(origin, path, init));

/** One JSON-RPC message over Streamable HTTP. The reply may be JSON or a one-event SSE stream. */
const rpc = async (
  token: string,
  message: Record<string, unknown>,
  headers: Record<string, string> = {},
) => {
  const response = await sendTo(origin, "/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", ...message }),
  });
  const text = await response.text();
  const json = response.headers.get("content-type")?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .at(-1)
    : text;
  return { response, body: json ? (JSON.parse(json) as Record<string, any>) : undefined };
};

/** The `_meta` and headers of a sessionless (2026-07-28) request for `method`. */
const sessionless = (method: string, name?: string) => ({
  meta: {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
  },
  headers: {
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
    ...(name === undefined ? {} : { "mcp-name": name }),
  },
});

/** A tools/call of `get_latest_digest` without a session. */
const callDigest = (token: string) => {
  const { meta, headers } = sessionless("tools/call", "get_latest_digest");
  return rpc(
    token,
    {
      id: 1,
      method: "tools/call",
      params: { name: "get_latest_digest", arguments: {}, _meta: meta },
    },
    headers,
  );
};

describe("MCP with a token from the web sign-in", () => {
  it("handles initialize and tools/list (2025-06-18, sessionful)", async () => {
    const token = await client.issueToken(Testing.webSession);
    const init = await rpc(token, {
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "synthetic-client", version: "0.0.0" },
      },
    });
    expect(init.response.status).toBe(200);
    expect(init.body).toMatchObject({
      id: 1,
      result: { protocolVersion: "2025-06-18", serverInfo: { name: "stash" } },
    });
    const session = init.response.headers.get("mcp-session-id");
    expect(session).toBeTruthy();
    const headers = { "mcp-session-id": session!, "mcp-protocol-version": "2025-06-18" };

    const initialized = await rpc(token, { method: "notifications/initialized" }, headers);
    expect(initialized.response.status).toBe(202);

    const list = await rpc(token, { id: 2, method: "tools/list" }, headers);
    expect(list.response.status).toBe(200);
    expect(list.body).toMatchObject({ id: 2, result: { tools: expectedTools } });

    // A tool call goes through the api client to the fake api, which has no digest yet.
    const call = await rpc(
      token,
      { id: 3, method: "tools/call", params: { name: "get_latest_digest", arguments: {} } },
      headers,
    );
    expect(call.response.status).toBe(200);
    expect(call.body).toMatchObject({
      id: 3,
      result: { isError: false, structuredContent: { digest: null } },
    });
  });

  it("handles tools/list without a session (2026-07-28)", async () => {
    const token = await client.issueToken(Testing.webSession);
    const { meta, headers } = sessionless("tools/list");
    const list = await rpc(
      token,
      { id: 1, method: "tools/list", params: { _meta: meta } },
      headers,
    );
    expect(list.response.status).toBe(200);
    expect(list.body).toMatchObject({ id: 1, result: { tools: expectedTools } });
  });

  it("calls a link tool as the user who signed in (2026-07-28)", async () => {
    const token = await client.issueToken(Testing.webSession);
    const { meta, headers } = sessionless("tools/call", "save_link");
    const call = await rpc(
      token,
      {
        id: 1,
        method: "tools/call",
        params: {
          name: "save_link",
          arguments: { url: "https://example.com/from-claude" },
          _meta: meta,
        },
      },
      headers,
    );
    expect(call.response.status).toBe(200);
    expect(call.body).toMatchObject({
      id: 1,
      result: {
        isError: false,
        structuredContent: { url: "https://example.com/from-claude", status: "new" },
      },
    });
    expect(call.body?.result.content[0].text).toContain("Saved https://example.com/from-claude");
  });

  it("asks the client to sign in again once the api token is revoked in Settings", async () => {
    const token = await client.issueToken(Testing.webSession);
    expect((await callDigest(token)).response.status).toBe(200);

    const minted = await Effect.runPromise(testApi.mintedTokens);
    await Effect.runPromise(testApi.revokeToken(minted.at(-1)!.token));

    const call = await callDigest(token);
    expect(call.response.status).toBe(401);
    expect(call.response.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });
});

describe("sign-in pages", () => {
  it("answer 503 on an origin that does not share the web origin", async () => {
    const response = await sendTo("https://stash-mcp.example-account.workers.dev", "/authorize");
    expect(response.status).toBe(503);
    expect(await response.text()).toContain(`${origin}/mcp`);
  });
});
