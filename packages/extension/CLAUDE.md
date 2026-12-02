# CLAUDE.md — packages/extension

Read the root [CLAUDE.md](../../CLAUDE.md) first. This file adds the rules for the extension context.
The deployable is `apps/extension` (see `apps/extension/CLAUDE.md`).

## Purpose

Features of the Zen / Firefox extension. The same code runs as a Safari Web Extension inside the
iPhone app (`apps/ios`), where only tab sync runs (see "Safari on iPhone" below).

| Package | Name | Contents |
|---|---|---|
| `capture/` | `@stash/ext-capture` | Hotkey saves the current tab, "Save all & close" for a window or Zen workspace, and its confirmation page (`save-all-and-close-page.vue` with `save-all-and-close-actions`) |
| `popup/` | `@stash/ext-popup` | The toolbar popup's logic: the current page and whether it is saved, save and undo, following enrichment, recent links (opened in their space when the browser is in control mode), Not connected with Reconnect when the api rejects the token (`connect` asks the options page to start pairing as it opens: `takeConnectRequest`) (a post on X carries its author, words and preview in `popup-link`; the pending ones catch up with `GET /links?ids=…` while the popup is open), the connection, opening Stash and its search; the popup page (`popup-page.vue`, `popup-actions`) and the extension's look (`tokens.css`, the logo SVGs) |
| `options/` | `@stash/ext-options` | The options page: pairing with the web app (`pair-extension`), a device token by hand (`save-config`), the connection and last activity (`options-view`), and the page with its `options-actions` |
| `tab-sync/` | `@stash/ext-tab-sync` | Open-tab snapshots to the API on every tab change (debounced 1.5 s, sent only when the hash changed; window, last active and first seen time per tab; private windows left out), on start and every 5 min as a safety net, a retry alarm after a failure, and when they were last in sync |
| `device-commands/` | `@stash/ext-device-commands` | Poll and execute remote commands (for example close a tab); `device-mode`: this browser's mode (#196), read back on every poll and kept in storage, set from the options page; in `view` every command is refused (acked `failed`) |
| `build/` | `@stash/ext-build` | What the build and its packaging compute, free of browser and Node APIs: `build-origin` (the Stash a build belongs to, from `STASH_WEB_ORIGIN`, as Vite's `define`), `xpi-version` (the dated version of a signed `.xpi`), `xpi-info` (the `{ signed }` file beside it, which the web app's Connect page reads) |
| `platform/` | `@stash/ext-platform` | `browser.*` services and the api client; `host-app`: `HostApp`, native messages to the app that contains the extension, and `ExtensionConfig.layerHostApp`, the config asked of it on every `get` (Safari on iPhone, `live`'s `layerSafari`); `browser-spaces`: `SpaceOf`, the space of a tab (the Zen workspace, else its tab group (a Zen folder), else its container (a Zen workspace's default container), else none), over a feature-detected `TabGroups` and `Containers`; `OpenInSpace`, which opens a link in its space's tab group (created when missing) |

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
`.vue` files (a page), follow the vue-tsc convention in
`packages/config/oxlint/README.md`. `@stash/ext-build` runs in the build (Node) and in the bundle,
so it uses `@stash/config-tsconfig/base.json` and no runtime at all.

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
- The API token comes from extension storage, set on the options page (in Safari on iPhone, from
  the iPhone app, see below). Never hardcode it, and
  never commit a Stash address: the build gets its own from env (`@stash/ext-build/build-origin`).

## Safari on iPhone

`apps/extension` builds for Safari too (`build:safari`), and `apps/ios` embeds that build as its
Safari Web Extension. It only reports the phone's tabs: the background runs `@stash/ext-tab-sync`
on `Live.layerSafari`, the pages are not in the build, and there are no hotkeys or commands.

- The config is the iPhone app's: `ExtensionConfig.layerHostApp` asks the app on every `get`
  (`HostApp.request({ type: "stash/config" })`) and keeps nothing in storage. The app answers
  `{ state: "signed-in", apiBaseUrl, deviceToken }` with its own `ios` device token, or
  `{ state: "signed-out" }` (`Missing`). `set` fails with `Managed`; `clear` does nothing.
- Safari lacks some APIs (tab groups, containers, some tab and window events). Feature-detect
  them in `platform`; features never check the browser.
