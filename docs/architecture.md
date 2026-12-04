# Stash — architecture

Stash collects links and open tabs from every device into one searchable, AI-organized store.

- **Problem:** tabs pile up separately in Zen on several computers and in Safari on iPhone. Nothing syncs them, and a link you remember ("that video about economics") is hard to find again.
- **Approach:** saving takes one action and needs no organizing. AI tags and summarizes every link. Search works by meaning, and the same data is reachable from Claude through MCP.

## Product surface

| Client | What it does |
|---|---|
| Zen / Firefox extension | A toolbar popup saves the current page (or shows it is saved, with Undo), opens Stash and its search, and lists the latest saves (a post on X as the author's line and the post's words). A hotkey saves the current tab without it. "Save all & close" saves a whole window or workspace. Every save and tab report carries the tab's space (see [Spaces](#spaces)). Reports its open tabs on every tab change (debounced 1.5 s, only when they changed, private windows left out) and executes remote commands (e.g. close a tab) when its [mode](#device-mode) lets Stash control it; its options page switches the mode. The popup says Not connected when Stash rejects its token, with a one-click Reconnect. |
| iPhone | The native app (`apps/ios`, #215, not on TestFlight yet; see [native.md](native.md)) signs in with the web app's passkey, registers an `ios` device and keeps its token in the shared Keychain; its share extension and its "Save to Stash" App Intent queue links in the App Group and upload them with a background `URLSession`; its Safari Web Extension (#216, the Safari build of the extension, tab sync only) reports the phone's open tabs as that `ios` device, with the token it asks of the app over native messaging, whenever iOS runs Safari (how often is to be measured on a device). Once signed in it shows the Inbox (with New and Done), search and Open now (#217, `packages/ios/{links,open-tabs}`), kept current while it is in the foreground by the same `GET /events` stream and catch-up as the web app; Done, Delete, and on a tab Done and Save. Until then, and as the fallback, an Apple Shortcut in the Safari share sheet POSTs the link to the API. Open iPhone tabs are read on a Mac from Safari's iCloud Tabs database by `mac-agent`, which watches the database (FSEvents) and posts a change within seconds, with a slow poll as the fallback. |
| Web app | One field in the header (⌘K, #204): text filters the Inbox in place (semantic + keyword, filtered by type, device and date); one URL alone is looked up with `GET /links?url=` (canonical URL), so a saved link shows alone in the Inbox under the day it was saved (↵ opens it) and a new one is offered as "Save <site/path>" (↵ saves it, idempotent, with a pending row that turns into the selected link). The Inbox has no save field of its own; the `/save` page (Shortcut, extension) stays. Also tag, type and space filters, the Inbox (links not done) and "New", "Seen" and "Done" filters, one Done action with Undo (a link becomes seen by itself when it is opened), and an "Open now" view of tabs on all devices, grouped by device and, inside one, by space, else by window, and updated live (a device that stopped reporting under a banner, see [Silent devices](#silent-devices)), with actions (save, copy link, open, done: save and close, close on device; on a view-only device Done only saves, and nothing closes) and bulk save. Settings opens from the account menu (with the name of who is signed in, the theme, the sync status and Sign out) and has one address per section (`/settings/<section>`): Account (name, AI summaries today, sign-in methods and passkeys), Devices & connections (the setup guides of the extension, the Mac agent, the iPhone Shortcut and the Claude connector, then the devices, each with its [mode](#device-mode), and a silent one with Reconnect and Remove), Members (owner only) and Developer (API tokens). Installable to the iPhone home screen. |
| Claude (MCP) | Remote MCP server added as a custom connector. Its link tools filter by space, and `list_spaces` lists them. `list_open_tabs` gives each device's mode; a tool that acts on a view-only device says it does not (`close_tab_on_device` answers Conflict, `archive_tab` only saves). It works in claude.ai, desktop, the iOS app and Claude Code. |
| Cron | Marks Zen tabs older than N days done (auto-done: saved as done links, closed through the extension), on devices in control mode only that are not [silent](#silent-devices). Builds a weekly digest. Hourly, re-queues links still waiting for enrichment and backfills the preview image and author of links enriched before those fields existed. |

## Runtime topology

```
Zen extension ─┐  API token
iOS Shortcut ──┤  API token
mac-agent ─────┤  API token          ┌─ D1 (links, tags, devices, open_tabs, commands, api_tokens, FTS5)
web (SPA) ─────┤  passkey/Google ► apps/api (Worker, Effect HttpApi) ─┼─ Vectorize (embeddings)
               │                     ▲    │                          ├─ R2 (page text, transcripts)
Claude ──OAuth──► apps/mcp (Worker) ─┘    └─ Queue ─► enrichment consumer
                    Service Binding               fetch text / transcript → Claude (tags, summary, type) → embedding
```

- `apps/api` is the only owner of data. `apps/mcp` is a separate Worker. It calls `apps/api` through a Cloudflare **Service Binding** with the typed `HttpApiClient` built from `packages/contracts/api`, so it is just another client.
- `apps/web` is a static Vue SPA served via Workers Static Assets. Its Worker also serves the api same-origin under `/api` and, on a custom domain, the MCP server under `/mcp`, both through Service Bindings.
- **Live updates.** A signed-in client holds one WebSocket to `GET /events` and gets a `LinkEvent` (`link.updated` with the whole link, `link.deleted` with its id) for every change of one of the user's links: a save from any client (so a link saved on the phone appears in an Inbox open elsewhere; a batch sends its new links in one call, at most 100), enrichment saving its result, the metadata backfill, a status change or a delete. The same stream carries `tabs.updated` (a device's whole new tab set and which of its tabs are saved) after every tabs report, and `device.updated` (the whole device) after its mode changes, so Open now shows a tab opened on another device within seconds; after a gap Open now asks `GET /tabs` again. The streams of a user are held by one `LinkEvents` Durable Object (hibernating WebSockets, so an idle stream costs nothing). The Worker authenticates the upgrade like any request and hands the socket to the object; writers post the event to it after the write, fire-and-forget with a timeout, so a broken stream never fails a write. The stream replays nothing: after a gap a client asks `GET /links?updatedSince=<time of the last event>` (`links.updated_at`, kept by triggers), and a client without a stream asks only for its pending links with `GET /links?ids=…`. The web app lays events over its cached answers in place (no refetch), puts a link it does not hold yet into the feeds that list it, at its place by the time it was saved, and lets the rows under it slide down so nothing jumps; the extension popup uses the `ids` call for its recent list.
- Saving answers immediately and enqueues enrichment. The consumer runs Enricher → Classifier → Embedder and writes to D1, Vectorize and R2. Retries and timeouts use Effect `Schedule`. YouTube links get their title and channel (stored as the link's author) from oEmbed and their thumbnail from the video id; the watch page (transcript) is best effort, because YouTube often answers Workers with a consent page. A link with no text gets no summary rather than one about the missing text. A link to a post on X (`x.com`, `twitter.com`, the mobile hosts, `fxtwitter` / `vxtwitter` and the like) is stored under `https://x.com/<handle>/status/<id>` and read from X's public syndication endpoint (`cdn.syndication.twimg.com/tweet-result`), with `publish.twitter.com/oembed` as the fallback; x.com's own HTML is never fetched. The post is stored on the link (`post`), the link is named "<Name>: <first line>", and a short post is its own summary (a long one gets a written summary). A post that cannot be read is stored as unavailable and keeps its URL.

## Stack

| Concern | Choice |
|---|---|
| Language / effects | TypeScript, **Effect v4** (`effect@4.0.6`, pinned via pnpm catalog — `effect/unstable/*` may break in minors) |
| Infra as code | **Alchemy** (`alchemy@2.0.0-beta.x` — v2 is beta; pin exact version, verify APIs against current docs) |
| Platform | Cloudflare Workers, D1, Vectorize, Queues, R2, KV, Cron Triggers, Service Bindings, Static Assets |
| AI | Classification/summaries: Claude via `@effect/ai` Anthropic provider (`claude-haiku-5-5`). Embeddings: Workers AI multilingual model (e.g. `@cf/baai/bge-m3`; content is Russian + English) |
| Web | **Vue 3** SPA, Vite, vue-router, Tailwind + shadcn-vue, state via `@effect/atom-vue`, data via `HttpApiClient` |
| Extension | **WXT** (Firefox/Zen first; keep Safari Web Extension conversion possible) |
| mac-agent | Node/Bun + Effect platform, SQLite read of `~/Library/Containers/com.apple.Safari/Data/Library/Safari/CloudTabs.db` (needs Full Disk Access), runs under launchd |
| Monorepo | **pnpm** workspaces + catalogs, **Turborepo** for task graph/caching |
| Lint / format | **oxlint** (+ community `oxlint-plugin-vue-sfc` for templates if it works), **oxfmt**, `vue-tsc` for typechecking `.vue` |
| Tests | Vitest (logic tested through Effect Layers; component tests only for UI behavior) |

## Repository layout

```
apps/                 bin: entry points only (composition roots, build configs, manifests, migrations, install scripts)
  api/  mcp/  web/  extension/  mac-agent/  migrate/  codegen/  landing/ (the static landing page)
packages/             lib: all the code (features, platform services, UI kits), each with its unit tests
  contracts/          the ONLY code shared across contexts
    domain/           Effect Schema: link, tab, device, tag, errors (depends only on effect)
    api/              HttpApi definition (groups: links, search, tabs, devices)
  backend/            links/ enrichment/ search/ tabs/ auth/ digest/ users/ server/ platform/ testing/
  mcp/                auth/ tools-links/ tools-tabs/ tools-digest/ platform/
  web/                links/ search/ open-tabs/ settings/ connect/ auth/ shell/ ui/ api-client/ platform/ checks/
  extension/          capture/ popup/ options/ tab-sync/ device-commands/ build/ platform/
  migrate/            zen/ craft/ importer/
  mac-agent/          cloud-tabs/ tab-sync/
  config/             tsconfig/ (per-context bases) oxlint/ (shared config + boundary rules) vitest/ (shared base) app-tests/ (the check below)
```

Native apps (an iOS app in Swift) are planned in [native.md](native.md).

`apps` are bin and `packages` are lib. An app wires layers and holds what a runtime, a build tool
or the deploy reads: the Worker or `main.ts`, the Vite or WXT config, manifests, icons, launchd
plists, migrations and install scripts. Everything else is code and lives in a package. If a file
in an app needs a unit test, it is library code: move it to a package, with its test.

### Tests in apps

An app keeps only checks of the whole app. `pnpm check:app-tests`
(`packages/config/app-tests`) enforces the rule below, and turbo runs it before every package's
`test`, so CI fails on a test that breaks it.

- **Where.** A test lives in `apps/<app>/smoke/` or `apps/<app>/e2e/`, and the app's Vitest
  config includes nothing else. A `*.test.*` or `*.spec.*` file anywhere else in `apps/` fails.
- **Only entries.** From the app's own code, a file in those folders imports only the app's
  entries: the files a runtime, a build tool or the deploy loads directly (`src/worker.ts`,
  `src/main.ts`, `entrypoints/**` and `wxt.config.ts`, `vite.config.ts`, …). They are listed per
  app in `packages/config/app-tests/src/app-entries.ts`. Type-only imports load nothing and are
  allowed.
- **`smoke/`: the app in the test process.** A smoke test imports an entry (the Worker's
  `fetch`, the extension's background, the WXT config) or checks the app's own files by naming
  them (the D1 migrations, the icons and `index.html`, `styles.css`).
- **`e2e/`: the app as its own process.** An end-to-end test starts the app, or its installer,
  outside the test process: `node:child_process` (`alchemy dev`, `node src/main.ts`,
  `install.sh`) or Playwright.
- **Swift (`apps/ios`).** The only tests are UI tests in `apps/ios/e2e/`: each test case launches
  the built app with `XCUIApplication`, and none uses `@testable import`. Unit tests go in the
  Swift package that holds the code, `packages/ios/<package>/Tests`, and run with `swift test`.

Workspace globs are `apps/*` and `packages/*/*`. **Packages are never nested inside another package** (Turborepo rejects it, and it would break isolation).

## Context isolation rules

Each context (backend, mcp, web, extension, mac-agent, migrate) is isolated, so working in one never requires loading another into your head.

| Package lives in | May depend on |
|---|---|
| `packages/contracts/*` | `effect` only |
| `packages/backend/*`, `apps/api` | `contracts/*`, `backend/*` |
| `packages/mcp/*`, `apps/mcp` | `contracts/*`, `mcp/*` |
| `packages/web/*`, `apps/web` | `contracts/*`, `web/*` |
| `packages/extension/*`, `apps/extension` | `contracts/*`, `extension/*` |
| `packages/migrate/*`, `apps/migrate` | `contracts/*`, `migrate/*` |
| `packages/mac-agent/*`, `apps/mac-agent` | `contracts/*`, `mac-agent/*` |
| `apps/codegen` | `contracts/*` |
| `apps/landing` | — (only `config/*`, as dev tooling) |
| `packages/ios/*` (Swift, outside pnpm) | each other (see [Swift client](#swift-client)) |
| `packages/config/*` | — (consumed by all) |

Enforced by:
1. **Package names prefixed by context:** `@stash/contracts-domain`, `@stash/backend-links`, `@stash/web-links`, `@stash/ext-capture`, `@stash/mcp-tools-links`, `@stash/config-tsconfig`. oxlint `no-restricted-imports` bans other contexts' prefixes per directory.
2. **Explicit pnpm dependencies:** a package imports only what its `package.json` declares.
3. **Per-context tsconfig bases.** `workers` has no DOM lib and has Workers types. `web` has DOM and Vue. `extension` has DOM and WebExtension types. `node` is for mac-agent and migrate.
4. **A `CLAUDE.md` in each context** (`packages/<context>/CLAUDE.md` and the matching `apps/<x>/CLAUDE.md`) describing its patterns and allowed imports.

Cross-context features start with a change in `packages/contracts`, then each context implements its side. Duplicating small logic between contexts is acceptable and preferred over sharing it.

### OpenAPI spec

Effect Schema in `packages/contracts` is the only source of truth. Clients that cannot import
TypeScript (the planned Swift client, [native.md](native.md)) read
`packages/contracts/api/openapi.json` instead: the OpenAPI 3.1 spec of `StashApi` from
`OpenApi.fromApi`, committed so that a contract change shows up in review as a change to the wire
format.

- `pnpm --filter @stash/contracts-api openapi` rewrites it, and `test/openapi.test.ts` fails when
  it is stale. oxfmt skips it: the file is exactly what the generator writes.
- Every exported schema has an `identifier`, which makes it a named component referenced with
  `$ref` (`Link`, `LinkId`, `Device`, …). A schema that is a transformation (`Timestamp`,
  `LinkStatusInput`, `SpaceName`, the error schemas) sets it with `Schema.annotateEncoded`, or
  effect names the component `<Id>Encoded`. A test rejects component names ending in `Encoded`.
- Brands are lost on the wire: an ID is a string component whose name ends in `Id`.
- Every time field uses `Timestamp` (`@stash/contracts-domain/timestamp`), an ISO 8601 string.
  effect@4.0.6 drops `format: "date-time"`, so the name is how a client knows it is a date.
- Unions of structs are `anyOf` with no discriminator; each member has a one-value `type` (or
  `kind`, `state`, `_tag`) enum.
- `LinkEvent` travels over the WebSocket of `GET /events`, which OpenAPI cannot describe. An
  `OpenApi.Transform` on `StashApi` (`api/src/link-event-component.ts`) adds it and its parts to
  `components.schemas`.

### Swift client

`openapi.json` is the header file of the API for Swift: the generator reads it, never the
TypeScript schemas, so the Swift side depends on a text format and not on effect internals.

```
packages/contracts/api/openapi.json   committed; CI fails when it is stale
        │  packages/contracts/swift-gen (run by apps/codegen: `pnpm codegen`)
        ▼
packages/ios/api                      Swift package; Package.swift and hand-written code committed,
                                      Sources/StashAPI/Generated and Tests/…/Generated gitignored
```

- `pnpm codegen` writes the generated Swift and the conformance fixtures, and must run before
  every Swift build and test (`swift test --package-path packages/ios/api`, see its README). Only
  `openapi.json` is committed, so a review reads a contract change once, as its wire format.
- The generator is tested in Vitest: the Swift text for a small fixture spec is snapshotted
  (`packages/contracts/swift-gen/test/snapshots/fixture/`), and the real `openapi.json` must
  generate, with a few shapes checked by name. A schema it has no mapping for fails the run
  (`UnsupportedSchema`) instead of producing Swift that drifts.
- Conformance fixtures: `@stash/contracts-api/conformance-fixtures` holds synthetic wire values,
  each decoded and encoded by its TypeScript schema. `pnpm codegen` writes them to
  `Tests/StashAPITests/Generated/fixtures.json`, and the Swift tests decode each with its generated
  type and encode it again, so a format drift fails on both sides.
- The client: `StashClient(baseURL:token:)` (hand-written: URLSession, bearer token, JSON and
  dates) with one generated group client per `HttpApi` group, `try await stash.links.get(id:)`.
  An endpoint named after its group is the group's `callAsFunction`: `stash.search(q:)`.
  `GET /events` (a WebSocket) is hand-written as `stash.events()`; the Google redirects are
  browser-only and not generated.

| Schema | Swift |
|---|---|
| `Struct` | `struct …: Codable, Sendable, Hashable` with a public memberwise `init` |
| union of literals | `enum …: String, Codable, CaseIterable` (an inline one nested in its struct) |
| union of structs | `enum` with associated values, decoded by the one-value enum on `type`, `kind`, `state` or `_tag` |
| `Timestamp` | `Date` (ISO 8601 with milliseconds) |
| `…Id` string component | `struct …ID: RawRepresentable, Codable, Hashable` |
| other named strings and numbers (`Url`, `TagName`) | `typealias` |
| object without properties (`PasskeyOptions`) | `JSONValue` |
| `NullOr(x)`, optional key | `x?`; a required nullable key is encoded as `null` |
| endpoint | `async throws(…Error)` method on a group client (`stash.links.list(…)`) |
| endpoint errors | one `enum` per endpoint: a case per error schema, plus `unexpected(StashFailure)` |

## Package conventions

- **kebab-case everywhere**: folders, files (including `.vue`), and `exports` subpaths. Enforced with oxlint `unicorn/filename-case`. Code identifiers stay idiomatic TS (`LinksRepo`, `<LinkCard />`).
- **The `exports` field is the public API.** List each public module explicitly, with no wildcards and no barrel `index.ts`. Anything not listed is private, so no `internal/` folders are needed. Every package sets `"sideEffects": false`.
- **Just-in-time packages.** Exports point at `.ts`/`.vue` source, the consumer bundles them, and there is no per-package build step.
- **Effect-style modules.** One concern per module. Import domain modules as namespaces: `import * as Link from "@stash/contracts-domain/link"`.
- **Organize inside a package by use case, not by file type.** Keep the package flat until it has more than about 5–7 files, then add folders per scenario (`list/`, `details/`). Name files `<concept>-<role>` (`links-list-page.vue`, `link-details-atoms.ts`, `links-repo.ts`, `save-link.ts`). Avoid `utils/`, `helpers/` and `services/` dumps.
- **`import/no-cycle` is on.**

Example:

```jsonc
// packages/web/links/package.json
{
  "name": "@stash/web-links",
  "sideEffects": false,
  "exports": {
    "./routes": "./src/routes.ts",
    "./link-card": "./src/link-card.vue",
    "./atoms": "./src/atoms.ts"
  },
  "dependencies": {
    "@stash/contracts-domain": "workspace:*",
    "@stash/web-api-client": "workspace:*",
    "@stash/web-ui": "workspace:*"
  }
}
```

## Platform packages

Only a context's `platform` package may touch runtime globals. Features depend on Effect services, and apps provide the live layers.

- `packages/web/platform` wraps Web APIs. It reuses `@effect/platform-browser` (`BrowserKeyValueStore`, `IndexedDb`, `Clipboard`, `Permissions`, `BrowserHttpClient`) and adds its own services (`share`, `network`, `visibility`, `theme`, `keyboard`, `live-socket`: a WebSocket as a stream of text messages, `recent-searches`: the searches made on this device, kept in `localStorage` only). It exports `./testing` with in-memory layers.
- `packages/extension/platform` wraps `browser.*` (`tabs`, `storage`, `alarms`, `commands`, the toolbar button, the extension's own pages). Any browser differences live here, such as Safari's: `layerSafari` takes the config from the iPhone app (`HostApp`, native messaging) instead of extension storage.
- `packages/backend/platform` exposes Cloudflare bindings (D1, Queue, Vectorize, R2, KV, AI, the `LinkEvents` Durable Object) as Effect services built from `env`.
- `packages/mcp/platform` exposes the Service Binding to the api as a typed client.
- An oxlint `no-restricted-globals` rule bans `window`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `navigator`, `fetch` and `chrome`/`browser` outside `platform` packages. `.vue` templates are exempt.

## Auth

- **Web** sign-in (#178, #199) has two ways, and a user may have several (Settings → Account links and unlinks them, never the last one):
  - **Passkeys** (WebAuthn, `@simplewebauthn/server`): discoverable credentials, so signing in is one button and no user name. The RP id is the host of `WEB_ORIGIN`. User verification (Face ID, Touch ID, a PIN) is required. Challenges live in D1 (`passkey_challenges`) for 5 minutes and are taken exactly once with `DELETE … RETURNING`; D1 `passkeys` keeps only the public key, the counter and whether it syncs.
  - **Google**: an OpenID Connect authorization code flow with PKCE, `state` and `nonce` on the web origin (`/api/auth/google/start` → Google → `/api/auth/google/callback`), bound to the browser by an HttpOnly cookie. The pending flow is in D1 (`google_flows`), taken once like a challenge. The ID token's RS256 signature (Google's JWKS, kept for its `max-age`, at most an hour), `iss`, `aud`, `azp`, `exp` and `nonce` are checked. The account is matched by `sub`; the e-mail is only a label. `GOOGLE_CLIENT_ID` (var) and `GOOGLE_CLIENT_SECRET` (secret) turn it on; without them the button is hidden and the routes answer 503.

  Nobody has an account without an invite (see [Users](#users)), with either way, except the **owner** of a new deploy: while the owner has no way in, the first Google sign-in whose verified address is `OWNER_EMAIL` (env, never committed) becomes the owner's Google account. Linked accounts are recognized by the provider's id (Google's `sub`), never by an address once linked. Sessions are HttpOnly, Secure, SameSite=Lax cookies; their row says which way signed in. Writes are JSON, which a cross-site form cannot send without a CORS preflight that only `WEB_ORIGIN` passes. The open sign-in endpoints are rate limited per client IP.
- **MCP** implements OAuth 2.1 for Claude custom connectors via `@cloudflare/workers-oauth-provider` (state in KV). On the custom domain it shares the web origin, so its `/authorize` sends the browser through the web app's own sign-in (`/login?redirect=/authorize/session?state=…`, redirects only, which works in the Claude iOS in-app sheet) and mints the grant's token for the session's user (`POST /internal/mcp-tokens/session`); if the upstream transaction then can't be finished, that token revokes itself. Where it does not share the web origin (the old `workers.dev` origin, a stage without a domain, local dev) there is no sign-in: `/authorize` answers 503, and grants made before keep working.
- **iPhone app** (#215): a passkey of the web app (relying party = the web host, allowed for the app by `/.well-known/apple-app-site-association`, which the web Worker serves from `APPLE_TEAM_ID` and answers 404 without) opens a web session in an ephemeral `URLSession`; with it the app calls `POST /devices` (`kind: "ios"`) and `POST /tokens`, then `POST /auth/logout`, and from then on uses the device token.
- **Extension, iOS Shortcut, iPhone app and mac-agent** use per-device API tokens. Only hashes are stored in D1. Tokens are revocable individually.
- **MCP** needs no manual token. When a user authorizes Claude, `apps/mcp` mints a user token named `Claude (MCP)` through the api's binding-only `InternalApi` entrypoint (`POST /internal/mcp-tokens/session`) and keeps it in the encrypted OAuth grant props. The tools call the api with it. Revoking it in Settings → Developer makes Claude sign in again.
- Every endpoint requires auth, except the sign-in ceremonies, the pairing claim and `POST /invites/check` (is this invite link still good?). Saving is rate limited per user.

## Users

A Stash has one **owner** and any number of **members** the owner invited (#177). Every row of user data belongs to exactly one user, and no request, queue message, cron run, search or event of one user reads or changes another's.

- **`users`**: id, display name, role (`owner` / `member`), daily AI quota, created at. The owner is the fixed id `owner`, created by the migration; a new deploy's owner signs in first with Google and `OWNER_EMAIL` (see [Auth](#auth)). `user_identities` maps a provider account (Google's `sub`) to a user, and `passkeys` holds each user's passkeys.
- **Scoping.** `devices`, `links`, `link_tags`, `open_tabs`, `commands`, `sessions`, `device_pairings`, `api_tokens` and `digests` carry `user_id` (required, a foreign key that cascades). `tags` are shared names; which link has which tag is per user. One link per canonical URL *per user*. `links_fts` carries `user_id`, and every vector in Vectorize has `userId` metadata (with a metadata index) that every query filters on; D1 has the last word on what a hit may show.
- **`CurrentUser`.** `Authorization` provides the caller's `CurrentUser { id, role }` next to the principal. Every repo method requires it in its Effect environment and puts `user_id = ?` into its SQL, so a query without a user does not typecheck. Layers never capture a user (`ServiceContext.capture`). The queue consumer takes the user from the link of each message; each cron job runs once per user, as that user. Another user's id answers exactly like an id that does not exist (404).
- **Live stream.** One `LinkEvents` Durable Object per user, named by the user id (`user:<id>`), which the caller cannot choose: the Worker asks the api who the caller is before it hands the upgrade over.
- **Invites.** The owner creates a link in Settings → Members: single use, valid 7 days, revocable, only its hash stored. Opening it (`/invite/<token>`) is the login page; the first sign-in with it creates the member. Members cannot invite.
- **Removing a member** (owner only, after a confirmation) deletes their sessions and tokens first, then their vectors, page texts in R2 and rows, closes their stream object and clears its storage. It can be repeated if it fails halfway.
- **AI quota.** A member may have `daily_ai_quota` links enriched a UTC day (200 by default; the owner has no cap). Over the cap a link is still saved and stays pending; the hourly requeue sends it the next day, within that day's quota. Settings → Account says so in one quiet line.
- **Test.** `packages/backend/server/test/user-isolation.test.ts` reads the endpoints from `StashApi` and calls each one as one user against another's data; an endpoint without a case there fails the test.

## Spaces

A space is what the user named in the browser to keep tabs apart: the Zen workspace a tab is in,
else its tab group (`browser.tabGroups`, feature-detected), else its container
(`browser.contextualIdentities`, feature-detected), else none. The extension's `SpaceOf` service
resolves it, and saves (hotkey, popup, "Save all & close") and tab reports send it. The workspace
path is ready for when Zen gives extensions an API for it.

**Zen today** (researched in #197):

- Extensions cannot read a tab's Zen workspace, so no space comes from a workspace yet.
- Zen's tab groups are its **folders**: a tab in a folder has the folder's name as its space.
- A tab in no folder takes its container's name when it has one. A Zen workspace with a default
  container opens its tabs in that container, so naming that container after the workspace
  (`contextualIdentities.get(cookieStoreId)`) gives its tabs the workspace's space. Container
  colors map onto the tab-group palette (turquoise is cyan; `toolbar` is no color).
- `tabs.query` returns only the tabs of the workspace on screen (zen-browser/desktop#11210), so a
  Zen tab report covers that workspace: tabs of other workspaces leave Open now while another one
  is shown. Settings → Devices & connections says so in the Zen guide.

- `Space` (`@stash/contracts-domain/space`) is `{ name, color? }`: the name trimmed, at most 200
  characters; the color one of the tab-group palette. Two names are one space when they match
  ignoring case (the api compares `space_key`, the name lowercased).
- A link keeps the space of its last save that had one: a later save from another space moves
  it (and the live stream gets `link.updated`); a save without a space leaves it. Spaces are not
  edited by hand.
- `GET /links?space=`, `GET /search?space=` filter by it; `GET /spaces` lists the user's spaces
  with their link counts (done links included), the most links first, each named as on its
  most recently changed link. Open now groups a device's tabs by space when they have one, else by
  window: the windows first, then the spaces, each space named.

## Device mode

Each device (a browser with the extension, the Mac agent) has a mode (#196), `Device.mode`:

- **`view`** (View only), the default for every device registered or paired from #196 on: the device
  reports its tabs and spaces, and Stash changes nothing in it. The api queues no command for it
  (`POST /devices/:id/commands` answers 409 `Conflict` with a message that says how to switch),
  Done in Open now only saves the tab as a done link (`POST /tabs/archive` answers `command:
  null`), auto-done leaves the device alone, and the extension refuses (acks `failed`) a command
  that arrives anyway, so both sides enforce it.
- **`control`** (Control browser): Close on device and Done close the tab there, and the
  extension's popup opens a saved link in its space: the tab group of that name in the current
  window, created with the space's color when there is none (`OpenInSpace` in
  `@stash/ext-platform/browser-spaces`, over the same `TabGroups` as `SpaceOf`, so a Chrome build
  only plugs in `chrome.tabGroups`; Zen workspaces have no API yet and are reached as their group, a Zen folder).
- Migration 0029 made every device that existed before it `control`, so they keep working as before.
  Only a `zen` device asks for commands, so only it takes them (`takesCommands` in
  `@stash/backend-tabs`, `controlled` in Open now): a Mac agent's device left in `control` is
  refused like a view-only one and offers no Close on device.
- `PATCH /devices/:id` with `{ mode }` changes it: the signed-in user for any of their devices
  (Settings → Devices & connections, a segmented control per browser; an iPhone and the Mac agent
  have none, since neither asks for commands), a device token only for itself (the extension's
  options page, which waits for the api's answer before the mode can change again). Another user's
  device is 404. The api then sends `device.updated` on the live stream, which Open now and
  Settings lay over their cached answers; the extension reads its mode back on every command poll
  (once a minute) and keeps it in storage for the popup.

## Silent devices

A browser that stops reporting (#224: an unsigned extension gone after a restart, a revoked
token) must not pass its last snapshot off as live.

- **The rule lives in the api** (`device-silence.ts` in `@stash/backend-tabs`). A device is in
  touch when its token is used (written at most once a minute), it saves, or it reports tabs; the
  latest of those is its `lastSeenAt`. The extension's heartbeat is its slowest repeating alarm,
  tab-sync's 5-minute safety net (it also asks for commands every minute, in either mode). A `zen`
  device that has reported tabs and has not been in touch for longer than 3 heartbeats (15
  minutes) is **silent**. An iPhone and the Mac agent's devices are never silent: the Mac agent
  posts an iCloud device's tabs only when they change, so a quiet one looks like a dead one.
- `GET /tabs` gives each device its `lastSeenAt` and `silent`. A `tabs.updated` of a device means
  it is in touch again, so clients lay it over the answer as not silent.
- **Open now** keeps a silent device's tabs under the device with a quiet banner ("Zen on Work
  laptop hasn't reported since 22 Nov. Its tabs may be out of date.") and Reconnect (Settings →
  Devices & connections, the extension's guide). Its tabs are never Stale, and Done and Close on
  device are off for them; Save works. Auto-done leaves a silent device alone.
- **Settings → Devices** says "Not reporting since 22 Nov" for it, with Reconnect and Remove
  (`DELETE /devices/:id`, the signed-in user only: the device goes with its tokens, open tabs and
  commands, and its saved links stay).
- **The extension's popup** says Not connected when the api rejects its token ("Stash no longer
  accepts this browser") with Reconnect, which opens the options page with pairing already
  started (one click).

## Data model (initial)

- `links`: id, url, canonical_url, title, status (`new` → `seen` when opened → `done`; `archived` is gone since #193: migration 0026 made those links `done`, keeping their time, and the api maps an old client's `archived` to `done`), type (`article` / `video` / `tool` / `repo` / `other`), summary, language, image_url (a remote preview image: `og:image` or a YouTube thumbnail, never proxied or stored), author (a YouTube channel or a page's author, when the source names one; a post's `@handle`), post (for a link to a post on X: the JSON of the contract's `Link.LinkPost` — author, text with entities, media URLs on X's hosts, the quoted post, counts — or the fact that the post is unavailable), source_device_id, created_at, updated_at (when the link or its tags last changed, stamped by triggers; what `updatedSince` filters on), enriched_at, enrichment_error, enrichment_attempts (requeues by the hourly cron, capped), space / space_key / space_color (the link's [space](#spaces): its name as last saved, the name lowercased for matching, a color from the tab-group palette), metadata_version (the image / author version the link was last read for; the hourly cron backfills enriched links with an older one that miss a field, once)
- `tags`, `link_tags`
- `devices`: id, name, kind (`zen` / `ios` / `mac-agent`), mode (`view` / `control`, see [Device mode](#device-mode)), tabs_taken_at (time of the current open-tabs snapshot), tabs_window_start / tabs_window_count (the per-device limit on tabs reports)
- `open_tabs`: device_id, url, title, opened_at, last_seen_at, last_active_at, window_id, window_name, space_name, space_color, favicon_url (replaced per snapshot)
- `commands`: id, device_id, kind (`close-tab`, …), payload, status
- `api_tokens`: id, user_id, device_id (null for a user token), name (user tokens only), hash, created_at, revoked_at
- `users`, `user_identities`, `invites` (token hash, expires_at, revoked_at, accepted_at / accepted_by), `ai_usage` (links enriched per user and UTC day); every table above but `tags` has `user_id` (see [Users](#users))
- FTS5 virtual table over title / summary / text, with the link's `user_id`. Embeddings live in Vectorize, keyed by link id, with `userId` metadata. Full text and transcripts live in R2.

## Public repository hygiene

- No secrets in git. Secrets live in Proton Pass, `.env` holds `pass://…` references and is gitignored, and `.env.example` is committed. Commands that need secrets run as `pp run --env-file .env -- <cmd>`.
- `.alchemy/` state is gitignored (or stored remotely).
- Personal values (domain, the owner's address `OWNER_EMAIL`, account ID) come from env. One is committed as the default of stage `prod`, at the owner's request: the hostname.
- User data never enters git. Migration dumps go to a gitignored folder, and test fixtures are synthetic.
- Stage `prod` is served on a custom domain: the web app, the api under `/api` and the MCP server under `/mcp` share one hostname (see [deploy.md](deploy.md#custom-domain)). Its hostname is the one domain committed, at the owner's request. Other stages deploy to `*.workers.dev`.
