# CLAUDE.md — packages/web

Read the root [CLAUDE.md](../../CLAUDE.md) first. This file adds the rules for the web context.
The deployable is `apps/web` (see `apps/web/CLAUDE.md`).

## Purpose

Features and UI for the Vue 3 web app: search, feeds, the "Open now" tab view and settings. The
app can be installed to the iPhone home screen.

| Package | Name | Contents |
|---|---|---|
| `links/` | `@stash/web-links` | Inbox: feeds (Inbox: not done; New, Seen, Done), links as media rows grouped by day, 30-day counts in the subtitle, tag, type and space filters (a space: the browser's Zen workspace or tab group a link was saved from, a quiet `SpaceChip` on the row and the link's page), one Done action (E, D) with Undo in a toast, seen marked by opening a link; the same list as search results while the URL has `?q=`, or the one link a URL in `?q=` names, under the day it was saved; `save-typed-link` (the header field's save: pending row, then the link selected); a link's page (`/links/<id>`: preview or YouTube player, summary, tags, actions, details); a post on X as a row in a post's order and, on its page, as a post card (`post-display`); the `/save` result |
| `search/` | `@stash/web-search` | Search without a page: the header's one field (`search-box`, a combobox: text debounced into the Inbox's URL `/links?q=…`, recent searches under the focused empty field; one URL alone (`link-query`) looked up (`SearchAtoms.saved`, `GET /links?url=`) and offered as Open or Save, the save given by the app as the `save` prop), the line over the results (`search-bar`: count, mode, type / device / date menus), the URL state (`search-route`), the results that keep the last answer while the next loads (`use-search-results`), term marking; `/search` redirects to the Inbox |
| `open-tabs/` | `@stash/web-open-tabs` | "Open now": every device's open tabs as compact rows grouped by device (sticky headers that fold) and inside a device by space (Zen workspace, tab group), else by window, with the stale ones (open over 7 days) in a group of their own, a filter, row actions (save, copy link, open, done: save and close, close on device; a view-only device offers no close, and its Done only saves; a silent device, #224, shows its tabs under a `Notice` with Reconnect, none of them stale, with Save only), bulk save of picked or stale tabs and Done all of the stale ones, and a Saved mark on tabs that are already links (the api's `saved`); live from `tabs.updated` (`live-rows.ts`: closed rows fade, rows slide into place) |
| `settings/` | `@stash/web-settings` | Settings, opened from the account menu: `settings-layout` (the page header, the section list `settings-sections`, the open section) and one route per section (`/settings/<section>`; `/settings` is the list on a phone and the first section beside it from `sm` up; old one-page addresses lead to their section): `account/account-section` (name, role, a quiet line about today's AI summaries for a user with a daily cap, then `security/security-section`, the sign-in methods of #178: passkeys, linked Google accounts, add and remove, never the last way in), `devices/devices-section` (the section from `@stash/web-connect`, then the devices with their mode, View only or Control browser (a Zen only), and New token; a silent device says since when it is not reporting, with Reconnect and Remove; modes changed elsewhere show at once from `device.updated`), `members/members-section` (owner only: people, remove with a confirmation that their data is deleted, invite links shown once; a member is sent to `/settings`), `developer/developer-section` (API tokens, Revoke); theme atoms (for the account menu); `members-atoms` (the account, also for the menu's name); first-run onboarding card (used by Inbox and Open now) |
| `connect/` | `@stash/web-connect` | The "Devices & connections" section of Settings (`connect-section`, at `/settings/devices`): one row per source (iPhone, Zen, Mac, Claude) with its status and a guide that creates the device and token, prefills every value and waits for the first save; `/connect[?guide=…]` redirects to it; extension pairing (`/connect/extension`) |
| `auth/` | `@stash/web-auth` | Login page: Continue with passkey (primary), Google (only when `providers.google`), nothing else; `sign-in-atoms` for the passkey ceremonies and Google's start URL; `?signin=` errors from the Google callback; a return path outside the app (`/authorize/...`, the MCP sign-in) opens with a full page load. Also `/invite/<token>`: the same page, which says "You were invited to Stash", makes a passkey for the new account or sends the invite with Google (`invite-atoms` asks whether it still works); `me` atom, auth guard, account menu (a slot for the app's entries, Sign out) |
| `shell/` | `@stash/web-shell` | The app around the pages: router (feature routes, redirects, scroll, auth guard), layout, header (nav, search field, account menu), prefetch of the header tabs, ⌘K and `/`, the atom registry with the live layers; see "Shell" below |
| `checks/` | `@stash/web-checks` | Browser checks of the built app (layout audit, loading states, tab switch, live updates, Connect and sign-in walks, screenshots, the deployed-origin check) and their synthetic fixtures; see "Checks" below |
| `ui/` | `@stash/web-ui` | "Stash tactile" design system ([docs/design.md](../../docs/design.md)): control tokens, Geist, primitives, app shell, and the dev-only `/_ui` gallery (`ui-gallery-page`) |
| `api-client/` | `@stash/web-api-client` | `HttpApiClient` from contracts, plus shared atoms (`@effect/atom-vue`) |
| `platform/` | `@stash/web-platform` | Web APIs as Effect services |