- The background page is not persistent there. `Tabs.wakeOnTabChanges` registers listeners
  synchronously at the top of the entrypoint so Safari wakes it for tab events.

## Pages

The popup, options and "Save all & close" pages are `.vue` files in their packages. The app's
entrypoints only build the live runtime and mount them. A page only shows state and calls its
`actions` (`popup-actions`, `options-actions`, `save-all-and-close-actions`: each runs the
package's effects on a `ManagedRuntime`). Packages with `.vue` files typecheck with `vue-tsc`
and `"typescript": "catalog:vue"`.

- The options page gets the device token by pairing with the web app (`pair-extension.ts`: a
  one-time code, `/connect/extension?code=…`, then `pairings.claim`). The normal path is one
  button, **Connect to Stash**, with nothing to type. Another address sits behind "Use a different
  Stash", and the token by hand behind that. The token is stored with the platform `storage`
  service. Once connected, a segmented control sets what Stash may do in this
  browser (View only or Control browser, #196) through the device's own `PATCH /devices/:id`.
- The options page uses no default browser controls: every button and field takes the tactile
  classes of `popup/src/tokens.css`. Disconnecting asks first.
- The toolbar popup pairs nothing itself: "Connect this browser" (or "Reconnect", when Stash
  rejected the token, #224) opens the options page, which starts pairing at once, because a popup
  closes as soon as another tab opens.
- A post on X (`link.post`) is a recent row in a post's order, as in the web Inbox ("Media rows"
  in [docs/design.md](../../docs/design.md)): the author's line (16px picture, name, verified
  mark, @handle, age) first, then the post's words on two lines; the preview is its first photo or
  video poster (with a play mark), else the site's initial (the author's picture is on the line
  beside it). A post that could not be read is an ordinary row that says `Post unavailable`.
  Remote pictures load lazily with `referrerpolicy="no-referrer"`. The popup is at most 600px
  tall (Firefox's limit): past it the recent list scrolls up and down inside, never sideways.
- Removing a link is a hard delete. The popup never puts the focus on Undo or Remove, offers the
  one-click Undo only for a link its own Save just created (`created: true`), and asks before
  removing any other.
- Pages look like the web app. `popup/src/tokens.css` is a copy of the web design tokens
  (`packages/web/ui/src/styles.css`); keep the values in step by hand, never import `@stash/web-*`.
  Light and dark follow `prefers-color-scheme`. The options page takes it from
  `@stash/ext-popup/tokens.css`.
- The logo is the Well mark ("Logo" in [docs/design.md](../../docs/design.md#logo)).
  `popup/src/stash-mark.svg` and `popup/src/stash-mark-sm.svg` are copies of the web kit's, kept
  in step by hand. `apps/extension/scripts/icons.ts` draws the extension's icons from them.

## Testing

Vitest with `@effect/vitest`. Provide the feature layer plus `@stash/ext-platform/testing` (fake
tabs, storage, alarms and api) with synthetic tabs and URLs, and assert on the calls and state.

Each page has one page test for what only the page decides, mounted in happy-dom over fake
`actions`: `popup/test/popup-page.test.ts` (where the focus goes, that removing a link takes a
deliberate click, a post's row in a post's order) and `options/test/options-page.test.ts` (one
button and no field in the normal path, the confirmation before a disconnect).
`options/test/options-actions.test.ts` walks the pairing round trip on the in-memory platform.

## File naming

- `capture/src/save-current-tab.ts`, `capture/src/save-all-and-close.ts`
- `tab-sync/src/tabs-snapshot.ts`, `device-commands/src/commands-poller.ts`
- `platform/src/browser-tabs.ts`, `platform/src/testing.ts`
- `popup/src/popup-view.ts`, `popup/src/save-page.ts`, `popup/src/open-stash.ts`,
  `popup/src/popup-actions.ts`, `popup/src/popup-page.vue`
- `options/src/options-page.vue`, `options/src/options-actions.ts`, `options/src/options-view.ts`,
  `options/src/pair-extension.ts`, `options/src/save-config.ts`
- `capture/src/save-all-and-close-page.vue`, `capture/src/save-all-and-close-actions.ts`
- `capture/test/save-current-tab.test.ts`
