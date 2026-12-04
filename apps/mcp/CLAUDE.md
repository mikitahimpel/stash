# CLAUDE.md — apps/mcp

Read the root [CLAUDE.md](../../CLAUDE.md) and [packages/mcp/CLAUDE.md](../../packages/mcp/CLAUDE.md) first.

## Purpose

The Cloudflare Worker that serves the remote MCP server, which users add to Claude as a custom
connector. It implements OAuth 2.1 for connectors with `@cloudflare/workers-oauth-provider`
(state in KV; the user signs in through the web app, with a passkey or Google, and the api decides
whose token it mints), registers the tools from `packages/mcp/*`, and calls `apps/api` through a
Service Binding. It owns no data. The OAuth code is `@stash/mcp-auth`; this Worker wires it to the
api client and the MCP endpoint.

## May depend on

- `@stash/contracts-*`.
- `@stash/mcp-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog.

Never import `@stash/backend-*`, `@stash/web-*` or `@stash/ext-*`. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/workers.json`.

## Platform

`@stash/mcp-platform`. The entry builds the typed api client from the `API` Service Binding in
`env` and provides it to the tool layers. Only the entry touches `env`.

The client has no token of its own. Each sign-in mints an api token for its grant and stores it in
the grant props. The consent page signs in through the web app, so it works only where the MCP
server shares the web origin (`MCP_ORIGIN` is `WEB_ORIGIN`, a custom domain; #178, #199):
`/authorize/session` reads the `stash_session` cookie, sends a browser without one to
`/login?redirect=/authorize/session?state=…`, and mints the token for the session's user
(`ApiClient.createMcpTokenForSession` over the binding's internal endpoint) before it takes the
upstream transaction (which works once); when that fails (a forged or used `state`, another
browser) the token is revoked again with itself (`ApiClient.revokeOwnToken`). On any other origin
(the old `workers.dev` address, a stage without a domain, local dev) `/authorize*` answers 503;
grants made before keep working.
Every `/mcp` request first checks that token (`ApiClient.isTokenActive`; revoked → revoke the grant
and answer 401 `invalid_token`), then provides it as `ApiClient.GrantApiToken` in the request
context, which the client's auth middleware reads.

## Rules

- Keep the entry small: OAuth provider, MCP transport, tool registration.
- The origins and the KV namespace come from env. This Worker has no allowlist and no secret: it
  sends the session cookie to the api's mint endpoint, which answers with a token of that
  session's user or `Unauthorized` (then no grant is made). The tools then act as that user
  alone, through that token. Never log the cookie or the token.
- The public origin is `MCP_ORIGIN`: the OAuth issuer and, with `/mcp`, the resource. On a stage
  with a custom domain it is the site's host, and requests arrive from the web Worker over a
  Service Binding with the public URL. The Worker then also answers on its old `workers.dev`
  origin (`MCP_LEGACY_ORIGINS`) with a provider of that origin (`OAuthProvider.make`), so
  connectors added before the move keep working. Never derive an origin from the request alone.

## Testing

One smoke check of the whole Worker (`smoke/worker.test.ts`): it fills the
`cloudflare:workers` stub's `env`, imports `src/worker.ts` and sends it requests. It signs in with
`@stash/mcp-auth/testing`, uses `@stash/mcp-platform/testing` for the api, and checks the entry's
wiring: `/mcp` with every tool listed and called, a revoked api token answered 401, and 503 on the
sign-in pages of another origin. No unit tests here ([docs/architecture.md](../../docs/architecture.md#tests-in-apps)): the OAuth flow is tested in
`packages/mcp/auth`, tool behavior in `packages/mcp/tools-*`.

## File naming

- `src/worker.ts` (entry: reads `env`, builds the live layers and the OAuth provider from
  `@stash/mcp-auth`), `src/worker-env.ts` (bindings, kept in sync with `alchemy.run.ts`)
- `src/mcp-server.ts` (Streamable HTTP transport from `effect/ai/McpServer`, tool registration)
- `smoke/worker.test.ts`, `smoke/cloudflare-workers-stub.ts` (Node stand-in for
  `cloudflare:workers`, with an `env` the test fills)
