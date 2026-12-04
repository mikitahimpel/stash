# CLAUDE.md — apps/landing

Read the root [CLAUDE.md](../../CLAUDE.md) first.

## Purpose

The public landing page of SeeLater at the apex `seelater.link`: one static `index.html`, its
stylesheet `src/landing.css`, the favicon and the product screenshots in `public/`. The build
(`vite build`) ships no JavaScript, no cookies and no analytics, and loads nothing from another
origin: the Geist fonts are bundled from `@fontsource-variable/*`. It is deployed as an
assets-only Worker (`Landing` in the root `alchemy.run.ts`, see
[docs/deploy.md](../../docs/deploy.md#the-landing-page)). The web app it links to is
`https://app.seelater.link`.

## May depend on

- `@stash/config-*` (dev tooling) and third-party packages from the catalog.

It shares no code with any context: copy (a colour token, an icon) instead of importing.
oxlint enforces this.

## Design

The page follows the product's tokens (docs/design.md, "Tokens": the light and dark colours, Geist
and Geist Mono), with the dark theme under `prefers-color-scheme`. No gradients, glows or drawn
device hardware: screenshots sit in a plain rounded frame.

- **Screenshots.** `public/screens/*.webp` are the iPhone app's Inbox, Open now and Search, light
  and dark, from #217, scaled to 640 px wide. Each `<picture>` picks the dark one under
  `prefers-color-scheme: dark`.
- **App Store.** Until the app is in the store, the "Coming to the App Store" control is an inert,
  dashed `<span>`, never a link or a badge (`smoke/landing-page.test.ts` checks it).

## Tests and checks

- `smoke/landing-page.test.ts` reads the app's own files: sign-in links, the App Store placeholder,
  images and alt text, no script and no other origin.
- `pnpm --filter @stash/landing build && pnpm --filter @stash/landing screenshots <dir>` captures
  the built page at 1440 and 402 px wide, light and dark, as `landing-<scheme>-<desktop|phone>.png`.
  The current ones are in `docs/screenshots/`.
