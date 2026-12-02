# Native apps (plan)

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
  e2e/                    UI tests (XCUITest) that launch the built app, and no other tests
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
other, features never know `apps/ios`, and only `platform` touches runtime services. Unit tests
live in each package's `Tests/`; `apps/ios` keeps only UI tests in `e2e/`, as
[architecture.md](architecture.md#tests-in-apps) requires. pnpm and turbo
skip these folders (no `package.json`). They are checked with `swift test` and `xcodebuild` on a
Mac (no macOS CI job for now). Both run `pnpm codegen` first: a pre-build script in `project.yml`
for Xcode, a command before `swift test`. So a Swift build needs Node and `pnpm install`.

- **Sign-in.** Native passkeys (`ASAuthorization`) with the web app's RP id, which needs an
  `apple-app-site-association` file on the web origin. The Team ID in it comes from env (public
  repo hygiene). After sign-in the app registers an `ios` device and keeps its token in the
  shared Keychain, where the extensions read it. A user who signs in only with Google first adds
  a passkey on the web (Settings → Account); signing the app in through the web, like the
  extension's pairing, is a possible later addition.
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
2. Done (#207–#213): library code moved out of `apps/`, and `pnpm check:app-tests` keeps unit
   tests out of it ([architecture.md](architecture.md#tests-in-apps)).
3. Done (#214): `packages/contracts/swift-gen`, `apps/codegen`, `packages/ios/api` (generated
   sources gitignored) and the conformance fixtures.
4. Written, not compiled yet (#215): `apps/ios` (XcodeGen) and `packages/ios/{platform,auth,capture,ui}`
   with passkey sign-in, the `ios` device token (the existing `POST /devices` and `POST /tokens`
   under the passkey's session, no api change), the share extension and the App Intent; the web
   Worker serves apple-app-site-association from `APPLE_TEAM_ID`. Next: a Mac builds, tests, signs
   and uploads it to TestFlight ([apps/ios/README.md](../apps/ios/README.md)).
5. Written, not compiled yet (#216): the Safari build of `apps/extension` (`build:safari`, tab
   sync only) embedded in `apps/ios` as the `StashSafari` Safari Web Extension. It reports the
   phone's tabs as its `ios` device with the app's token, asked of the app over native messaging,
   so no api change. Next: a Mac builds it, and a device shows how often iOS runs it
   ([apps/ios/README.md](../apps/ios/README.md#on-a-device-how-often-ios-runs-the-extension)).
6. Written, not compiled yet (#217): `packages/ios/links` (Inbox with New and Done, search, the
   live stream with the web's catch-up rule) and `packages/ios/open-tabs` (Open now with Done and
   Save), tabs in the app, and a `-demo` launch on invented data whose UI tests keep light and
   dark screenshots. Next: a Mac builds and tests it ([apps/ios/README.md](../apps/ios/README.md)).

Steps 1–3 run on any machine. Steps 4–6 need Xcode, an Apple Developer account and TestFlight.
