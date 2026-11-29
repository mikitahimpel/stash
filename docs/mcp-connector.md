# Connecting Stash to Claude (custom connector)

Open the web app's **Connect** page and pick **Claude**. It shows your MCP endpoint with a Copy
button and turns to **Connected ✓** the first time Claude uses Stash. In short:

1. Copy the MCP URL: `https://<your-mcp>/mcp` (the `Mcp` Worker's origin plus `/mcp`; the
   api answers it at `GET /api/connect/info`).
2. In Claude, open **Settings → Connectors → Add custom connector** and paste it. Leave the
   OAuth client fields empty.
3. Choose **Connect** and sign in with a passkey, Google or GitHub.

There is no token to paste: signing in mints the token the connector uses, named **Claude (MCP)**
in **Settings → API tokens**. Revoking it there makes Claude sign in again. The rest of this page is
the reference for operators: deploy settings, how the OAuth flow works, Claude Code, the tools and
troubleshooting.

## Before you connect

The deploy must have these values set (see the config table in [alchemy.md](alchemy.md)). They
come from env, except `GITHUB_CLIENT_ID`, which is public and committed for stage `prod`.

| Env var | On `Mcp` as | Must be |
|---|---|---|
| `STASH_MCP_ORIGIN` | `MCP_ORIGIN` (also on `Api`, for the Connect page) | the server's public origin, exactly as Claude reaches it (no path, no trailing slash). A deploy derives it: `https://<domain>` on a stage with a custom domain (where this variable is not read), else `https://<your-mcp>.workers.dev` when unset |
| `STASH_ALLOWED_GITHUB_LOGIN` | — (on `Api` as `ALLOWED_GITHUB_LOGIN`) | the owner's GitHub login. The `Mcp` Worker does not read it: the api decides who has an account (the owner by this login, members by the id of the GitHub account they joined with) |
| `GITHUB_CLIENT_ID` | same name | the client ID of a GitHub OAuth App with **Enable Device Flow** checked. It is public, so it is a plain var. There is no client secret |

