# CLAUDE.md — apps/api

Read the root [CLAUDE.md](../../CLAUDE.md) and [packages/backend/CLAUDE.md](../../packages/backend/CLAUDE.md) first.

## Purpose

The Cloudflare Worker that owns all data. It is the composition root of the backend context: it
builds the live platform layers from `env` and serves `@stash/backend-server` with them (the
`HttpApi` from `@stash/contracts-api` with the auth middleware and CORS, the enrichment queue
consumer, the cron jobs). It holds no business logic. Logic lives in `packages/backend/*`.

## May depend on

- `@stash/contracts-*`.
- `@stash/backend-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog.

Never import `@stash/mcp-*`, `@stash/web-*` or `@stash/ext-*`. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/workers.json`.

## Platform

`@stash/backend-platform`. The Worker entry builds the live layers from `env` (D1, Queue,
Vectorize, R2, KV, Workers AI, the `LinkEvents` Durable Object) and provides them to the feature layers. The entry may touch `env`
and the `fetch` / `queue` / `scheduled` handler arguments. Nothing else here should.

## Rules

- Keep the entry small: build layers, compose handlers, export the `fetch`, `queue` and `scheduled`
  handlers.
- Bindings and personal values (the owner's address `OWNER_EMAIL`, domain) come from env and
  Alchemy config, never from source. Secrets use `pass://` references in `.env` (see root `CLAUDE.md`).
- `apps/mcp` reaches this Worker through a Service Binding, so every endpoint it uses must be in
  the contracts `HttpApi`.
- `worker.ts` exports two ways in. The default `fetch` (the `*.workers.dev` route and the web
  Worker's `/api/*` proxy, which is how the custom domain reaches it) serves `StashApi` only. The named entrypoint `InternalApi` serves
  `StashApi` plus the contracts `InternalApi` (`@stash/backend-server/api-layer` →
  `internalLayer`), and only
  `apps/mcp`'s `API` binding targets it. Never add internal routes to the default `fetch`.

## Testing

Only checks of the whole Worker (see [docs/architecture.md](../../docs/architecture.md#tests-in-apps)):
the D1 migrations as files (`smoke/`) and the real Worker under `alchemy dev` (`e2e/`). The
composed layer, its wiring and user isolation are tested in `@stash/backend-server`, features in
their packages.

## File naming

- `src/worker.ts` (entry): the live layers from `env`, the `fetch`, `queue` and `scheduled`
  handlers over `@stash/backend-server` (`api-layer`, `events-upgrade`, `queue-handler`,
  `scheduled-handler`; see [packages/backend/CLAUDE.md](../../packages/backend/CLAUDE.md)), the
  `InternalApi` entrypoint and the `LinkEvents` Durable Object class. The cron expressions in
  `@stash/backend-server/scheduled-handler` stay in sync with `crons` on the `Api` Worker in the
  root `alchemy.run.ts`.
- `src/smoke-routes.ts`: dev-only `/_smoke/*` routes (on only under `alchemy dev`), with the
  synthetic screenshot data in `@stash/backend-testing/smoke-seed`; `/_smoke/invite` and
  `/_smoke/sign-in-methods` seed an invite and the owner's passkeys for the screenshots and the
  sign-in walk.
- `worker.ts` answers 503 on `/auth/google/*` until both `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET` are set (`@stash/backend-auth/login-not-configured`). Passkeys always
  work.
- `worker.ts` hands a WebSocket upgrade of `GET /events` to `handleEvents`
  (`@stash/backend-server/events-upgrade`), which passes it to the user's `LinkEvents` Durable
  Object. `worker.ts` exports that class (`LinkEvents`, a thin shell over `LinkEventsObject` from
  `@stash/backend-platform`); the binding `LINK_EVENTS` and its class migration are declared in
  `alchemy.run.ts`.
- `src/worker-env.ts`: binding types. Keep it in sync with the `Api` Worker's `env` in the root
  `alchemy.run.ts` (see [docs/alchemy.md](../../docs/alchemy.md)).
- `migrations/NNNN-<name>.sql`: the D1 schema, one forward-only file per change (never edit an
  applied file). A new table with user data has `user_id TEXT NOT NULL REFERENCES users (id) ON
  DELETE CASCADE` and its indexes start with it; no LIKE or GLOB pattern over 50 bytes; after a
  change, paste the schema the test prints into `packages/backend/platform/src/testing-schema.ts`.
  Alchemy applies them in numeric order on every `alchemy dev` / deploy.
  `smoke/d1-schema.test.ts` applies them to a fresh SQLite and checks tables, constraints and FTS5.
- `e2e/local-dev-smoke.test.ts` boots `alchemy dev` and checks health, D1, queue delivery and the
  live stream over the Durable Object. It is the only test that runs the real Worker in workerd.
