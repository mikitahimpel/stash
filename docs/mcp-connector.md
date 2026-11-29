# Connecting Stash to Claude (custom connector)

Open the web app's **Connect** page and pick **Claude**. It shows your MCP endpoint with a Copy
button and turns to **Connected ✓** the first time Claude uses Stash. In short:

1. Copy the MCP URL: `https://<domain>/mcp` (the site's own origin plus `/mcp`; the
   api answers it at `GET /api/connect/info`).
2. In Claude, open **Settings → Connectors → Add custom connector** and paste it. Leave the
   OAuth client fields empty.
3. Choose **Connect** and sign in with a passkey or Google.

There is no token to paste: signing in mints the token the connector uses, named **Claude (MCP)**
in **Settings → API tokens**. Revoking it there makes Claude sign in again. The rest of this page is
the reference for operators: deploy settings, how the OAuth flow works, Claude Code, the tools and
troubleshooting.

## Before you connect

Signing in from Claude goes through the web app's own sign-in, so the MCP server must share the
web app's origin: a stage with a custom domain (`https://<domain>/mcp`, see
[deploy.md](deploy.md#custom-domain)). There it needs no settings of its own: no client id, no
secret, no allowlist.

| Env var | On `Mcp` as | Must be |
|---|---|---|
| `STASH_DOMAIN` (or the committed `PROD_DOMAIN` on `prod`) | `MCP_ORIGIN` and `WEB_ORIGIN`, both `https://<domain>` | the hostname Claude reaches. `MCP_ORIGIN` is the OAuth issuer and sets the protected resource (`<origin>/mcp`) |

On any other origin (the `Mcp` Worker's old `workers.dev` address after a move, a stage without a
domain, local dev) the metadata and the 401 challenge work, but `/authorize` answers **503**
with the address to use instead. Connectors authorized there before keep working until their
refresh token runs out.

## How OAuth works

The connector uses the MCP authorization spec (OAuth 2.1 with PKCE). The `Mcp` Worker is both the
authorization server and the protected resource, built on `@cloudflare/workers-oauth-provider`
with its state (clients, grants, tokens) in the `OAUTH_KV` namespace. The user signs in on the web
app, with a passkey or Google; the Worker keeps no credential of its own.

1. Claude calls `/mcp` without a token and gets `401` with
   `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`.
2. Claude reads the protected resource metadata (RFC 9728), then the authorization server metadata
   at `/.well-known/oauth-authorization-server` (RFC 8414).
3. Claude registers itself at `/register` (Dynamic Client Registration, RFC 7591). You don't
   create a client ID by hand. Client ID Metadata Documents are not enabled.
4. Your browser opens `/authorize`, a consent page that shows the client's name and where access
   will be sent. **Deny** returns `access_denied` to Claude.
5. **Continue** opens `/authorize/session`, which sends a browser without a web session to the
   web app's own login page (`/login?redirect=/authorize/session?state=…`). Sign in there with a
   passkey or Google; the login page returns to `/authorize/session`. It is all redirects in one
   browser, so it works inside the Claude iOS in-app sheet with Face ID and no app switching. If
   you are already signed in to Stash in that browser, it returns at once.
6. `/authorize/session` asks the api to mint the grant's token for that session's user over the
   `API` Service Binding (`POST /internal/mcp-tokens/session`, see below) and stores it in the
   grant's props, which the provider encrypts. A session that is unknown or expired sends you to
   sign in again. If the api cannot mint a token, Claude gets `server_error` and no grant is made.
7. Then the Worker completes the authorization and returns you to Claude with a code. When that
   fails (a forged or used `state`, another browser), the token just minted is revoked again.
8. Claude exchanges its code at `/token` for an access token (1 hour) and a refresh token
   (30 days from sign-in, the provider defaults). Claude refreshes silently. After 30 days you
   sign in again.
9. Every `/mcp` request carries `Authorization: Bearer <access token>`. The Worker decrypts the
   grant's props and calls `apps/api` over the `API` Service Binding with the grant's api token,
   so the tools act as you. The MCP server owns no data.

### The connector's api token

- Each authorization mints its own user token named **Claude (MCP)**. It has no device, acts as
  the user who signed in (and only as them), and is listed in **Settings → API tokens** like any token. The api stores
  only its hash, and the plaintext exists only in the grant's encrypted props.
- **Revoking it** in Settings disconnects that Claude client: the next `/mcp` request finds the
  token rejected, the Worker revokes the grant, and answers `401` with
  `error="invalid_token"`, so Claude asks you to connect again. Reconnecting mints a new token.
- Removing the connector in Claude does not revoke its api token. Revoke old **Claude (MCP)**
  tokens in Settings when you no longer need them.
- The mint endpoint exists only on the `Api` Worker's `InternalApi` entrypoint, which the `Mcp`
  Worker's `API` binding targets. A named entrypoint cannot be reached from the internet, so
  `POST /internal/mcp-tokens/session` answers 404 on `stash-api.*.workers.dev` and through the web
  Worker's `/api/*` proxy. The token is always for the user of the session cookie the browser
  sent; Claude never signs anyone up, so a person without an account joins with an invite in the
  web app first.

You can check the metadata without signing in:

```sh
curl -s https://<domain>/.well-known/oauth-authorization-server
curl -s https://<domain>/.well-known/oauth-protected-resource/mcp
```

`issuer` must equal your origin, and `resource` must equal `<origin>/mcp`.

## Add the connector

Custom connectors belong to your Claude account: add Stash once on claude.ai or in Desktop, and it
shows up in the iOS app too (on Team and Enterprise plans an owner adds it for the organization
first). After **Connect**, approve the consent page and sign in with a passkey or Google. Then
enable Stash from a chat's tools menu.

### Claude Code

```sh
claude mcp add --transport http stash https://<domain>/mcp
```

Add `--scope user` to have it in every project (the default scope is the current project only).
Then run `/mcp` in Claude Code, pick `stash` and choose **Authenticate**. Claude Code opens the
browser for the same consent and sign-in, and listens on a loopback redirect, so the
consent page warns that access goes to an app on your computer. `claude mcp list` shows whether
the server is connected.

### Local dev

`pnpm dev:api` also runs `Mcp` at `http://localhost:8790/mcp` (`STASH_MCP_PORT`). The metadata and
the 401 challenge work there, but it does not share the web app's origin, so `/authorize`
answers 503. Test the sign-in on a deployed stage with a domain.

## Tools

These are the tools `apps/mcp/src/mcp-server.ts` registers, from `packages/mcp/tools-*`.
`apps/mcp/test/oauth-handler.test.ts` checks the same list in `tools/list`.

| Tool | Package | What it does | Annotations |
|---|---|---|---|
| `save_link` | `tools-links` | Save a URL (optional title and tags). Tags, type and summary are added in the background | not read-only |
| `search_links` | `tools-links` | Search by meaning and keywords (`hybrid` or `keyword`), filter by type, status, tag, space; up to 50 hits | read-only |
| `list_links` | `tools-links` | List links newest first, all (`recent`) or `unseen`, filter by tag, type, status, space, with a cursor | read-only |
| `list_spaces` | `tools-links` | The browser spaces (Zen workspaces, tab groups) that hold links, with counts | read-only |
| `get_link` | `tools-links` | Get one link by id, with summary, tags, status and space | read-only |
| `set_link_status` | `tools-links` | Mark a link `new`, `seen` or `done` (an old client's `archived` is taken as `done`, here and in the `status` filters) | idempotent, not destructive |
| `list_open_tabs` | `tools-tabs` | List the tabs each device last reported, optionally for one device | read-only |
| `archive_tab` | `tools-tabs` | Mark an open tab done: save it as a done link, then close it on its device | not destructive |
| `close_tab_on_device` | `tools-tabs` | Close every tab with a URL on a device, without saving it | **destructive** |
| `get_latest_digest` | `tools-digest` | The latest digest: totals, top tags and highlights | read-only |

Every tool is closed-world: it only touches your stash. Closing a tab is queued as a device
command, and the device closes it the next time it checks for commands.

## Troubleshooting

| Symptom | Likely cause | Check or fix |
|---|---|---|
| Claude says it cannot connect, or never opens a sign-in page | The URL lacks `/mcp`, or `MCP_ORIGIN` differs from the URL you added (other host, `http` vs `https`, trailing path) | Use `<origin>/mcp`. Run the two `curl` commands above: `issuer` and `resource` must match it. Redeploy with the right `STASH_MCP_ORIGIN` |
| `/authorize` answers 503 "Sign in on Stash's own address" | The connector was added with the old `workers.dev` address, which has no sign-in | Remove the connector and add it again with `https://<domain>/mcp` |
| `/authorize` answers 503 "Signing in from Claude needs the site's own domain" | The stage has no custom domain | Deploy it with `STASH_DOMAIN` (see [deploy.md](deploy.md#custom-domain)) |
| The login page says the account has no Stash account | That passkey or Google account signs no one in (Claude never signs anyone up) | Join with an invite link in the web app first, then connect again |
| The consent page says the request is invalid (400) | The client's registration was lost (KV cleared or a different stage) or the redirect does not match it | Remove the connector and add it again, so Claude registers anew |
| "This app could not be verified." | The client sent a Client ID Metadata Document URL, which this server does not enable | Use a client that supports Dynamic Client Registration (claude.ai, Desktop and Claude Code do) |
| Claude asks to connect again after it worked | The connector's **Claude (MCP)** token was revoked in Settings, or the grant predates per-grant tokens | Connect again: a new token is minted |
| Sign-in ends with "Stash could not issue a token" | The `API` Service Binding or the `Api` Worker failed | Check `alchemy logs` for `Mcp` and `Api` |
| Connected, but every tool call fails with an internal error | The `API` Service Binding is broken | Check `alchemy logs` for `Mcp` and `Api` |
| Tools disappear after about a month | The refresh token expired (30 days) | Reconnect: **Settings → Connectors → Stash → Connect**, or `/mcp` → **Authenticate** in Claude Code |
| A client gets `404` for its `Mcp-Session-Id` now and then | The Worker isolate was recycled and the older protocol revisions keep sessions in memory | Nothing to do: the client initializes again, as the spec requires. Revision `2026-07-28` is sessionless |
| `save_link` or `archive_tab` reports `RateLimited` | Saving is rate limited by the api | Wait and retry |
