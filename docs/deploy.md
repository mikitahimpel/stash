# Deploying Stash

Stash deploys to Cloudflare with Alchemy, from the root [`alchemy.run.ts`](../alchemy.run.ts).
Stage `prod` is served on the custom domain **`app.seelater.link`** (see
[Custom domain](#custom-domain)); its former domain `stash.mikitahimpel.com` stays attached and
redirects pages there (see [Former domain](#former-domain)); any other stage stays on `*.workers.dev` unless `STASH_DOMAIN`
is set. [alchemy.md](alchemy.md) covers the stack itself, local
dev and the config table. This page covers a real deploy: credentials, the command, what it
creates, how to check it, and how to tear it down.

## Credentials

Only Proton Pass holds them (vault `Stash`, see root `CLAUDE.md` → Secrets). Copy
[`.env.example`](../.env.example) to `.env` (gitignored). It holds references only:

```sh
CLOUDFLARE_API_TOKEN=pass://Stash/Cloudflare/api_token
CLOUDFLARE_ACCOUNT_ID=pass://Stash/Cloudflare/account_id
ANTHROPIC_API_KEY=pass://Stash/Anthropic/api_key
```

Nothing else is needed for stage `prod`. Everything else is optional there:

| Env var | When unset |
|---|---|
| `OWNER_EMAIL` | no owner sign-in on a new deploy. Personal: set it in your own `.env` or shell, never in a committed file. See [The owner's first sign-in](#the-owners-first-sign-in) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (secret) | no Sign in with Google: the button is hidden and `/api/auth/google/*` answers **503** `NotConfigured`. Passkeys work. See [below](#google-sign-in) |
| `APPLE_TEAM_ID` | `/.well-known/apple-app-site-association` answers **404**, so the iPhone app cannot sign in with the site's passkeys. Not a secret but the owner's: it comes from `pass://Stash/Apple/APPLE_TEAM_ID` through `.env`, never from a committed file. `APPLE_BUNDLE_ID` overrides the app's bundle id (default `link.seelater.ios`). See [apps/ios/README.md](../apps/ios/README.md) |
| `ANTHROPIC_API_KEY` (secret) | the enrichment consumer fails each message and the queue retries it |
| `STASH_DOMAIN` | stage `prod` uses the committed hostname (`PROD_DOMAIN` in [`alchemy.run.ts`](../alchemy.run.ts), committed at the owner's request). Any other stage has no custom domain. Set it empty to keep a stage on `workers.dev` |
| `STASH_WEB_ORIGIN`, `STASH_MCP_ORIGIN` | read only without a domain, then derived: `https://stash-web.<subdomain>.workers.dev`, `https://stash-mcp.<subdomain>.workers.dev`. With a domain both origins are `https://<domain>` |
| `CLOUDFLARE_WORKERS_SUBDOMAIN` | read once from the Cloudflare API with the deploy's credentials |
| `LANDING_DOMAIN` | stage `prod` serves the landing page on the committed apex `seelater.link` (`LANDING_DOMAIN` in [`alchemy.run.ts`](../alchemy.run.ts)). Any other stage has none. Set it empty to keep the landing on `workers.dev`. See [The landing page](#the-landing-page) |

The account id is never written to the repo. It reaches Alchemy only through `pp run`.

## Deploy

```sh
PROTON_PASS_AGENT_REASON="stash deploy" \
  pp run --env-file .env -- pnpm exec alchemy deploy --stage prod --yes
```

- `pp run` resolves the references into the process environment. Never pass `--env-file` to
  `alchemy` itself (see [alchemy.md](alchemy.md#what-needs-real-credentials)).
- `--yes` skips the approval prompt. Run `alchemy plan --stage prod` the same way first to preview.
- Redeploying is idempotent: an unchanged stack plans `no changes`.
- The deploy prints the three URLs (`url`, `mcpUrl`, `webUrl`). With a domain, `webUrl` and
  `mcpUrl` are `https://<domain>` (the connector URL is `<mcpUrl>/mcp`), and `url` is still the
  api's `workers.dev` address.

### Deploying the multi-user change (#177)

The first deploy after #177 migrates live data. Nothing in it is manual, but know what it does:

- **Order.** Alchemy creates the Vectorize metadata index on `userId` (`VectorsUserIndex`), applies
  the D1 migrations `0011` to `0022`, then deploys the Workers. The index must exist before a
  vector is written with that metadata, or Vectorize cannot filter on it, so the `Api` Worker
  takes a var from the index resource (`VECTORS_USER_PROPERTY`) and is deployed after it.
- **Migrations.** Each file and its bookkeeping row are one D1 transaction, so a file that fails
  leaves nothing behind and the next deploy applies it again. Every existing row goes to the user
  `owner`; no row is deleted; `api_tokens` and `digests` are copied into a new shape (tokens keep
  their hashes, so devices and the Claude connector stay signed in). `links_fts` is dropped and
  rebuilt from `links` in the same transaction (`0021`). Web sessions are kept.
- **Between the migration and the new Worker** (seconds) the old Worker is broken for most
  requests. Its bearer auth reads a column of `api_tokens` that `0019` drops, so every device
  and Claude request fails, reads included. Its inserts carry no `user_id` and are refused, so web
  saves fail too; only web-session reads still work. Clients retry saves (the extension and the
  Shortcut report the error), and everything works again once the new Worker is live. Deploy when
  you are not saving.
- **Vectors.** Semantic search filters on `userId`, and vectors stored earlier have none. The
  hourly cron writes it onto them (`backfillVectors`, up to 1000 links a run, read and written
  back in small batches), so semantic search finds old links again within an hour or a few;
  keyword search works at once, and hybrid search falls back to it. Nothing is re-embedded.
- **Check.** `pnpm --filter @stash/web check:live` as before; then Settings → Members shows the
  owner with the number of links there were before the deploy.
- **Roll back.** The old Worker does not run on the new schema. Roll forward instead; the data is
  intact either way.

### Deploying the passkey and Google only change (#199)

Migration `0028` removes the old sign-in's data: its linked accounts and its sessions (their
users sign in again with a passkey or Google). Users, passkeys, Google accounts and all their
data stay.

- **Before.** Note a D1 Time Travel bookmark of the prod database (`PROD_NAMES.Database`), so the
  data can be restored to the moment before: in the Cloudflare dashboard (D1 → the database →
  Time Travel), or `pnpm exec cf d1 time-travel get-bookmark <database-id>` (the id from
  `pnpm exec cf d1 list`).
- **The owner.** Make sure the owner has a way in that survives: Google linked or a passkey (prod:
  Google), or `OWNER_EMAIL` set with Google sign-in on (see below).
- **The guard.** The file first counts the members whose only way in would go away. If there is
  one, the file stops at that check, its first write, before anything is deleted, and the deploy
  stops (at most an empty `sign_in_guard` table is left, which the next run takes up). Add a
  passkey or link Google for that member (Settings → Account, signed in as them), then deploy
  again. The owner never had a linked account of the old kind (the old allowlist named them), so
  the guard finds none for them.
- **Check.** `check:live` as before, then sign in with a passkey and with Google.
- **After.** Add a passkey for the owner (Settings → Account) if they have only Google: a
  broken or unset Google client would otherwise lock the owner out, and `OWNER_EMAIL` cannot
  help an owner who already has an account.

## The owner's first sign-in

A new deploy has the user `owner` (the migrations create it) and no way to sign in as them. Set
`OWNER_EMAIL` to the owner's Google address, in your own `.env` or shell and never in a committed
file, and deploy with Google sign-in on ([below](#google-sign-in)). While the owner has neither a
passkey nor a Google account, the first Google sign-in whose verified address is `OWNER_EMAIL`
(case does not matter) becomes the owner's Google account. From then on it signs in by Google's
account id like any other, and the address is not read again: once the owner has a way in,
nothing can claim the owner. Add a passkey in Settings → Account after that. Without
`OWNER_EMAIL`, a Google account that is not invited is refused, the owner's included.

## What gets created

Workers are named `stash-<role>` on stage `prod` (`stash-<role>-<stage>` on any other stage). On
other stages the storage gets Alchemy's derived names (`stash-<LogicalId>-<stage>-<hash>`). Stage
`prod` pins them in `PROD_NAMES` (see [State](#state)).

| Logical id | Cloudflare resource | Notes |
|---|---|---|
| `Api` | Worker `stash-api` | `fetch`, `queue` and `scheduled` handlers. Cron Triggers `0 3 * * *`, `0 6 * * 1` and `0 * * * *` (UTC) |
| `Mcp` | Worker `stash-mcp` | Service Binding `API` → `stash-api`. With a domain it is reached through `Web`, and keeps its `workers.dev` address for old connectors |
| `Web` | Worker `stash-web` | Workers Static Assets with SPA fallback, and a Worker (`apps/web/src/web-worker.ts`) that runs first for every path but `/assets/*` and `/downloads/*`. It forwards `/api` and `/api/*` to `stash-api` through the Service Binding `API`, with the `/api` prefix stripped (the SPA calls `/api` on its own origin). With a domain it also holds the custom domain, the Service Binding `MCP` → `stash-mcp`, and the redirect of its old address (see [Custom domain](#custom-domain)). It answers `/.well-known/apple-app-site-association` itself, from `APPLE_TEAM_ID` (404 without it) |
| — | Custom domain on `Web` | with a domain only: the hostname attached to `stash-web`. Cloudflare creates its DNS record and certificate |
| `Database` | D1 database | `apps/api/migrations` applied on every deploy, tracked in `__alchemy_migrations` |
| `EnrichmentQueue` | Queue | producer on `Api` |
| `EnrichmentConsumer` | Queue consumer | delivers to `Api`'s `queue()` (batch 10, max wait 1 s) |
| `Vectors` | Vectorize index | 1024 dimensions, cosine (`@cf/baai/bge-m3`). Deploy only |
| `Blobs` | R2 bucket | page text and transcripts |
| `Kv` | KV namespace | api save rate limits |
| `OAuthState` | KV namespace | mcp OAuth clients, grants, tokens |
| — | Workers AI binding `AI` on `Api` | deploy only |
| `Landing` | Worker `stash-landing` | the landing page (`apps/landing`): Workers Static Assets only, no Worker code and no bindings. See [The landing page](#the-landing-page) |
| — | Custom domain on `Landing` | with a landing domain only: the apex attached to `stash-landing`. Cloudflare creates its DNS record and certificate |

### Same-origin api

`*.workers.dev` is on the Public Suffix List, so `stash-web.<subdomain>.workers.dev` and
`stash-api.<subdomain>.workers.dev` are **different sites**. A session cookie set by `stash-api` is
then third-party to the web app: Safari blocks it, and a `SameSite=Lax` cookie is never sent on
the web app's cross-site `fetch`, so a sign-in never reaches the web app. The web
origin therefore serves the api itself under `/api`: `stash-web` forwards `/api/*` to `stash-api`
through a Service Binding and **strips the prefix**, so `/api/auth/me` reaches the api's
`/auth/me`. The api keeps its root paths for the extension, the Shortcut, mac-agent and mcp, which
call `stash-api` directly with API tokens. The session cookie (`Secure; HttpOnly; SameSite=Lax;
Path=/`, no `Domain`) is first-party on the web origin. The build needs no api URL
(`VITE_API_BASE_URL` defaults to `/api`), and `pnpm dev:web` proxies `/api` to `alchemy dev` the
same way. The api's CORS for `WEB_ORIGIN` stays only for a SPA built with a cross-origin
`VITE_API_BASE_URL`.

`Api` also gets the plain vars `WEB_ORIGIN`, `MCP_ORIGIN`, `OWNER_EMAIL` and `GOOGLE_CLIENT_ID`
(when set) and `SMOKE_ROUTES=off`, and the secrets `ANTHROPIC_API_KEY` and
`GOOGLE_CLIENT_SECRET` (when set). `Mcp` gets
`MCP_ORIGIN`, `WEB_ORIGIN`, `MCP_LEGACY_ORIGINS` (with a domain), and its `API` binding targets the `Api`
Worker's `InternalApi` entrypoint. It has no secrets: each Claude sign-in mints its own api token
(see [mcp-connector.md](mcp-connector.md#the-connectors-api-token)).

The account's `workers.dev` subdomain itself is read, never changed.

## Custom domain

A stage with a domain (`STASH_DOMAIN`, by default only `prod`) is served on one hostname:

| URL | Served by |
|---|---|
| `https://<domain>/` | the SPA (`stash-web`, Static Assets) |
| `https://<domain>/api/*` | the api, through `stash-web`'s `API` binding (the live stream `/api/events` is a WebSocket on the same path) |
| `https://<domain>/mcp` | the MCP server, through `stash-web`'s `MCP` binding |
| `https://<domain>/authorize*`, `/token`, `/register`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource*` | the MCP server's OAuth endpoints and discovery, the same way |

**How the hostname is attached.** `Web` gets Alchemy's `domain` prop, a Cloudflare *custom
domain*: Alchemy looks the zone up by name and attaches the hostname to `stash-web`, and
Cloudflare creates the proxied DNS record and the edge certificate. The zone must be active in
the deploy's account. Nothing is set up by hand.

**How MCP shares the host.** The `Web` Worker proxies the MCP paths to `stash-mcp` over a Service
Binding, with the request URL unchanged. This was chosen over zone routes
(`<domain>/mcp*` → `stash-mcp`): it needs no route per path and no extra token permission, it is
plain code with tests (`apps/web/smoke/web-worker.test.ts`), and the mcp Worker sees the public
URL, so the OAuth issuer, the endpoints in `/.well-known/oauth-authorization-server` and the
resource in `/.well-known/oauth-protected-resource/mcp` all name `https://<domain>`. The SPA has
no route under `/mcp`, `/authorize`, `/token`, `/register` or `/.well-known/` (the same test
checks it against the router), so nothing collides.

**Origins.** Everything derives from the domain: `WEB_ORIGIN` on the api (CORS, and the only
`Origin` a cookie-authenticated `/api/events` WebSocket is accepted from), `MCP_ORIGIN` on the
api (the Connect page's connector URL) and on mcp (issuer and resource), and `STASH_WEB_ORIGIN`
of the web build, which is baked into the extension `.xpi` the site serves. The Connect guides
(Mac installer command, Shortcut URL, bookmarklet) use the page's own origin. The session cookie
is host-only, so it belongs to the new host: **everyone signs in once more after the move**.

### Old `workers.dev` addresses

The Workers keep their `workers.dev` addresses, so clients set up before the move keep working
until they are moved:

| Old address | After the move |
|---|---|
| `https://stash-web.<subdomain>.workers.dev/<page>` | a `GET` (or `HEAD`) answers **301** to `https://<domain>/<page>`, path and query kept. That covers bookmarks, the home-screen app and the Shortcut's `/save?…` page |
| `https://stash-web.<subdomain>.workers.dev/api/*` | still served, any method, no redirect: an extension paired with the old address, the Mac agent and a token-based Shortcut keep calling it |
| `https://stash-web.<subdomain>.workers.dev/assets/*`, `/downloads/*` | still served (static files never reach the Worker) |
| `https://stash-mcp.<subdomain>.workers.dev` | still served, with itself as issuer and resource (`MCP_LEGACY_ORIGINS`), so a connector added with the old URL keeps its grant and refreshes its token. It has no sign-in (that is the web app's, on the domain): `/authorize` answers **503** with the new URL, so such a connector is added again once its grant runs out |
| `https://stash-api.<subdomain>.workers.dev` | unchanged: the api has no custom domain of its own |

### Former domain

`prod` moved from `stash.mikitahimpel.com` to `app.seelater.link`. The former domain stays attached
to the `Web` Worker as an alias (`PROD_FORMER_DOMAINS` in `alchemy.run.ts`, passed to the Worker as
`STASH_FORMER_HOSTS`) and answers like an old `workers.dev` address:

| On `stash.mikitahimpel.com` | After the move |
|---|---|
| a page (`GET`, `HEAD`) | **301** to the same path and query on `https://app.seelater.link` |
| `/api/*` | still served, any method: paired extensions and the Mac agent keep working |
| `/mcp` and the OAuth paths | still served by `Mcp`, with the former origin as issuer and resource (`MCP_LEGACY_ORIGINS`), so a connector added with the old URL keeps its grant. Its sign-in page answers **503**, so such a connector is added again with the new URL once its grant runs out |
| `/.well-known/apple-app-site-association` | still answered, without a redirect |

Session cookies and passkeys belong to a host, so everyone signs in once more on the new domain,
with Google, and adds a passkey there.

Nothing but a `GET`/`HEAD` of a page is ever redirected: a redirect would drop the
`Authorization` header and turn a `POST` into a `GET`. To move a client: install the extension
from the new site (the `.xpi` there has the new address built in), run the Mac installer command
from the new site's Settings, re-copy the Shortcut URL, and add `https://<domain>/mcp` as a new
connector in Claude (then remove the old one). Once nothing calls the old addresses, they can be
turned off with `workersDev: false` on the Workers.

### Deploy token permissions

On top of what a `workers.dev` deploy needs, the custom domain needs these on
`CLOUDFLARE_API_TOKEN`, scoped to the domain's zone:

- **Zone → Zone: Read**: Alchemy finds the zone by name (`GET /zones?name=…`).
- **Zone → Workers Routes: Edit**: adding a custom domain to a Worker
  (`PUT /accounts/<id>/workers/domains`) needs it for every affected zone
  ([Cloudflare: Routes and Custom Domains](https://developers.cloudflare.com/workers/authorization/workers/#routes-and-custom-domains)).

The token needs no **DNS: Edit** and no **SSL and Certificates: Edit**: Cloudflare creates the
record and the certificate itself as part of the custom domain. This list comes from Alchemy's
source and Cloudflare's docs; it was not tried against the account before the first deploy.

Without the permissions the deploy fails at `Web`, with an authentication error from the zone
lookup or the domain attach. `Api` and `Mcp` may already carry the new origins by then, while the
site still answers only on `workers.dev`: there the live updates stream is refused (the api
accepts a cookie-authenticated WebSocket only from `WEB_ORIGIN`) and the Connect page shows the
new connector URL, until a redeploy with the fixed token completes the move. Everything else
keeps working. To avoid that window, run `alchemy plan --stage prod` and check the token first.

## The landing page

The public page of SeeLater, `apps/landing`, is its own resource, `Landing` in
[`alchemy.run.ts`](../alchemy.run.ts): a `StaticSite` that runs `pnpm run build` in `apps/landing`
and uploads `dist/` as an assets-only Worker, `stash-landing`. It has no Worker code, no bindings
and no cookies, and shares nothing with the app, which keeps its own hostname: the page only links
to `https://app.seelater.link` (sign in). A deploy rebuilds it when a file in `apps/landing` or the
lockfile changes.

| Stage | Served on |
|---|---|
| `prod` | the apex `https://seelater.link` (`LANDING_DOMAIN`, the owner's decision), plus its `workers.dev` address |
| any other | `https://stash-landing-<stage>.<subdomain>.workers.dev`, unless `LANDING_DOMAIN` names a hostname |
| `alchemy dev` | `http://localhost:8792` (`STASH_LANDING_PORT`), built once like `Web` |

**Before the first deploy with it:**

- The zone `seelater.link` must be active in the deploy's Cloudflare account. Alchemy attaches the
  apex to `stash-landing` as a custom domain, the same way as the app's hostname (see
  [How the hostname is attached](#custom-domain)); nothing is set up by hand.
- `CLOUDFLARE_API_TOKEN` needs the [custom domain permissions](#deploy-token-permissions)
  (**Zone: Read** and **Workers Routes: Edit**) on the `seelater.link` zone too, not only on the
  app's zone.
- An existing DNS record on the apex (for example a parking page from the registrar) blocks the
  custom domain: remove it first.

**Check it** after a deploy: `https://seelater.link/` answers 200 with the page, every Sign in
link goes to `https://app.seelater.link`, and the page loads nothing from another origin (the
browser's network panel shows only `seelater.link`).

**Work on it locally:** `pnpm --filter @stash/landing dev` (Vite with hot reload on port 5174), or
`pnpm --filter @stash/landing build && pnpm --filter @stash/landing preview`. Screenshots at
desktop and phone widths, light and dark: `pnpm --filter @stash/landing screenshots <dir>` after a
build (see [apps/landing/CLAUDE.md](../apps/landing/CLAUDE.md)).

## State

Stage `prod` keeps its Alchemy state in the D1 database **`stash-alchemy-state`** of the same
account, never on disk. [`alchemy-d1-state.ts`](../alchemy-d1-state.ts) is a small state store
over the Cloudflare REST API, using the deploy's own `CLOUDFLARE_API_TOKEN`. The first deploy
creates the database. It is not part of the stack, so `alchemy destroy` keeps it. Any checkout
can deploy, plan or destroy `prod`, and removing a worktree loses nothing. Other stages keep
local state in `.alchemy/state/stash/<stage>/` (gitignored).

The rows hold the account id and **the Worker secrets in plaintext** (the Anthropic key is in the
`Api` row), the same as the local store, so never paste or share them. Anyone holding the deploy
token can already read them, so storing them in D1 does not widen access.

Alchemy's own `Cloudflare.state()` store is not used. It keeps its token and encryption key in
the account's Secrets Store, which the deploy token cannot access (`/secrets_store/stores`
answers `Authentication error`). The account's shared `alchemy-state-store` also runs store
version 7, while the pinned beta.84 expects version 5, and `--yes` would redeploy it. To switch
later, give the token **Secrets Store: Edit** and use `Cloudflare.state({ name: "stash" })` (its
own Worker `alchemy-state-store-stash`).

The physical names of the prod storage are pinned in `PROD_NAMES` to the resources the #46 deploy
created, so a deploy adopts them by name even with empty state and never creates a second set.
Every provider involved adopts by name (D1, Queue and KV by name or title, R2 and Vectorize with a
`get`). Workers have fixed names and carry Alchemy's ownership tags.

There is no CI deploy job yet: it would need the Cloudflare and Anthropic secrets in CI.

## Check a deploy

`W` is the web URL the deploy printed (`https://<domain>`, or
`https://stash-web.<subdomain>.workers.dev` on a stage without a domain), `M` the MCP origin (the
same as `W` with a domain, else `https://stash-mcp.<subdomain>.workers.dev`).

```sh
curl -sf https://stash-api.<subdomain>.workers.dev/health                                   # {"status":"ok"}
curl -s -o /dev/null -w '%{http_code}\n' https://stash-api.<subdomain>.workers.dev/links      # 401
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' $W/                                 # 200 text/html
curl -s $M/.well-known/oauth-authorization-server                                            # 200, issuer = $M
curl -s $M/.well-known/oauth-protected-resource/mcp                                          # 200, resource = $M/mcp
curl -s -o /dev/null -w '%{http_code}\n' -X POST $M/mcp                                       # 401
curl -s https://stash-api.<subdomain>.workers.dev/auth/providers                             # 200 {"google":true}
curl -s $W/api/auth/providers                                                                # the same, same-origin through the web Worker
```

After a move to a custom domain, the old addresses (see [above](#old-workersdev-addresses)):

```sh
O=https://stash-web.<subdomain>.workers.dev
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$O/links?q=x"                       # 301 https://<domain>/links?q=x
curl -sf $O/api/health                                                                       # {"status":"ok"}, no redirect
curl -s https://stash-mcp.<subdomain>.workers.dev/.well-known/oauth-authorization-server     # 200, issuer = the old mcp origin
```

`pnpm --filter @stash/web check:live` (`packages/web/checks/src/live-session/live-session-check.ts`) checks the web
origin end to end with scripted requests: `/api/auth/providers` answers, no bundled asset names a
`stash-api.` origin, and the session cookie round-trips. A real session needs a person with a
passkey or a Google account, so it seeds a synthetic one (only the hash of a random token) straight into
the prod D1 `sessions` table with the deploy credentials, takes the cookie attributes from the
`Set-Cookie` that `/api/auth/logout` answers on the web origin, and checks that an RFC 6265 cookie
jar sends the cookie back on `/api/auth/me` (200). With that session it opens the live stream
(`/api/events`, a WebSocket through the `Web` Worker and the api to the `LinkEvents` Durable Object)
and expects `stream.ready` and a `pong` for its `ping`; without a session the stream answers 401.
It opens the stream as a browser on the site does, with `Origin: <STASH_WEB_URL>`, which the api
accepts only when its `WEB_ORIGIN` is that address, and expects 403 for another origin.
It changes no link. It then logs out and
deletes the rows. Prod auth is unchanged: no route is added.

```sh
PROTON_PASS_AGENT_REASON="stash live session check" pp run --env-file .env -- env \
  STASH_WEB_URL=https://<domain> \
  STASH_MCP_URL=https://<domain>/mcp \
  STASH_OLD_WEB_URL=https://stash-web.<subdomain>.workers.dev \
  STASH_D1_DATABASE=<PROD_NAMES.Database in alchemy.run.ts> \
  pnpm --filter @stash/web check:live
```

`STASH_WEB_URL` is the address the site is served on: the custom domain on `prod`. The two
optional variables add the checks of the move: with `STASH_MCP_URL` (the connector URL), the
OAuth discovery documents on its host name that host as issuer and the URL as resource, and the
endpoint answers 401 without a token; with `STASH_OLD_WEB_URL`, a `GET` of a page on the old
address answers 301 to the same path on `STASH_WEB_URL`, and `/api` is still served there. Leave
both out on a stage without a domain.

`{"google":true}` from `/auth/providers` says both Google values are bound; Google itself is
checked by signing in ([below](#sign-in-end-to-end-manual)). The MCP side is checked in
[Check the MCP login](#check-the-mcp-login).

The applied D1 migrations (the database id is `attr.databaseId` in
`.alchemy/state/stash/prod/Database.json`):

```sh
PROTON_PASS_AGENT_REASON="stash d1 check" pp run --env-file .env -- sh -c 'curl -s \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "content-type: application/json" \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/d1/database/<database id>/query" \
  -d "{\"sql\":\"SELECT name, applied_at FROM __alchemy_migrations ORDER BY id\"}"'
```

## The old GitHub OAuth App

Stash no longer signs in with GitHub (#199). The project's old GitHub OAuth App is unused: delete
it by hand on GitHub (Settings → Developer settings → OAuth Apps). Nothing in the deploy refers
to it.

## Google sign-in

Sign in with Google (#178) is an OAuth **web application** client in Google Cloud (APIs & Services
→ Credentials), with the scopes `openid` and `email`:

| Field | Value |
|---|---|
| Authorized JavaScript origins | `https://app.seelater.link` |
| Authorized redirect URIs | `https://app.seelater.link/api/auth/google/callback` |

That one redirect URI also serves Claude (MCP): on the domain, the MCP sign-in goes through the web
app's own login page on the same host and returns to `/authorize/session`, so Google never
redirects to an MCP path. Another stage or domain registers
`https://<domain>/api/auth/google/callback`. Store the client's id and secret in Proton Pass as the
item `Google` (fields `CLIENT_ID`, `CLIENT_SECRET`, as `.env.example` references them), and
deploy. Until then the Google button stays hidden.

Passkeys need no setup: their RP id is the host of `WEB_ORIGIN` (`app.seelater.link` on
`prod`), so a passkey made there works only there. Passkeys made on the former domain do not work
on the new one: sign in with Google once and add a passkey in Settings → Account.

### Check the MCP login

The MCP `/authorize` page needs a registered client. Register a throwaway one (Dynamic Client
Registration), open the consent page and approve it: without a web session it sends you to the
web login page. `M` is the MCP origin (`mcpUrl` of the deploy):

```sh
M=https://<domain>; J=$(mktemp); R=http://localhost:9999/callback
CID=$(curl -s -X POST $M/register -H 'content-type: application/json' \
  -d "{\"client_name\":\"deploy-check\",\"redirect_uris\":[\"$R\"],\"token_endpoint_auth_method\":\"none\"}" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).client_id')
CH=$(node -pe 'require("crypto").createHash("sha256").update("x".repeat(43)).digest("base64url")')
Q="response_type=code&client_id=$CID&redirect_uri=$R&code_challenge=$CH&code_challenge_method=S256&state=check"
H=$(curl -s -c $J -b $J "$M/authorize?$Q" | grep -o 'name="handle" value="[^"]*"' | cut -d'"' -f4)
S=$(curl -s -c $J -b $J -o /dev/null -w '%{redirect_url}' "$M/authorize?$Q" \
  --data-urlencode "handle=$H" -d decision=approve)
echo "$S"                                                  # https://<domain>/authorize/session?state=…
curl -s -c $J -b $J -o /dev/null -w '%{http_code} %{redirect_url}\n' "$S"   # to /login?redirect=…
```

On the old `workers.dev` MCP address, `/authorize` answers 503 instead.

### Sign in end to end (manual)

1. **Web.** Open the web URL (`https://<domain>`) and press **Continue with Google** (or
   **Continue with passkey** once you have one). The page signs in and shows your links. Add a
   passkey in Settings → Account, sign out, and sign in again with **Continue with passkey**.
2. **MCP.** Add `https://<domain>/mcp` as a custom connector in Claude
   ([mcp-connector.md](mcp-connector.md)). Claude opens `/authorize`: press **Continue**, sign in
   on the web login page (a passkey or Google), and it returns you to Claude.
3. **MCP tools.** Nothing to set up: the sign-in minted a **Claude (MCP)** token, listed in the web
   app under Settings → API tokens. Ask Claude to search or save a link to check.

## Last deployed

The move to the custom domain (#179) is not deployed yet. Its first deploy changes `Web` (the
custom domain, the `MCP` binding, the Worker running first), `Mcp` (`MCP_ORIGIN`,
`MCP_LEGACY_ORIGINS`) and `Api` (`WEB_ORIGIN`, `MCP_ORIGIN`), and rebuilds the extension with the
new address. It needs the [token permissions](#deploy-token-permissions) above.

Commit `ea4e92f` on 2026-10-31, stage `prod`, from the #133 branch (same-origin api under `/api`).
Only the `stash-web` Worker changed: it gained the `API` Service Binding and lost
`VITE_API_BASE_URL`. No storage was created.

```text
$ PROTON_PASS_AGENT_REASON="…" pp run --env-file .env -- pnpm exec alchemy plan --stage prod
Plan: 2 to update, 2 binding changes  # Web/Build, Web; Web/API create, Web/VITE_API_BASE_URL unbind
$ PROTON_PASS_AGENT_REASON="…" pp run --env-file .env -- pnpm exec alchemy deploy --stage prod --yes
Done: 2 succeeded
$ … pnpm --filter @stash/web check:live     # the check of that time (before #199)
live session check passed
$ pnpm --filter @stash/web build && grep -o 'src="/assets/[^"]*"' apps/web/dist/index.html
src="/assets/index-BIIYeqL7.js"       # same entry hash as deployed
```

The build needs no env: the SPA calls `/api` on its own origin, so a local build of the same
commit has the deployed entry hash.

## Tear down

```sh
PROTON_PASS_AGENT_REASON="stash destroy" \
  pp run --env-file .env -- pnpm exec alchemy destroy --stage prod
```

It deletes exactly the resources in the stage's state (the table above), including the D1 data,
the R2 bucket and the Vectorize index. Nothing else on the account is touched.