`MCP_ORIGIN` is the OAuth issuer and sets the protected resource (`<origin>/mcp`). A deploy
derives it from the fixed Worker name and the account's `workers.dev` subdomain
(`https://stash-mcp.<subdomain>.workers.dev`), so set `STASH_MCP_ORIGIN` only for another host.
Stage `prod` gets the project's committed `GITHUB_CLIENT_ID`. On another stage, `/authorize`
answers 503 until it is set. Device flow has no callback URL, so the
GitHub OAuth App does not depend on the origin (see [deploy.md](deploy.md#github-oauth-app)).

## How OAuth works

The connector uses the MCP authorization spec (OAuth 2.1 with PKCE). The `Mcp` Worker is both the
authorization server and the protected resource, built on `@cloudflare/workers-oauth-provider`
with its state (clients, grants, tokens) in the `OAUTH_KV` namespace. GitHub is only the upstream
identity, reached with the **GitHub Device Flow**: the Worker needs only the public client ID, and
GitHub never redirects back to it. Claude never sees a GitHub token, and the Worker keeps none.

1. Claude calls `/mcp` without a token and gets `401` with
   `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`.
2. Claude reads the protected resource metadata (RFC 9728), then the authorization server metadata
   at `/.well-known/oauth-authorization-server` (RFC 8414).
3. Claude registers itself at `/register` (Dynamic Client Registration, RFC 7591). You don't
   create a client ID by hand. Client ID Metadata Documents are not enabled.
4. Your browser opens `/authorize`, a consent page that shows the client's name and where access
   will be sent. **Deny** returns `access_denied` to Claude.
5. **On the site's domain** (`https://<domain>/mcp`, #178) the consent page says **Continue**: it
   opens `/authorize/session`, which sends a browser without a web session to the web app's own
   login page (`/login?redirect=/authorize/session?state=…`). Sign in there with a passkey, Google
   or GitHub; the login page returns to `/authorize/session`, which asks the api to mint the
   grant's token for that session's user (`POST /internal/mcp-tokens/session`) and returns you to
   Claude with a code. It is all redirects in one browser, so it works inside the Claude iOS
   in-app sheet with Face ID and no app switching. If you are already signed in to Stash in that
   browser, it returns at once. **Sign in with a GitHub code instead** is the Device Flow below.
6. **Elsewhere** (the old `workers.dev` address, other stages, local dev) and as that fallback,
   **Continue with GitHub** starts a device flow (`POST github.com/login/device/code`, scope
   `read:user`) and opens `/authorize/device`, which shows a user code such as `WDJB-MJHT` and a
   link to `github.com/login/device`. Open the link, sign in to GitHub, enter the code and
   authorize. Keep the Stash tab open: it polls `/authorize/poll`, and the Worker polls GitHub at
   the interval GitHub asks for (5 seconds more after each `slow_down`). The approved request and
   the device code wait in `OAUTH_KV`, bound to your browser by a cookie, for at most 10 minutes.
7. When GitHub returns a token, the Worker reads your login with it once, drops the token, and
   asks the api for a token for that account. An account that has a Stash account (the owner, or
   a member who joined with an invite) gets
   a grant, and the tab returns you to Claude with a code. Before granting, the Worker mints an
   api token for that login over the `API` Service Binding (`POST /internal/mcp-tokens`, see
   below) and stores it in the grant's props, which the provider encrypts. If the api cannot mint
   one, Claude gets `server_error` and no grant is made. Any other account sees "This GitHub
   account may not use this server", gets no grant, and Claude gets `access_denied`. An expired
   code or **Cancel** on GitHub ends the same way.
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
  `POST /internal/mcp-tokens` answers 404 on `stash-api.*.workers.dev` and through the web
  Worker's `/api/*` proxy. The api decides whose token it is: the owner's for the allowlisted login
  (its own `ALLOWED_GITHUB_LOGIN`), a member's for the GitHub account id they joined with, and
  none (`LoginNotAllowed`) for anyone else.

You can check the metadata without signing in:

```sh
curl -s https://<your-mcp>.workers.dev/.well-known/oauth-authorization-server
curl -s https://<your-mcp>.workers.dev/.well-known/oauth-protected-resource/mcp
```

`issuer` must equal your origin, and `resource` must equal `<origin>/mcp`.

## Add the connector

Custom connectors belong to your Claude account: add Stash once on claude.ai or in Desktop, and it
shows up in the iOS app too (on Team and Enterprise plans an owner adds it for the organization
first). After **Connect**, approve the consent page and enter the code it shows at
`github.com/login/device`, signed in as the allowlisted GitHub account. Then enable Stash from a
chat's tools menu.

### Claude Code

```sh
claude mcp add --transport http stash https://<your-mcp>.workers.dev/mcp
```

Add `--scope user` to have it in every project (the default scope is the current project only).
Then run `/mcp` in Claude Code, pick `stash` and choose **Authenticate**. Claude Code opens the
browser for the same consent and device code sign-in, and listens on a loopback redirect, so the
consent page warns that access goes to an app on your computer. `claude mcp list` shows whether
the server is connected.

### Local dev

`pnpm dev:api` also runs `Mcp` at `http://localhost:8790/mcp` (`STASH_MCP_PORT`). The metadata and
the 401 challenge work there, but `GITHUB_CLIENT_ID` is the `dev_only` placeholder, so GitHub
rejects the device code request and the consent page returns `server_error` to the client. Set
`GITHUB_CLIENT_ID` to a real Device Flow client ID to sign in locally; no secret is needed.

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
| Continue with GitHub returns "GitHub sign-in failed" to Claude at once | GitHub refused the device code request: `GITHUB_CLIENT_ID` is wrong (or `dev_only`), or the OAuth App does not have **Enable Device Flow** checked | Check the client ID and the app setting, then redeploy |
| Sign-in ends with "This GitHub account may not use this server" | You entered the code while signed in to a GitHub account that has no Stash account (Claude never signs anyone up) | Switch GitHub accounts at `github.com/login/device`, join with an invite link in the web app first, or fix `STASH_ALLOWED_GITHUB_LOGIN` and redeploy |
| The code page says the code expired, or "This sign-in expired" | More than 10 minutes passed, or the Stash tab was closed while waiting | Connect again from Claude for a new code |
| The code page says the authorization was not started in this browser | The poll came without the browser-binding cookie (another browser, or cookies blocked) | Start and finish the sign-in in the same browser with cookies allowed |
| The consent page says the request is invalid (400) | The client's registration was lost (KV cleared or a different stage) or the redirect does not match it | Remove the connector and add it again, so Claude registers anew |
| "This app could not be verified." | The client sent a Client ID Metadata Document URL, which this server does not enable | Use a client that supports Dynamic Client Registration (claude.ai, Desktop and Claude Code do) |
| Claude asks to connect again after it worked | The connector's **Claude (MCP)** token was revoked in Settings, or the grant predates per-grant tokens | Connect again: a new token is minted |
| Sign-in ends with "Stash could not issue a token" | The `API` Service Binding or the `Api` Worker failed | Check `alchemy logs` for `Mcp` and `Api` |
| Connected, but every tool call fails with an internal error | The `API` Service Binding is broken | Check `alchemy logs` for `Mcp` and `Api` |
| Tools disappear after about a month | The refresh token expired (30 days) | Reconnect: **Settings → Connectors → Stash → Connect**, or `/mcp` → **Authenticate** in Claude Code |
| A client gets `404` for its `Mcp-Session-Id` now and then | The Worker isolate was recycled and the older protocol revisions keep sessions in memory | Nothing to do: the client initializes again, as the spec requires. Revision `2026-07-28` is sessionless |
| `save_link` or `archive_tab` reports `RateLimited` | Saving is rate limited by the api | Wait and retry |
