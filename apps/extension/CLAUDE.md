# CLAUDE.md — apps/extension

Read the root [CLAUDE.md](../../CLAUDE.md) and [packages/extension/CLAUDE.md](../../packages/extension/CLAUDE.md) first.

## Purpose

The WXT shell of the Zen / Firefox extension, and of its Safari build for the iPhone app: the manifest, the background entrypoint, the
entrypoints that mount the toolbar popup, the options page and the "Save all & close" page, and
command bindings. It wires the features and pages from `packages/extension/*` to the live
`@stash/ext-platform` layers. It holds no feature logic and no pages: an entrypoint only builds
its runtime and mounts a page from a package.

## May depend on

- `@stash/contracts-*`.
- `@stash/ext-*`.
- `@stash/config-*` (dev tooling).
- Third-party packages from the catalog (`wxt` and so on).

Never import `@stash/backend-*`, `@stash/mcp-*` or `@stash/web-*`. oxlint enforces this.

## tsconfig base

`@stash/config-tsconfig/extension.json`. If the options page uses `.vue` files, typecheck with
`vue-tsc` and `"typescript": "catalog:vue"`.

## Platform

`@stash/ext-platform`. Entrypoints provide its live layers. Even here, `browser.*` calls go through
platform services. WXT-generated code is the only exception.

## Rules

- Target Firefox/Zen first. Keep the manifest free of Chrome-only features.
- The Safari build (`build:safari`, `.output/safari-mv2/`) is the web part of the iPhone app's
  Safari Web Extension (`apps/ios`, whose `StashSafari` target runs this build). `wxt.config.ts`
  gives Safari its own manifest (no pages, hotkeys or toolbar button; `nativeMessaging`), each page's
  `index.html` excludes Safari (`<meta name="manifest.exclude" content="['safari']" />`), and
  `entrypoints/background.ts` runs only `safariLayer` (tab sync) on `Live.layerSafari`, with a
  non-persistent page (`persistent: { safari: false }`).
- The build knows its Stash. The web app's deploy sets `STASH_WEB_ORIGIN` for the build, and
  `wxt.config.ts` bakes it in (`@stash/ext-build/build-origin`). Never commit an address: a build without the
  variable has no built-in origin, and the options page asks for one. `entrypoints/options/main.ts`
  hands the built-in origin to `@stash/ext-options`.
- A fresh install opens the options page (`firstRun` in `entrypoints/background.ts`).
- The pages and their rules live in `packages/extension/*` (see
  [packages/extension/CLAUDE.md](../../packages/extension/CLAUDE.md#pages)): the popup in
  `@stash/ext-popup`, the options page in `@stash/ext-options`, the "Save all & close" page in
  `@stash/ext-capture`.
- The logo is the Well mark ("Logo" in [docs/design.md](../../docs/design.md#logo)).
  `scripts/icons.ts` draws `public/icon/<size>.png` from `@stash/ext-popup`'s `stash-mark.svg`
  and `stash-mark-sm.svg` (16 and 32 from the small mark), and `wxt.config.ts` lists those as
  `icons` and the toolbar's `default_icon`. Never export an icon by hand.

## Testing

Smoke tests only ([docs/architecture.md](../../docs/architecture.md#tests-in-apps)): the background entrypoint builds its layers
with `@stash/ext-platform/testing` (`smoke/background.test.ts`), and `wxt.config.ts` takes the
build-time origin from env (`smoke/wxt-config.test.ts`). Feature and page behavior is tested in
`packages/extension/*`, the build-time helpers in `@stash/ext-build`.

## File naming

- `wxt.config.ts`, `entrypoints/background.ts` (WXT dictates the `entrypoints/` layout). Each page
  is a directory entrypoint with only `index.html` and `main.ts`: `entrypoints/popup/`,
  `entrypoints/options/`, `entrypoints/save-all-and-close/`. `assets/svg-module.d.ts`
  types the SVG imports of the mounted pages and `import.meta.env`.
- `preview/popup/` mounts the popup page over made-up states for the screenshots; it is not an
  entrypoint and is not in the build. `preview/options/` does the same for the options page.
- `smoke/background.test.ts`, `smoke/wxt-config.test.ts`

## Commands

`build` (Firefox zip in `.output/`), `build:safari` (the unpacked Safari build in `.output/safari-mv2/`, for `apps/ios`), `package:xpi <out.xpi>` (the `.xpi` the web app serves,
signed when the AMO key is in env, `scripts/package-xpi.ts`), `icons` (the toolbar and add-on icons into `public/icon/`, `scripts/icons.ts`), `screenshots` (the popup in both
themes into `docs/screenshots/extension-popup-*.png`, `scripts/popup-screenshots.ts`),
`screenshots:options` (the options page, `docs/screenshots/extension-options-*.png`, the connected one also narrow,
`scripts/options-screenshots.ts`) and `dev`
(WXT dev server on `0.0.0.0`). See [README.md](README.md).

## WXT notes

- Auto-imports are off (`imports: false`), and a `config:resolved` hook also turns off unimport's
  rewriting, which otherwise turns `browser.*` in `@stash/ext-platform` into an unresolvable
  `wxt/browser` import. Import `defineBackground` and friends from `wxt/utils/*`.
- `.output/` and `.wxt/` are generated and gitignored.
