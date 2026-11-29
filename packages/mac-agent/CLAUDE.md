# CLAUDE.md — packages/mac-agent

Read the root [CLAUDE.md](../../CLAUDE.md) first. This file adds the rules for the mac-agent
context. The deployable is `apps/mac-agent` (see `apps/mac-agent/CLAUDE.md`): it only wires these
packages to the Node layers and runs them under launchd.

## Purpose

Read the open iPhone Safari tabs on a Mac and post them to the API.

| Package | Name | Contents |
|---|---|---|
| `cloud-tabs/` | `@stash/mac-agent-cloud-tabs` | `cloud-tabs-reader`: the devices and tabs in Safari's iCloud Tabs database (`CloudTabs.db`, read-only through `node:sqlite`); `cloud-tabs-watcher`: a stream of the database's changes (FSEvents through `FileSystem.watch` on its directory) |
| `tab-sync/` | `@stash/mac-agent-tab-sync` | `device-map`: the iCloud device → Stash device map, kept in a state file; `post-snapshots`: registers each iCloud device and posts its snapshot when it changed; `sync-loop`: one run on start, after each settled database write and on a slow poll |

## May depend on

- `@stash/contracts-*`: call the API with `HttpApiClient` from `@stash/contracts-api`, and use the
  schemas from `@stash/contracts-domain`.
- `@stash/mac-agent-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`effect`, `@effect/platform-node`).

Never import `@stash/backend-*`, `@stash/mcp-*`, `@stash/web-*`, `@stash/ext-*` or another
context's packages. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/node.json`: ES2024 with `@types/node`. Add `@types/node` (`catalog:`) to
devDependencies.

## Platform

There is no platform package. Feature code takes `FileSystem` and `HttpClient` as Effect services
and puts Node and SQLite access behind small services at the edge (`cloud-tabs-reader`), so the
logic is tested with in-memory layers. The Node layers (`@effect/platform-node`) are provided only
by `apps/mac-agent`.

## Rules

- Open `CloudTabs.db` read-only. Never write to Safari's files.
- Paths, the API URL and the device token come from env (`Config`), never from code.
- The code runs on macOS. Keep it testable on Linux through its services: a synthetic database, a
  fake `FileSystem`, a stub API.

## Testing

Vitest with `@effect/vitest`. Test the reader against a synthetic SQLite fixture
(`cloud-tabs/test/fixtures/make-cloud-tabs-db.ts`: invented devices, tabs and URLs), never a copy of
a real `CloudTabs.db`. Test the poster and the loop with the stub API
(`tab-sync/test/fixtures/stub-api.ts`), and the watcher with a fake `FileSystem`
(`FileSystem.layerNoop` with `watch`).
