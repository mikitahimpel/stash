# CLAUDE.md — apps/mac-agent

Read the root [CLAUDE.md](../../CLAUDE.md) first.

## Purpose

A small Node process on a Mac, run by launchd. It reads open iPhone Safari tabs from the iCloud Tabs
database (`~/Library/Containers/com.apple.Safari/Data/Library/Safari/CloudTabs.db`, which needs
Full Disk Access) and posts snapshots to the API with a per-device API token whenever Safari writes
the database (`cloud-tabs-watcher.ts` watches its directory, FSEvents through `fs.watch`; the
writes are debounced), with a slow poll as the fallback.

The app is the entry point only: `src/main.ts` reads the env and wires the Node layers to the
packages of the mac-agent context (`packages/mac-agent/*`, see
[packages/mac-agent/CLAUDE.md](../../packages/mac-agent/CLAUDE.md)), which hold the reader, the
watcher, the poster and the loop, with their tests.

## May depend on

- `@stash/mac-agent-*`.
- `@stash/contracts-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`effect`, `@effect/platform-node`, a SQLite driver).

Never import `@stash/backend-*`, `@stash/mcp-*`, `@stash/web-*` or `@stash/ext-*`. oxlint enforces
this.

## tsconfig base

`@stash/config-tsconfig/node.json`: ES2024 with `@types/node`. Add `@types/node` (`catalog:`) to
devDependencies.

## Platform

There is no platform package. `src/main.ts` provides the `@effect/platform-node` layers
(`NodeFileSystem`, `NodeHttpClient`, `NodeRuntime`).

## Rules

- Open `CloudTabs.db` read-only. Never write to Safari's files.
- The API URL, device token and DB path come from env. From a checkout (`install.sh`) the token is
  a `pass://` reference resolved by `pp run`. The standalone installer (`install-standalone.sh`,
  served by the web app with the bundle from `bundle.config.ts`) writes it into the user's
  launchd plist with mode 600. Never commit it.
- The launchd plist in the repo uses placeholders, not real paths or usernames.

## Testing

No unit tests here ([docs/architecture.md](../../docs/architecture.md#tests-in-apps)): code that needs one belongs in
`packages/mac-agent/*`. The app keeps one end-to-end check of its installers
(`e2e/launchd-plist.test.ts`: it runs `install.sh --print` and `install-standalone.sh` and checks
the plists they write).

## File naming

- `src/main.ts` (wiring only)
- `launchd/com.stash.mac-agent.plist` (template), `install.sh`, `uninstall.sh`, `README.md`
- `install-standalone.sh` (no checkout, no `pp`: downloads the bundle and writes its own plist),
  `bundle.config.ts` (`pnpm bundle` → `dist/stash-mac-agent.mjs`)
- `e2e/launchd-plist.test.ts`
