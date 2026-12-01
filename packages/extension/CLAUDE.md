# CLAUDE.md — packages/extension

Read the root [CLAUDE.md](../../CLAUDE.md) first. This file adds the rules for the extension context.
The deployable is `apps/extension` (see `apps/extension/CLAUDE.md`).

## Purpose

Features of the Zen / Firefox extension. Keep a later Safari Web Extension port possible.

| Package | Name | Contents |
|---|---|---|
| `capture/` | `@stash/ext-capture` | Hotkey saves the current tab, "Save all & close" for a window or Zen workspace |
| `popup/` | `@stash/ext-popup` | The toolbar popup's logic: the current page and whether it is saved, save and undo, following enrichment, recent links (opened in their space when the browser is in control mode), Not connected with Reconnect when the api rejects the token (`connect` asks the options page to start pairing as it opens: `takeConnectRequest`) (a post on X carries its author, words and preview in `popup-link`; the pending ones catch up with `GET /links?ids=…` while the popup is open), the connection, opening Stash and its search |
| `tab-sync/` | `@stash/ext-tab-sync` | Open-tab snapshots to the API on every tab change (debounced 1.5 s, sent only when the hash changed; window, last active and first seen time per tab; private windows left out), on start and every 5 min as a safety net, a retry alarm after a failure, and when they were last in sync |
| `device-commands/` | `@stash/ext-device-commands` | Poll and execute remote commands (for example close a tab); `device-mode`: this browser's mode (#196), read back on every poll and kept in storage, set from the options page; in `view` every command is refused (acked `failed`) |
| `platform/` | `@stash/ext-platform` | `browser.*` services and the api client; `browser-spaces`: `SpaceOf`, the space of a tab (the Zen workspace, else its tab group (a Zen folder), else its container (a Zen workspace's default container), else none), over a feature-detected `TabGroups` and `Containers`; `OpenInSpace`, which opens a link in its space's tab group (created when missing) |

The prefix is `ext-`, not `extension-`.

## May depend on

- `@stash/contracts-*`: call the API through `HttpApiClient` from `@stash/contracts-api` (built in
  `@stash/ext-platform`), and use the schemas from `@stash/contracts-domain`.
- `@stash/ext-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog.

Never import `@stash/backend-*`, `@stash/mcp-*` or `@stash/web-*`. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/extension.json`: ES2024 with DOM and `firefox-webext-browser` types. Add
`@types/firefox-webext-browser` (`catalog:`) to the package's devDependencies. If a package has
`.vue` files (an options page), follow the vue-tsc convention in
`packages/config/oxlint/README.md`.

## Platform

`@stash/ext-platform` is the only package that touches `browser`, `chrome`, `fetch` or other
runtime globals. It wraps `browser.tabs`, `browser.storage`, `browser.alarms`,
`browser.commands`, the toolbar button (`browser.browserAction` / `browser.action`) and the
extension's own pages (the options page, closing the popup, the install event) as Effect services, provides the authenticated api client (per-device API
token), and exports in-memory layers as `./testing`. Differences between browsers, including the
future Safari port, live only here.

## Rules

- A save and a tab report carry the tab's space from `SpaceOf`. Features never read workspaces
  or tab groups themselves.
- Features depend on platform services and never call `browser.*` directly.
- Background work is driven by alarms through the platform's `alarms` service, not by `setInterval`,
  because event pages get suspended.
- The API token comes from extension storage, set on the options page. Never hardcode it, and
  never commit a Stash address: the build gets its own from env (`apps/extension/build-origin.ts`).

## Testing

Vitest with `@effect/vitest`. Provide the feature layer plus `@stash/ext-platform/testing` (fake
tabs, storage, alarms and api) with synthetic tabs and URLs, and assert on the calls and state.

## File naming

- `capture/src/save-current-tab.ts`, `capture/src/save-all-and-close.ts`
- `tab-sync/src/tabs-snapshot.ts`, `device-commands/src/commands-poller.ts`
- `platform/src/browser-tabs.ts`, `platform/src/testing.ts`
- `popup/src/popup-view.ts`, `popup/src/save-page.ts`, `popup/src/open-stash.ts`
- `capture/test/save-current-tab.test.ts`