## May depend on

- `@stash/contracts-*`: types and schemas from `@stash/contracts-domain`. The API itself is called
  only through `@stash/web-api-client`.
- `@stash/web-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog: `vue`, `vue-router`, `@effect/atom-vue`,
  `@effect/platform-browser` and so on.

Never import `@stash/backend-*`, `@stash/mcp-*` or `@stash/ext-*`. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/web.json`: ES2024 with DOM, `jsx: preserve`, `jsxImportSource: vue`, and
`vueCompilerOptions.strictTemplates`. A package with `.vue` files typechecks with
`vue-tsc --noEmit -p tsconfig.json` and takes `"typescript": "catalog:vue"` (TypeScript 6), because
vue-tsc can't run on TypeScript 7. See `packages/config/oxlint/README.md`. A package without
`.vue` files uses `tsc` and `catalog:`.

## Platform

`@stash/web-platform` is the only package that touches `window`, `document`, `localStorage`,
`sessionStorage`, `indexedDB`, `navigator` or `fetch` (`.vue` templates are exempt). It reuses
`@effect/platform-browser` (`BrowserKeyValueStore`, `IndexedDb`, `Clipboard`, `Permissions`,
`BrowserHttpClient`), adds its own services (`share`, `network`, `visibility` (with the window's focus), `theme`, `keyboard`, `live-socket`, `recent-searches`, `passkeys` over `@simplewebauthn/browser`), the plain readers `page-origin`, `page-scroll` and `idle` (`whenIdle`), `page-navigation` (a full page load, for Google and the MCP sign-in), and exports
in-memory layers as `./testing`. Features depend on the services, and `@stash/web-shell/app-registry` provides the
live layers.

## Rules

- State lives in atoms (`@effect/atom-vue`) that wrap Effect programs. Components stay thin: they
  read atoms and call actions.
- Each feature exports its routes (`./routes`) and the components other features may use.
  `@stash/web-shell` mounts the routes.
- Api queries (`ApiAtoms.query`, `ApiAtoms.pages`) are cached and revalidated: they outlive the
  page that reads them, so a page opened again shows its data at once and refreshes it in the
  background. A feature whose page is a header tab exports `preload` (the page's code) and
  `prefetch` (its code and first data, `ApiAtoms.prefetch`) from `./routes`; the shell's header calls
  them on idle and on hover. Pages show a skeleton only on a first load that takes over 150 ms,
  and then for at least 300 ms (`useDelayedLoading` from `@stash/web-ui/use-delayed-loading`: the
  page shows the skeleton while it is true), and a failed load with nothing cached as
  `<ErrorState>` (`@stash/web-ui/error-state`) with a Retry that refreshes the atom.
- **Nothing moves when data arrives.** A skeleton is the real layout with placeholder blocks:
  `<MediaRowSkeleton>`, `<CompactRowSkeleton>` and `<ListRowSkeleton>` for rows, `<GroupHeader placeholder>`, and
  `<Skeleton>` shapes for the rest, in the same containers and gaps as the loaded page. The frame
  of a page (header, filters) is the same while loading, loaded, empty and failed: `<PageHeader>`
  gets `subtitle=""` until the counts are there, and a section whose place depends on a list of
  unknown length appears with the data instead of moving. `pnpm --filter @stash/web
  check:loading` measures it (see "Loading states" in [docs/design.md](../../docs/design.md)).
- **Links update live, in place.** `@stash/web-api-client/live-links` holds one WebSocket to the
  api's `/events` while the tab is visible (the app mounts `LiveLinks.connection` for a signed-in
  user) and records each event in `@stash/web-api-client/link-patches`. `ApiAtoms.query` and
  `ApiAtoms.pages` lay those patches over their answers when read: any link-shaped object in an
  answer is replaced by a later copy (`updatedAt` decides), and a deleted link leaves its lists. A
  patch is not a request and does not refresh anything, so a row keeps its place and its height.
  A newest-first list of links that passes `accepts` to `ApiAtoms.pages` (its filters, as
  `LinksAtoms.lists`) also gets the links it does not hold yet, such as one saved on another
  device, at their place by `createdAt`; the Inbox then slides the rows under a new one down
  from where they were (`list/keep-place.ts`), which the browser counts as no layout shift.
  Features need no code for this; keep api answers plain data with whole `Link`s in them. On
  reconnect and on window focus it catches up with `GET /links?updatedSince=`; without a stream it
  asks only for the pending links on screen (`?ids=`, 3 s backing off to 30 s, nothing when none
  is pending). Open tabs come the same way: a `tabs.updated` event (a device's whole new tab set)
  is kept in `@stash/web-api-client/tab-patches` (with `device.updated`, a device's new mode) and laid over the cached `GET /tabs` by
  `OpenTabsAtoms.live` (a device the answer does not list shows only if its event came after the
  answer's `at`, so a deleted device stays away); after a gap of the stream Open now asks for the tabs again in the
  background. `pnpm --filter @stash/web check:live-updates` checks both in a browser.
- Any 401 from the api sends the user to the login page, which returns to the page they wanted
  (`@stash/web-auth/auth-guard`). Pages don't handle `Unauthorized` themselves.
- Links are `<MediaRow>`s (preview, title, one meta line, one summary line, one
  `<TagLine>`) under `<GroupHeader>`s; open tabs are `<CompactRow>`s (48px: site icon, title, one
  meta line, actions at the end; see "Open now" in [docs/design.md](../../docs/design.md)); other lists are `<ListRow>`s. Every media row of a list is
  one height: a row never wraps or grows, and a list with tags passes the `tags` slot on every row. See "Media rows" in
  [docs/design.md](../../docs/design.md). A post on X is a `<MediaRow meta-first>`: the author's
  line (`<PostByline size="row">`) first, then its words on two lines.
- A post's own page shows it with the kit's `<PostCard>`, `<PostByline>`, `<PostText>` and
  `<PostMedia>` (photo grid, lightbox, video); see "Post page" in
  [docs/design.md](../../docs/design.md). Remote pictures always load lazily with
  `referrerpolicy="no-referrer"`, and a video only inside `<PostMedia>`'s frame.
- Media keep their shape (#176). Every preview, poster and photo is drawn by the kit's
  `<MediaFit>` (inside `<MediaThumb>`, `<MediaHero>`, `<PostMedia>`): it fills a box of a close
  shape from the picture's upper third, and shows any other shape whole over a blurred copy. Pass
  `aspect` when the data has the size (`LinkDisplay.imageAspect`, a post's media, a YouTube
  Short); otherwise it is measured on load, inside a box that never changes. Big media are at
  most `min(70vh, 640px)` tall (`@stash/web-ui/media-shape`).
- A page starts with `<PageHeader>` (title, one muted line, its primary action on the right) and
  uses the spacing scale and control hierarchy from [docs/design.md](../../docs/design.md) ("Layout
  rules"). At most one `primary` key per screen.
- Shared visual components go in `@stash/web-ui`. Feature-specific components stay in the feature.
- **Feature code doesn't style controls or rows.** In `links`, `search`, `open-tabs`, `settings`,
  `auth`, `connect` and `shell` (and the kit's `/_ui` gallery), templates use layout utilities only: `flex`, `grid`, `gap-*` on the
  spacing scale, `w-*` / `min-w-*` / `max-w-*`, `overflow-*`, `truncate`, `hidden` / `sm:` visibility,
  plus the kit's text roles and colors (`text-meta`, `text-body`, `text-label`,
  `text-muted-foreground`, `text-signal`, …) and SVG `fill-*` / `stroke-*` in charts. No `h-*`,
  padding, margins (except `*-auto`), `rounded-*`, `border-*`, `bg-*`, `font-*`, `text-xs|sm|[..]`
  or `tactile-*`. Every control and row comes from `@stash/web-ui` at a kit size (`sm` 32, `md` 36,
  `lg` 44); row actions are `ghost` `sm`, lists are `MediaRow`, `CompactRow` or `ListRow` with their slots. Need a look the kit
  lacks? Add it to the kit. `apps/web/smoke/feature-classes.test.ts` enforces this, and the layout
  audit (`pnpm --filter @stash/web audit:layout`, see [docs/design.md](../../docs/design.md#layout-audit))
  checks the rendered pages.
- Component files are kebab-case too: `link-card.vue`, used as `<LinkCard />`.

## Shell

`@stash/web-shell` (`shell/`) is the app around the pages: router, layout, header and the atom
registry with the live layers. `apps/web` mounts it and holds no shell code. `src/app-router.ts`
installs the auth guard from `@stash/web-auth`. `test/app-shell.test.ts` tests it as a whole:
routes, the auth guard and login gate, cached pages, header tabs, search, shortcuts, theme and
the `/_ui` gallery.

- Adding a page means adding a route export in a feature package and mounting it in
  `featureRoutes` of `src/app-router.ts`. Keep the route names (`links`, `open-tabs`, because
  the header nav links to them; `settings`, which the account menu opens, and its sections'
  `settings-<section>`); `search` and `connect` are the redirects below.
- Shortcuts: ⌘K / Ctrl+K and `/` focus the search field in the header
  (`AppShortcuts.searchField`, `header input[type=search]`), on any page, without navigating.
  The Inbox keys (↑/↓, ↵, S, D, E) live in `@stash/web-links/inbox-shortcuts`; `src/app-registry.ts`
  gives its `keyboard` atom the same live layer.
- `/search?q=…` and `/connect[?guide=…]` are redirects (to `/links?q=…` and
  `/settings/devices[?guide=…]`), kept for the extension, the docs and old links; so are the
  addresses of the one-page Settings (`/settings?guide=…`, `#connections`, `#security`,
  `?signin=`), which `@stash/web-settings/routes` leads to their section. The router's
  `scrollBehavior` scrolls to an anchor, clear of the sticky header.
- `src/app-router.ts`, `src/app-layout.vue` (the kit's `AppFrame` and `AppMain`),
  `src/app-header.vue` (the kit's `AppBar`: the logo,
  nav as text tabs (Inbox, Open now), the compact search field (`@stash/web-search/search-box`
  in `AppBarSearch`, the only search entry point and the only place to type a link to save, with
  `save` from `@stash/web-links/save-typed-link`; 300px, 480px while focused) and the account menu from
  `@stash/web-auth/account-menu`, which holds the name of who is signed in
  (`@stash/web-settings/members-atoms`), Settings, the theme switch and the sync status). On phones the
  nav is a bottom bar and the search field a full-width line under the header row. See "Layout rules" in
  [docs/design.md](../../docs/design.md).
- The theme atoms live in `@stash/web-settings/theme-atoms`, which the account menu's theme
  switch drives (the one place to pick the theme): one `Theme` service. `app-registry.ts` provides its
  layer, and `apps/web`'s `main.ts` mounts its state, which applies the stored theme as the app starts.
- `src/ui-gallery-route.vue`: the dev-only `/_ui` page (`devRoutes` in `app-router.ts`, public,
  dropped from the production build): the kit's gallery (`@stash/web-ui/ui-gallery-page`, every
  primitive in every size, side by side in a grid) with its theme switch on `ThemeAtoms`. The
  gallery takes the theme as props, so the kit doesn't depend on `@stash/web-settings`.
- `src/app-network.ts` (the sync status over `@stash/web-platform/network`) and
  `src/app-shortcuts.ts` (⌘K and `/` over `@stash/web-platform/keyboard`)
- `src/app-prefetch.ts`: the header tabs' and Settings' `preload` and `prefetch` (from each
  feature's `./routes`) by route name; Settings' runs when the account menu's item has the
  pointer or the focus. `apps/web`'s `main.ts` loads the tabs' code and, for a signed-in user, their first data once
  the app is idle (`@stash/web-platform/idle`), and the header loads a tab's first data when the pointer, a finger
  or the focus is on it. `app-router.ts` keeps each tab's scroll position
  (`@stash/web-platform/page-scroll`).
- `src/app-registry.ts` (the atom registry with the live layers, among them the recent searches
  of `@stash/web-search/search-atoms`)

## Checks

`@stash/web-checks` (`checks/`) holds the browser checks of the built app and their fixtures, in
Node with Playwright. Each runner exports `run(appDir)` (`apps/web`'s folder: it serves the build
or the dev server from there and writes PNGs to the repo's `docs/screenshots/`); `apps/web/scripts`
holds one thin entry per runner, under the `pnpm --filter @stash/web` names below. Paths are under
`checks/src/`.

- `live-session/live-session-check.ts` (`pnpm --filter @stash/web check:live`): the scripted check of a
  deployed web origin (same-origin api, no `stash-api.` in the bundle, session cookie round-trip,
  the live stream with the site's own `Origin`; with `STASH_MCP_URL` the OAuth discovery on the
  site's host, with `STASH_OLD_WEB_URL` the redirect of the old `workers.dev` pages),
  see [docs/deploy.md](../../docs/deploy.md#check-a-deploy).
- `screenshots/screenshots.ts` (`pnpm --filter @stash/web screenshots`): boots `alchemy dev` and Vite,
  seeds synthetic data and a session, and writes every page in both themes at 1440 and 390 wide to
  `docs/screenshots/`, seeded and with no data (`*-empty-*.png`). It fails on horizontal scroll or a button without an accessible name.
  Commit the PNGs with any visual change.
- `layout-audit/layout-audit.ts` (`pnpm --filter @stash/web audit:layout`, CI job `layout-audit`):
  builds the app (the script runs `vite build` first), serves it with `vite preview` and checks every page (seeded and empty, desktop
  and phone) against the control tokens, content edges and spacing scale; see "Layout audit" in
  [docs/design.md](../../docs/design.md#layout-audit). Its rules are `layout-audit/layout-audit-rules.ts`
  (unit tested), its in-page measuring `layout-audit/layout-audit-probe.ts`, and its synthetic api
  `fixtures/layout-fixtures.ts` (links, tabs, devices; `seeded(now, { tabs })` picks what Open now
  shows: the seeded account with stale and saved tabs, `many` or `two`; one post on X of each kind:
  `postLinkIds`, and media that are not 16:9: a portrait video and photo, a square and a panorama
  among the posts, a YouTube Short and a portrait og:image in `shapeLinkIds`; their pictures are
  `…/previews/shapes/<name>.svg`). `fixtures/preview-images.ts` draws the fixtures' preview images and people's
  pictures (SVG); the audit and the screenshots answer `https://example.com/previews/*` with them in the
  browser, so no real thumbnail is in the repo and nothing is fetched. It also draws the favicons of the fixtures' tab sites
  (`faviconShim` explains why they are asked for as `/favicon.ico?drawn`). Both it and the Connect walk serve the build with
  `fixtures/preview-server.ts`.
- `tab-switch/tab-switch.ts` (`pnpm --filter @stash/web check:tab-switch`, after a build; the same
  CI job): clicks through the header tabs (Inbox, Open now) on the built app with an api that answers after 300 ms,
  and fails when a switch to a visited tab takes over 100 ms from the click to the painted rows,
  shows a skeleton, doesn't ask for the tab's own data again (`/auth/me` doesn't count), or loses
  the tab's scroll position; when a link saved "on another device" between two visits of the Inbox
  doesn't show; also when a first
  visit or a hovered tab doesn't open with its layout and rows at once. A walk with a
  problem is repeated twice (a busy machine makes single frames late). `STASH_SWITCH_CPU`,
  `STASH_SWITCH_NETWORK=slow`, `STASH_SWITCH_API_DELAY` and `STASH_SWITCH_PROFILE=<dir>` turn it
  into a measurement. Its in-page timing is `tab-switch/tab-switch-probe.ts`.
- `loading-states/loading-states.ts` (`pnpm --filter @stash/web check:loading`, after a build; the same
  CI job): the skeletons' boxes against the loaded content and the Cumulative Layout Shift of
  each page with a slow api, see "Loading states" in [docs/design.md](../../docs/design.md).
  `--screenshots` writes `docs/screenshots/loading-*.png`. Its in-page measuring is
  `loading-states/loading-states-probe.ts`.
- `live-updates/live-updates.ts` (`pnpm --filter @stash/web check:live-updates`, after a build; the
  same CI job): plays the api's event stream to the built app and fails unless a pending Inbox
  row turns from `summarizing…` into its summary with no reload, no request, the same row height
  and a Cumulative Layout Shift of at most 0.01, and unless a link saved on another device then
  appears on top of the Inbox under the same limits, at desktop and phone width; then, on Open
  now, that a tab opened in a fake extension client (the fake api sends the `tabs.updated` the
  real one would) shows within 3 s and a closed one fades out and leaves, with no reload, no new
  `GET /tabs` and CLS ≤ 0.01. The browser
  checks share `STASH_AUDIT_PORT` (default 4179) and reuse whatever answers there: set another
  port when a second worktree may be serving its own build.
- `fixtures/check-clock.ts`: the clock of the browser checks on synthetic data (layout audit,
  Connect walk, tab switch, loading states, live updates, and the screenshots' pages on the
  fixtures or on no data, among them every Inbox view), so they and the PNGs are the same at any
  hour (#188). Each opens its browser contexts with `CheckClock.newContext` (Wednesday 17 June
  2026, 12:00 UTC, time flowing from there, real timers) and dates its fixtures with
  `CheckClock.now()`; never `Date.now()` for data or `browser.newContext` in a check.
  `test/check-clock.test.ts` enforces it; `check:loading` fails unless the Inbox opens on Today
  with two rows or more. Only views without day groups stay on the wall clock and the real api
  (the screenshots of the search results, the header, the invite and the login, and Settings'
  sign-in methods;
  `sign-in-walk.ts`, `live-session-check.ts`).
- `walks/sign-in-walk.ts` (`pnpm --filter @stash/web walk:sign-in`): boots `alchemy dev`
  (stage `sign-in-walk`), Vite and a fake OpenID provider of its own (`GOOGLE_FAKE_IDP`, RS256
  ID tokens from a key made per run), and walks #178 in headless Chromium against the real api:
  passkey sign-up from an invite and sign-in with a CDP virtual authenticator, Settings →
  Account (sign-in methods), Google sign-up from an invite, sign-in by `sub`, and a refused account. Every server
  stops at the end.
- `walks/connect-walk.ts` (`pnpm --filter @stash/web walk:connect`, after a build; the same CI
  job runs it after the audit): walks each Connect guide (in Settings → Devices & connections; the iPhone one through the old `/connect?guide=` address),
  the extension approve page, `/search?q=` and `/save`
  in headless Chromium, one page at a time, against `Fixtures.connectable` (the seeded api plus
  the writes the guides make). Each guide creates its device or token, shows the prefilled values
  and turns to "Connected ✓" once the fixture reports the first save, check-in or use.

## Testing

Vitest. Test logic (atoms, actions, data shaping) through Layers, using
`@stash/web-platform/testing` and a fake api client. Write component tests only for real UI
behavior (interaction, conditional rendering), not for markup snapshots.

## File naming

- `links/src/links-list-page.vue`, `links/src/link-card.vue`, `links/src/links-atoms.ts`,
  `links/src/routes.ts`
- `links/src/details/link-details-page.vue`, `links/src/details/link-details-atoms.ts` (after a
  feature grows past about 5–7 files)
- `platform/src/share.ts`, `platform/src/testing.ts`
- `links/test/links-atoms.test.ts`
