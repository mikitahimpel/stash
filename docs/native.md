# Native apps and the bin/lib layout (plan)

This is a plan, not a description of what exists. [architecture.md](architecture.md) describes the
system as it is. When a step below lands, its part moves into architecture.md and leaves this file.

## Why

On iPhone, Stash has no client of its own today:

- Saving needs an Apple Shortcut that the user builds by hand ([ios-shortcut.md](ios-shortcut.md)).
- The home-screen web app and Safari keep separate cookies, so the user signs in twice.
- iPhone tabs reach Open now only through `mac-agent`, so only while a Mac is on.

The goal is a native iPhone app that feels like a system app: one sign-in, Stash in the share
sheet of every app, and iPhone tabs reported by the phone itself.

## Decision: SwiftUI, not Effect UI

Decided 2026-11-29. The iOS app is written in Swift with SwiftUI.

[Effect UI](https://ui.effect.website/) (`@effect/ui-native`) was considered and rejected for now:

- It is a public preview, described by its authors as experimental, and not published to npm.
- It renders React Native views through Fabric. The result is React Native components, not
  system controls, and its docs say nothing about Liquid Glass or iOS 26 controls.
- Its iOS swipe-back runs on the JS thread, and its docs warn that a busy thread makes the screen
  lag the finger. A native feel is the point of the app.
- Its docs exercise Android most. They don't say how complete iOS support is.
- The share extension, the Safari Web Extension, App Intents and widgets are native targets in
  any case, and an extension has little memory for a React Native runtime.

The cost is Swift code beside the TypeScript. It stays small: the server keeps all the logic, and
the Swift API client is generated from the contracts (see below). Effect UI is worth another look
once it is stable, more likely for the web app than for iOS.

## `apps` are bin, `packages` are lib

The repository already follows this split, and the plan makes it a rule:

- `packages/` holds the code: features, platform services, UI kits.
- `apps/` holds entry points only: composition roots that wire layers, build configs, manifests,
  launchd plists, migrations and install scripts.
- **No unit tests in `apps/`.** If a file needs a unit test, it is library code and belongs in a
  package. Smoke and end-to-end checks of the whole app stay in the app.

Code that lives in `apps/` today and moves to `packages/`:

| App | Library code in it | Moves to |
|---|---|---|
| `apps/mcp` | `oauth-handler`, `oauth-provider`, `authorize-pages` (#199 deletes `device-flow-store` and `github-identity`) | new `packages/mcp/auth` |
| `apps/mac-agent` | `cloud-tabs-reader`, `cloud-tabs-watcher`, `device-map`, `post-snapshots` | new context `packages/mac-agent/*` (`cloud-tabs`, `tab-sync`) |
| `apps/migrate` | the Zen and Craft parsers, `mozlz4`, `batch-importer`, `stash-api-client` | new context `packages/migrate/*` |
| `apps/extension` | the popup, options and save-all-and-close pages and their actions | `packages/extension/popup`, new `options`, `capture` |
| `apps/web` | `app-header`, `ui-gallery-page`, the logic of `scripts/` | a new shell package, `packages/web/ui`, a new checks package with thin scripts left in `apps/web/scripts` |
| `apps/api` | `smoke-seed` | `packages/backend/testing` |

`mac-agent` and `migrate` become contexts with their own row in the isolation table: each depends
on `contracts/*` and its own packages. The `apps/web` and `apps/mcp` moves wait for #200 and #199,
which change the same files.

## Contracts for clients that are not TypeScript

Done (#206, #214): `packages/contracts/api/openapi.json` is the language-neutral description of
the API, and `packages/contracts/swift-gen` (run by `apps/codegen`) generates the Swift client in
`packages/ios/api` from it. [architecture.md](architecture.md#swift-client) describes both.
Apple's `swift-openapi-generator` was considered. Its call sites are verbose
(`Operations.listLinks.Output.ok(.init(body: .json(…)))`) and it does not know the event stream.

## The iOS app

```
apps/ios/                 bin: Xcode project generated from project.yml (XcodeGen)
  App/                    @main and wiring
  ShareExtension/         entry point; hands the link to packages/ios/capture
  SafariExtension/        embeds the Safari build of apps/extension
  Intents/                the "Save to Stash" App Intent
packages/ios/             lib: Swift packages, one job each
  api/                    generated from openapi.json
  auth/                   passkeys, device token in the shared Keychain
  capture/                save queue in the App Group, background upload
  links/                  Inbox and search (SwiftUI)
  open-tabs/
  ui/                     shared views on system controls and Liquid Glass
  platform/               the only package that touches UIKit and runtime services
```

The rules are those of every context: `packages/ios/*` depend on `packages/ios/api` and on each
other, features never know `apps/ios`, and only `platform` touches runtime services. pnpm and turbo
skip these folders (no `package.json`). They are checked with `swift test` and `xcodebuild` on a
Mac (no macOS CI job for now). Both run `pnpm codegen` first: a pre-build script in `project.yml`
for Xcode, a command before `swift test`. So a Swift build needs Node and `pnpm install`.

- **Sign-in.** Native passkeys (`ASAuthorization`) with the web app's RP id, which needs an
  `apple-app-site-association` file on the web origin. The Team ID in it comes from env (public
  repo hygiene). After sign-in the app registers an `ios` device and keeps its token in the
  shared Keychain, where the extensions read it.
- **Saving.** The share extension puts the link into a queue in the App Group and uploads it with
  a background `URLSession`, so nothing is lost offline. The App Intent reuses `capture` and shows
  up in Shortcuts, Spotlight and on the Action button. It replaces the hand-built Shortcut.
- **iPhone tabs.** The Safari Web Extension reports the phone's tabs itself, so `mac-agent` is
  needed only for Safari on the Mac. iOS runs the extension only while Safari runs, so the phone's
  tabs update while it is in use. This is to be confirmed by the prototype.
- **Live updates.** The same WebSocket `GET /events` while the app is in the foreground.
- **UI.** System font, controls and Liquid Glass. Inbox, search, Open now and settings.

## Steps

1. Done (#206): contracts publish `openapi.json` ([architecture.md](architecture.md#openapi-spec)).
2. Move library code out of `apps/` (one PR per app; `apps/web` and `apps/mcp` after #200 and #199), then the
   "no unit tests in `apps/`" check.
3. Done (#214): `packages/contracts/swift-gen`, `apps/codegen`, `packages/ios/api` (generated
   sources gitignored) and the conformance fixtures.
4. `apps/ios` skeleton: sign-in, device token, share extension, App Intent. Needs a Mac.
5. Safari Web Extension build of `apps/extension` and iPhone tabs. Needs a Mac.
6. Native Inbox, search and Open now. Needs a Mac.

Steps 1–3 run on any machine. Steps 4–6 need Xcode, an Apple Developer account and TestFlight.
