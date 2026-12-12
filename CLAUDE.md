# CLAUDE.md — stash (repo root)

Stash collects links and open tabs from every device into one searchable, AI-organized store.
The full design is in [docs/architecture.md](docs/architecture.md). This file holds the rules
every context shares. Each context adds its own rules in its `CLAUDE.md`. You should never need
to read another context's code or `CLAUDE.md`.

## Repo map

```
apps/                 bin: entry points only (wiring, configs, manifests, migrations); tests only in smoke/ and e2e/
  api/                Cloudflare Worker: Effect HttpApi server, queue consumer, cron    → apps/api/CLAUDE.md
  mcp/                Cloudflare Worker: remote MCP server, calls api via Service Binding → apps/mcp/CLAUDE.md
  web/                Vue 3 SPA on Workers Static Assets                                → apps/web/CLAUDE.md
  extension/          WXT extension for Zen / Firefox                                   → apps/extension/CLAUDE.md
  mac-agent/          Node process under launchd, reads Safari iCloud Tabs              → apps/mac-agent/CLAUDE.md
  migrate/            one-off import CLI (Zen sessions, Craft export)                   → apps/migrate/CLAUDE.md
  codegen/            writes the Swift API client into packages/ios/api (`pnpm codegen`) → apps/codegen/CLAUDE.md
  ios/                iPhone app: XcodeGen project, app, share extension, App Intent (Swift) → apps/ios/README.md
  landing/            the public landing page at seelater.link: static Vite build, no JS → apps/landing/CLAUDE.md
packages/             lib: all the code, each package with its unit tests
  contracts/          the ONLY code shared across contexts (domain schemas, HttpApi, openapi.json, swift-gen) → packages/contracts/CLAUDE.md
  backend/            api features (links, enrichment, search, tabs, auth, users, digest), server → packages/backend/CLAUDE.md
  mcp/                MCP tools                                                         → packages/mcp/CLAUDE.md
  web/                web features and UI kit                                           → packages/web/CLAUDE.md
  extension/          extension features                                                → packages/extension/CLAUDE.md
  migrate/            import parsers (Zen, Craft) and the batch importer                → packages/migrate/CLAUDE.md
  mac-agent/          mac-agent features: cloud-tabs (Safari's database), tab-sync      → packages/mac-agent/CLAUDE.md
  ios/                Swift packages, outside pnpm: api/ (generated client), platform/, auth/, capture/, links/, open-tabs/, ui/ → packages/ios/CLAUDE.md
  config/             tsconfig/ (per-context bases), oxlint/ (shared config + boundary rules), vitest/ (shared base), app-tests/ (the apps/ test rule)
docs/                 architecture.md, contributing.md (how to add a package), deploy.md, native.md (plan)
```

