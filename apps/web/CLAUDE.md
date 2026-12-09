# CLAUDE.md — apps/web

Read the root [CLAUDE.md](../../CLAUDE.md) and [packages/web/CLAUDE.md](../../packages/web/CLAUDE.md) first.

## Purpose

The entry of the Vue 3 SPA: `src/main.ts`, the Vite config, the Tailwind entry, the PWA manifest
and icons, and the `Web` Worker. It is served as Workers Static Assets. It mounts the shell from
`@stash/web-shell` (router, layout, header, atom registry with the live layers; see
[packages/web/CLAUDE.md](../../packages/web/CLAUDE.md#shell)) and holds no feature or shell logic.
The browser checks live in `@stash/web-checks`; `scripts/` holds thin entries that run them on
this app.

## May depend on

- `@stash/contracts-*`.
- `@stash/web-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`vue`, `vue-router`, `vite`, Tailwind and so on).

Never import `@stash/backend-*`, `@stash/mcp-*` or `@stash/ext-*`. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/web.json`. It typechecks with `vue-tsc` and `"typescript": "catalog:vue"`.

## Platform

`@stash/web-platform`. `src/main.ts` builds the registry of `@stash/web-shell/app-registry`,
which provides its live layers (and the live api client from `@stash/web-api-client`) to the app. Runtime globals stay inside `@stash/web-platform`, and the
app shell doesn't use them either.

## Rules

- Dev server: `vite --host 0.0.0.0` so it opens from other machines.
- Vite blocks requests whose `Host` header isn't on its allowlist. To open the dev or preview
  server by hostname (for example a Tailscale name), list the extra hosts in
  `STASH_DEV_ALLOWED_HOSTS` (comma-separated): `STASH_DEV_ALLOWED_HOSTS=myhost pnpm dev:web`.
  `vite.config.ts` reads it into `server.allowedHosts` and `preview.allowedHosts`. Unset keeps
  Vite's default. Never hardcode machine names.
- The api is same-origin under `/api` (see [docs/deploy.md](../../docs/deploy.md#same-origin-api)).
  `src/web-worker.ts` is the `Web` Worker: it runs first for every path but `/assets/*` and
  `/downloads/*`. It forwards `/api` and `/api/*` to the api through the `API` Service Binding with
  the prefix stripped, on any host. On a stage with a custom domain it also forwards the MCP
  server's paths (`/mcp`, `/authorize`, `/token`, `/register`, `/.well-known/oauth-*`) to the mcp
  Worker through the `MCP` binding, URL unchanged, and answers a GET of a page on its old
  `*.workers.dev` host with a 301 to the domain (see
  [docs/deploy.md](../../docs/deploy.md#custom-domain)). On every host it answers a GET of
  `/.well-known/apple-app-site-association` itself (`webcredentials` for the iPhone app's
  `<APPLE_TEAM_ID>.<APPLE_BUNDLE_ID or link.seelater.ios>`, 404 without a valid Team ID).
  Everything else goes to `ASSETS`. **Never
  add an SPA route under one of the MCP paths**: `smoke/web-worker.test.ts` checks the router
  against them. A Workers entry may export only handlers, so it exports nothing but `default` and
  types. The SPA's api base URL defaults to
  `/api` (`@stash/web-api-client/api-base-url`) and `VITE_API_BASE_URL` overrides it, never a
  hardcoded URL. The Vite dev and preview servers proxy `/api` (WebSockets too, for the live stream) to `STASH_DEV_API_URL` (default
  `http://localhost:8787`, `alchemy dev`).
- `scripts/<check>.ts` are entries only: each calls `run(appDir)` of a module of
  `@stash/web-checks` (`check:live` calls `run()`, it reads its origin from the env). The package
  scripts keep their names: `screenshots`, `audit:layout`, `walk:connect`, `walk:sign-in`,
  `check:tab-switch`, `check:loading`, `check:live-updates` and `check:live` (the check of a
  deployed origin, see [docs/deploy.md](../../docs/deploy.md#check-a-deploy)). What each does is
  in [packages/web/CLAUDE.md](../../packages/web/CLAUDE.md#checks).

## Testing

Checks of this app's own files only: the Worker (`smoke/web-worker.test.ts`), the `@source` list
(`smoke/styles.test.ts`), the icons (`smoke/brand-icons.test.ts`), the build memo
(`smoke/build-memo.test.ts`) and the templates it bundles (`smoke/feature-classes.test.ts`). The
shell's behavior is tested in `@stash/web-shell`, features in their packages.

## File naming

- `src/main.ts`: builds the registry and the router of `@stash/web-shell`, mounts the theme and,
  for a signed-in user, the live link updates, and preloads the header tabs once the app is idle.
- `src/styles.css`: imports the kit's styles and lists every `@stash/web-*` package with
  templates (the shell and the features) under `@source`, or Tailwind drops the classes only that package uses.
  `smoke/styles.test.ts` checks the list against `dependencies`.
- `scripts/brand-icons.ts` (`pnpm --filter @stash/web icons`): draws `public/favicon.svg`, the
  favicon PNGs, the `apple-touch-icon` and the manifest icons from the kit's logo SVGs, and
  `docs/screenshots/brand-icons.png`; see "Logo" in [docs/design.md](../../docs/design.md#logo).
  Never export an icon by hand. `smoke/brand-icons.test.ts` checks the sizes and the opaque icons.
- `scripts/build-memo.ts`: the inputs of the build as the `memo.include` globs of the `Web`
  resource, the one module this app exports (`@stash/web/build-memo`, for `alchemy.run.ts`). A
  `../` glob is not filtered by `.gitignore`, so each one names real inputs and never a whole app
  (`../extension/**` walks `node_modules`). `smoke/build-memo.test.ts` checks it. Add a glob here
  when `build:deploy` starts to read a new place.
- `smoke/feature-classes.test.ts`: scans the templates of the shell, the feature packages and the
  kit's `/_ui` gallery for classes that style controls or rows (see `packages/web/CLAUDE.md`,
  "Rules").
- `src/web-worker.ts` (the `Web` Worker entry, see Rules)
- `vite.config.ts` (it also publishes `docs/ios-shortcut.md` and `docs/mcp-connector.md` at
  `/docs/*`, for the onboarding card), `public/manifest.webmanifest`, `public/favicon.svg`, `public/icons/*`