**Apps are bin, packages are lib.** An app holds what a runtime, a build tool or the deploy reads
(the Worker or `main.ts`, Vite / WXT configs, manifests, icons, migrations, install scripts) and
wires layers; all other code is in packages. If a file in an app needs a unit test, move it to a
package with its test. An app keeps only smoke tests (`apps/<app>/smoke/`: the app in the test
process, through an entry, or its own files) and end-to-end tests (`apps/<app>/e2e/`: the app as
its own process); in `apps/ios`, only XCUITests in `e2e/`. `pnpm check:app-tests` enforces this
before every `test` ([docs/architecture.md](docs/architecture.md#tests-in-apps)).

Workspace globs are `apps/*` and `packages/*/*`. A package is `packages/<context>/<name>`, and
packages are never nested inside another package.

## Commands

```sh
nix develop                                                             # the dev shell from flake.nix: Node, pnpm, xcodegen, gh, jq
pnpm install                                                            # inside it (pnpm's version is packageManager)
pnpm turbo run lint format:check typecheck test --filter=...[origin/main]  # check what changed (run before every commit)
pnpm turbo run lint format:check typecheck test                         # check everything (what CI runs)
pnpm --filter @stash/<package> test                                     # one package
pnpm format                                                             # oxfmt --write the whole repo
pnpm dev:api                                                            # api Worker + D1 + Queue + web Static Assets locally via Alchemy (no credentials), see docs/alchemy.md
pnpm dev:web                                                            # web SPA with hot reload (Vite on 0.0.0.0:5173)
pnpm codegen                                                            # Swift client + fixtures into packages/ios/api (before any Swift build)
pnpm check:app-tests                                                    # tests in apps/ are smoke or e2e only (turbo runs it before `test`)
PROTON_PASS_AGENT_REASON="stash deploy" pp run --env-file .env -- pnpm exec alchemy deploy --stage prod --yes  # real deploy (prod: the custom domain), see docs/deploy.md
```

- Lint is `oxlint`, format is `oxfmt` (`printWidth` 100; Markdown is not formatted), typecheck is
  `tsc` (TypeScript 7), or `vue-tsc` (TypeScript 6 from `catalog:vue`) in packages with `.vue` files.
  Tests use Vitest.
- **Every tool the project needs is defined once, in `flake.nix`** (`nix develop`; CI runs each
  step in it): Node, `xcodegen`, `gh`, `jq`. pnpm's version is `packageManager` in
  `package.json`, run through Corepack. Xcode can't come from Nix, so `xcodeVersion` in the flake
  names the one to use and the shell warns on another. Add a new tool to the flake, never to a
  README as an install step; npm tools stay dependencies in the catalog.
- Every package defines the same four scripts: `lint`, `format:check`, `typecheck`, `test`.
- Versions come from the pnpm catalog (`pnpm-workspace.yaml`). Use `"catalog:"` in `package.json`,
  never a literal version, and add new third-party deps to the catalog first.

## Resource limits

The dev machine is shared, so the repo caps its own parallelism and every agent and CI inherit it:

- **Turbo: 4 tasks at once**, from `"concurrency": "4"` in `turbo.json`. It applies to the root
  scripts and to direct `pnpm turbo run …` calls alike
  (`packages/config/tsconfig/test/turbo-concurrency.test.ts` checks it).
- **Vitest: 2 workers per run**, from `maxWorkers: 2` in `@stash/config-vitest`, which every
  package's `vitest.config.ts` merges (`packages/config/vitest/test/max-workers.test.ts` checks it).
  The root `vitest.config.ts` sets the same cap.

Agents must not raise these caps (no higher `--concurrency`, `maxWorkers` or `VITEST_MAX_WORKERS`,
no package config that sets `maxWorkers`), and must not start full-repo runs in parallel, such as
two `pnpm turbo run …` at once. Prefer `--filter=...[origin/main]` to a full run.

## Context isolation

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
| `apps/landing` | — (no `@stash/*` package but `config/*`) |
| `packages/ios/*` (Swift) | each other; no pnpm package, reads only the generated sources |
| `apps/ios` (Swift) | `packages/ios/*` |
| `packages/config/*` | — (consumed by all, as dev tooling) |

- Package names carry the context prefix: `@stash/contracts-*`, `@stash/backend-*`, `@stash/mcp-*`,
  `@stash/web-*`, `@stash/ext-*` (extension), `@stash/migrate-*`, `@stash/mac-agent-*`,
  `@stash/config-*`. oxlint's `no-restricted-imports` rejects other contexts' prefixes per directory.
- A package imports only what its `package.json` declares. Never reach into another package with a
  relative path (`../../other-package/src/...`). Import it by name through its `exports`.
- **Contracts first.** A feature that crosses contexts starts with a change in `packages/contracts`
  (schema or HttpApi endpoint), and then each context implements its side against the contract.
  Don't share logic across contexts in any other way. Duplicating small logic is fine and is
  preferred over sharing it.

## Conventions

- **kebab-case everywhere**: folders, files (including `.vue`), and `exports` subpaths. oxlint's
  `unicorn/filename-case` enforces this. Identifiers stay idiomatic TS (`LinksRepo`, `<LinkCard />`).
- **Explicit `exports` is the public API.** List every public module, with no wildcards. Anything
  not listed is private, so there are no `internal/` folders.
- **No barrels.** No `index.ts` that re-exports. Consumers import the module they need:
  `import * as Link from "@stash/contracts-domain/link"`.
- **`"sideEffects": false`** in every package.
- **Just-in-time packages.** `exports` point at `.ts` / `.vue` source. The consumer bundles them,
  and packages have no build step and no `dist/`.
- **Effect-style modules.** One concern per module. Import domain modules as namespaces.
- **By use case, not by file type.** Keep a package flat until it has more than about 5–7 files,
  then add one folder per scenario (`list/`, `details/`). No `utils/`, `helpers/`, `services/` or
  `components/` dumps.
- **`<concept>-<role>` file names:** `links-repo.ts`, `save-link.ts`, `links-list-page.vue`,
  `link-details-atoms.ts`, `links-repo.test.ts`.
- **`import/no-cycle`** is on.

## Users

A Stash has an owner and invited members, and every row of user data belongs to one of them
([docs/architecture.md](docs/architecture.md#users)). Three rules hold everywhere:

- **Every query names its user.** A table with user data has `user_id`; a repo method requires
  `CurrentUser` (`@stash/contracts-api/security`) and filters on it. Never add a query, a vector
  query, an R2 key listing or an event without it, and never pass a user id from a request body.
- **Another user's thing does not exist.** The answer for it is the answer for a missing id (404),
  with nothing of theirs in it.
- **A new endpoint gets a case** in `packages/backend/server/test/user-isolation.test.ts`, which
  fails until it has one.

## Platform rule

Only a context's `platform` package (`packages/<context>/platform`) may touch runtime globals:
`window`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `navigator`, `fetch`,
`chrome`, `browser`. oxlint's `no-restricted-globals` bans them everywhere else (`.vue` templates
are exempt). Feature code depends on Effect services from `platform`. Apps provide the live layers,
and tests provide in-memory layers (each platform package exports them as `./testing`). The
mac-agent and migrate contexts have no platform package, so they keep Node APIs at their edges
behind services.

## Effect v4

- `effect@4.0.6`, pinned exactly through the catalog together with `@effect/*` at the same version.
  Don't bump one `@effect/*` package alone.
- In v4, much of what v3 kept in `@effect/platform` lives under `effect/unstable/*` (HTTP, HttpApi,
  and similar). **`effect/unstable/*` may break in minor releases**, so the pin is exact on
  purpose. Treat any upgrade as a deliberate change and run the full check.
- v4 APIs differ from v3. Most blog posts, examples and model memory describe v3. Verify names and
  signatures against the `.d.ts` files in `node_modules/effect`, not from memory.
- Test Effect code with `@effect/vitest` (`it.effect`) and provide dependencies as Layers.

## Public repo hygiene

- The repo is public. Never commit secrets, tokens, account IDs, domains, real e-mail addresses or
  logins. Personal values come from env (the owner's address is `OWNER_EMAIL`). The one exception,
  committed at the owner's request in `alchemy.run.ts`, is the prod domain: `seelater.link` (the
  landing page, `LANDING_DOMAIN`) with `app.seelater.link` (the app, `/api`, `/mcp`), and the former
  prod hostname `stash.mikitahimpel.com`, which still redirects there. The README, `docs/deploy.md`
  and `apps/ios/project.yml` name them too. No other domain, and never the account's `workers.dev`
  subdomain.
- Never hardcode, log or print secret values. That includes command output, test snapshots and
  error messages.
- User data never enters git. Test fixtures are synthetic: invented URLs (`https://example.com/...`),
  titles and devices. Migration dumps go to the gitignored `data/` folder.
- `.alchemy/`, `.wrangler/` and `.env*` are gitignored (except `.env.example`). Keep them that way.

## Secrets

- Project secrets live in the Proton Pass vault **`Stash`**. There is one item per service, and
  fields are named after the env var they feed.
- A reference is `pass://Stash/<item title>/<field>`. It must match the vault item title and field
  name **exactly, case-sensitive** (the Anthropic item is titled `Anthropic`, not `anthropic`).
- The committed root `.env.example` holds the references. Copy it to `.env`, which is gitignored
  and must stay that way. Both files hold only `pass://` references, never real values.

  | Env var | Reference | Status |
  |---|---|---|
  | `ANTHROPIC_API_KEY` | `pass://Stash/Anthropic/api_key` | item exists |
  | `CLOUDFLARE_ACCOUNT_ID` | `pass://Stash/Cloudflare/account_id` | item exists |
  | `CLOUDFLARE_API_TOKEN` | `pass://Stash/Cloudflare/api_token` | item exists |
  | `SESSION_SECRET` | `pass://Stash/app/session_secret` | planned |
  | `STASH_API_URL` | `pass://Stash/migrate/api_url` | planned |
  | `STASH_API_TOKEN` | `pass://Stash/migrate/api_token` | planned |
  | `GOOGLE_CLIENT_ID` | `pass://Stash/Google/CLIENT_ID` | item exists (Sign in with Google) |
  | `GOOGLE_CLIENT_SECRET` | `pass://Stash/Google/CLIENT_SECRET` | item exists (Sign in with Google) |
  | `APPLE_TEAM_ID` | `pass://Stash/Apple/APPLE_TEAM_ID` | item exists (iPhone app signing, apple-app-site-association) |
  | `WEB_EXT_API_KEY` | `pass://Stash/AMO/jwt_issuer` | planned (extension signing) |
  | `WEB_EXT_API_SECRET` | `pass://Stash/AMO/jwt_secret` | planned (extension signing) |

- The `Anthropic`, `Cloudflare`, `Google` and `Apple` items exist. `Anthropic` and `Cloudflare` are all a
  deploy needs (see [docs/deploy.md](docs/deploy.md)); `Google` turns on Sign in with Google, and
  its fields are upper case (`CLIENT_ID`, `CLIENT_SECRET`); `Apple` holds the Team ID the iPhone
  app is signed with (`APPLE_TEAM_ID`). Neither the Cloudflare account id nor any other value from
  them may appear in a committed file.
- `OWNER_EMAIL` is not a secret and has no vault item, but it is personal: set it in your own
  `.env` or shell, never in a committed file (see [docs/deploy.md](docs/deploy.md)).
- **Planned items (`app`, `migrate`, `AMO`) are not created in the vault
  yet.** Their item titles above are placeholders. They stay commented out in `.env.example`. When
  an item is created, uncomment its lines and change the reference to match the real item title
  exactly (case-sensitive), then update this table.
- To run a command that needs secrets, first set `PROTON_PASS_AGENT_REASON` to a short reason, then
  run it through `pp run`:

  ```sh
  PROTON_PASS_AGENT_REASON="classifier smoke test" pp run --env-file .env -- <cmd>
  ```

- A new secret gets an item (or a field on the service's existing item) in `Stash`, plus a line in
  `.env.example` and in this table.
