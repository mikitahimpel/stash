# Stash for iPhone (apps/ios)

The iPhone app: sign-in with the web app's passkey, the Inbox, search and Open now (kept current
by the live stream while the app is in the foreground), the **Stash** share extension, the
**Save to Stash** App Intent and the **Stash** Safari Web Extension, which reports the phone's open
Safari tabs. This folder is the composition root only. The code lives in Swift
packages under `packages/ios/` (see [packages/ios/CLAUDE.md](../../packages/ios/CLAUDE.md)):

| Package | Job |
|---|---|
| `packages/ios/api` | the generated API client (`pnpm codegen`, see its README) |
| `packages/ios/platform` | Keychain, App Group folder, background `URLSession`, passkeys, shared items, the Safari extension's native messages |
| `packages/ios/auth` | passkey sign-in, the `ios` device and its token, the sign-in and account screens, the token's answer to the Safari extension (`WebExtensionConfig`) |
| `packages/ios/capture` | the save queue in the App Group, its background upload, the share sheet's view |
| `packages/ios/links` | the Inbox (New, Done), search, Done and Delete, the live stream and its catch-up |
| `packages/ios/open-tabs` | Open now: every device's tabs, Done and Save |
| `packages/ios/ui` | shared SwiftUI views: system controls, Liquid Glass for floating ones |

```
apps/ios/
  project.yml                 XcodeGen spec (the .xcodeproj, Info.plists and entitlements are generated)
  App/                        @main, the app delegate (background upload wake-ups), AppModel,
                              SignedInSession (the screens' models), SignedInView (the tabs)
  ShareExtension/             ShareViewController: reads the shared link, hands it to capture
  SafariExtension/            SafariWebExtensionHandler (the token for the extension) and
                              build-web-extension.sh (the Safari build of apps/extension into the bundle)
  Intents/                    SaveToStashIntent and the App Shortcut
  Shared/                     CaptureWiring, compiled into the app and the extension
  e2e/                        UI tests that launch the built app (XCUIApplication), the app's only tests:
                              StashUITests (sign-in), StashDemoUITests (the screens, with screenshots)
```

This code was written on a Linux host without a Swift toolchain and has **not been compiled
yet**: the skeleton (#215), the Safari extension (#216) and the Inbox, search and Open now (#217)
alike. The first Mac build is expected to need fixes; the checklist at the end lists the spots
most likely to.

## How it works

- **Sign-in.** `POST /api/auth/passkey/options` → the system passkey sheet
  (`ASAuthorizationPlatformPublicKeyCredentialProvider`, relying party = the web host) →
  `POST /api/auth/passkey/sign-in`, which opens a web session. With that session the app calls
  `POST /api/devices` (`kind: "ios"`) and `POST /api/tokens`, then `POST /api/auth/logout`. The
  session cookie only ever lives in an ephemeral `URLSession`. The device token goes to the shared
  Keychain group `<Team ID>.link.seelater.ios.shared`, where the extension reads it. No api change was
  needed for this.
- **Saving.** The share extension and the App Intent write the body of `POST /api/links` as one
  JSON file per link into `capture-queue/` in the App Group `group.link.seelater.ios`, then upload the
  files with a background `URLSession` (`<bundle id>.capture`). A file is deleted on 2xx or 400 and
  kept otherwise; the app uploads what is left each time it becomes active. A link uploaded twice
  is harmless: saving is idempotent per canonical URL.
- **iPhone tabs.** The `StashSafari` target is a Safari Web Extension whose web part is the
  Safari build of `apps/extension` (`pnpm --filter @stash/extension build:safari`, WXT, Manifest V2,
  a non-persistent background page and no pages). The target's pre-build script
  (`SafariExtension/build-web-extension.sh`) runs that build and copies `.output/safari-mv2/` into
  the extension's bundle. The background page runs only tab sync from `@stash/ext-tab-sync`: on
  start, on tab changes (debounced) and on a 5-minute alarm it sends
  `PUT /api/devices/<id>/tabs` when the tabs changed. It has no token of its own: before each api
  call it asks the app with `browser.runtime.sendNativeMessage` (`{"type":"stash/config"}`), and
  `SafariWebExtensionHandler` answers with `https://<host>/api` and the device token from the
  shared Keychain, or `signed-out`. So the tabs are reported as this iPhone's `ios` device, and
  signing out in the app stops them at the next call. Open now groups them under the iPhone like
  any device. An iPhone device is never marked silent, so when Safari is not running Open now keeps
  showing the last tabs it reported (to be confirmed on a device, see below).
- **Screens.** Signed in, the app is a tab view: **Inbox** (the links that are not done, with
  New and Done in its menu), **Open now** (the tabs of every device that reports, one section per
  device), **Account**, and **search** as the tab bar's own search button. Tapping a link opens it
  in the browser and makes a new link seen; swipe right for Done (Not done on a done link), left
  for Delete; on a tab, right for Done (saved as done; on a Zen in control mode it also closes
  there and the row leaves, elsewhere the tab stays open and its row says Saved) and left for
  Save. Touch and hold gives the same and Share. A failed next page shows **Try again** at the
  end of the list; a failed search says so only in search.
- **Live updates.** While the app is in the foreground it holds `GET /events` (`LiveUpdates` in
  `packages/ios/links`), the web app's rules: each event is laid over the rows in place (a new link
  comes in at its place by the time it was saved); the stream replays nothing, so each time it
  opens again (after a drop, or when the app comes back to the front) the app asks
  `GET /links?updatedSince=<last event's time − 5 s>`, at most 5 pages of 100, and Open now asks
  `GET /tabs` again (a device's `tabs.updated` taken before the set already held is dropped). A
  dropped stream reconnects after 1 s, 2 s … up to 30 s. In the background
  the socket is closed.
- **Demo launch.** `-demo` starts the app signed in on invented links and tabs, with no server
  and no Keychain (`SampleLinksService`, `SampleOpenTabsService`): for simulator screenshots and
  `StashDemoUITests`. The same samples feed the SwiftUI previews.
- **Signed out.** The app checks the token with `GET /api/auth/me` when it becomes active, and
  again when a screen gets a 401. A 401 there (token revoked, device removed in Settings →
  Devices) signs it out, and the screens' session is dropped with it. Sign out revokes the token.
- **Passkeys need the site's association file.** The web Worker serves
  `https://<host>/.well-known/apple-app-site-association` with
  `{"webcredentials":{"apps":["<APPLE_TEAM_ID>.link.seelater.ios"]}}`, from the deploy's
  `APPLE_TEAM_ID` (404 without it). See [docs/deploy.md](../../docs/deploy.md).

## What a build needs

- A Mac with Xcode 26 (iOS 26 SDK, Swift 6.2) and the iPhone 17 simulator.
- Node 24 and pnpm (the version in the root `package.json`): the Swift client is generated.
- `xcodegen`. Install it the way the Mac records its tools (on the owner's Mac, the `homebrew`
  list of the dotfiles flake), not by hand.
- For signing only: the Apple Team ID in `APPLE_TEAM_ID`, from `pass://Stash/Apple/APPLE_TEAM_ID`
  (the root `.env`, run through `pp run`). It is personal: never put the value in a committed file.

Identifiers (change them in `project.yml` settings and in the Worker's `APPLE_BUNDLE_ID` together):

| What | Value |
|---|---|
| App bundle id | `link.seelater.ios` (`STASH_BUNDLE_ID`) |
| Share extension | `link.seelater.ios.share` |
| Safari Web Extension | `link.seelater.ios.safari` |
| App Group | `group.link.seelater.ios` |
| Keychain group | `$(AppIdentifierPrefix)link.seelater.ios.shared` |
| Associated domain | `webcredentials:stash.mikitahimpel.com` (`STASH_HOST`) |

## Commands (on the Mac, from the repo root)

```sh
pnpm install
pnpm codegen                                   # Swift client + fixtures into packages/ios/api

# Package tests (macOS host), one package at a time
swift test --package-path packages/ios/api
swift test --package-path packages/ios/platform
swift test --package-path packages/ios/auth
swift test --package-path packages/ios/capture
swift test --package-path packages/ios/links
swift test --package-path packages/ios/open-tabs
swift build --package-path packages/ios/ui     # no tests

# The Safari extension's web part (the StashSafari target also runs this before it compiles)
pnpm --filter @stash/extension build:safari    # → apps/extension/.output/safari-mv2/

# The app for the simulator, signed ad hoc ("Sign to Run Locally", no team): an unsigned build
# has no entitlements, so the App Group has no folder and the app stops at "Stash can't start"
cd apps/ios
xcodegen generate
xcodebuild -project Stash.xcodeproj -scheme Stash \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath build CODE_SIGN_IDENTITY=- build

# The app's UI tests (e2e/): the passkey sign-in, then the demo screens in light and dark
xcodebuild -project Stash.xcodeproj -scheme Stash \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath build -resultBundlePath build/StashUITests.xcresult \
  CODE_SIGN_IDENTITY=- test

# The screenshots StashDemoUITests kept (inbox, open-now, search; -light and -dark)
xcrun xcresulttool export attachments --path build/StashUITests.xcresult \
  --output-path build/screens

# Or by hand: the demo launch in the simulator
xcrun simctl boot 'iPhone 17' 2>/dev/null; open -a Simulator
xcrun simctl install booted build/Build/Products/Debug-iphonesimulator/Stash.app
xcrun simctl launch booted link.seelater.ios -demo
xcrun simctl ui booted appearance dark       # or light
xcrun simctl io booted screenshot inbox-dark.png
```

`xcodebuild … test` refuses to start with an existing `-resultBundlePath`; remove
`build/StashUITests.xcresult` before a second run.

Apps hold no unit tests (`pnpm check:app-tests`): Swift tests of library code go in
`packages/ios/<package>/Tests`, and `apps/ios/e2e/` holds only UI tests that launch the app with
`XCUIApplication`, without `@testable import`.

The scheme runs `pnpm codegen` as a build pre-action, so an Xcode build regenerates the client by
itself (it adds `/opt/homebrew/bin` and `/usr/local/bin` to `PATH` for `pnpm`). The `StashSafari`
target builds the extension's web part the same way, in a pre-build script phase.

### Signed build and TestFlight

```sh
cd apps/ios
PROTON_PASS_AGENT_REASON="stash ios signing" \
  pp run --env-file ../../.env -- xcodegen generate   # writes DEVELOPMENT_TEAM into the project
open Stash.xcodeproj                           # first time: let Xcode create the App IDs
xcodebuild -project Stash.xcodeproj -scheme Stash -destination 'generic/platform=iOS' \
  -archivePath build/Stash.xcarchive -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath build/Stash.xcarchive -exportPath build/export \
  -exportOptionsPlist <a plist with method app-store-connect and destination upload> \
  -allowProvisioningUpdates
```

Before the first signed build, in the Apple Developer account (Xcode's automatic signing does most
of it once the team is set):

1. App IDs `link.seelater.ios` and `link.seelater.ios.share`, both with **App Groups**
   (`group.link.seelater.ios`) and **Keychain Sharing**; the app also with **Associated Domains**.
   `link.seelater.ios.safari` (the Safari extension) with **Keychain Sharing** only.
2. An App Store Connect record for `link.seelater.ios`, for TestFlight.
3. Deploy the web Worker with `APPLE_TEAM_ID` set (docs/deploy.md), then check the file:
   `curl -s https://stash.mikitahimpel.com/.well-known/apple-app-site-association` answers the
   JSON above. Apple's CDN caches it; a fresh install may take a while to see a change. For
   development, `webcredentials:stash.mikitahimpel.com?mode=developer` with Developer Mode on
   the phone skips the CDN.

## Check by hand (simulator first, then a device)

- [ ] The app opens on the sign-in screen: the Stash mark, **Sign in with passkey** (glass,
      monochrome) and **No passkey yet? Make one on the web**.
- [ ] Sign in with a passkey made on the web (iCloud Keychain): Face ID, then the account screen.
      Settings → Devices on the web lists a new **iPhone** device; Settings → Developer lists its
      token. No session is left behind (`auth/logout` ran).
- [ ] Cancel the passkey sheet: no error text. A passkey of another site: the "can't sign in" text.
- [ ] Safari → Share → **Stash**: "Saved to Stash", the sheet closes by itself, and the link shows
      in the web Inbox within seconds, attributed to the iPhone.
- [ ] Airplane mode, share a page: still "Saved to Stash"; the account screen shows "1 save
      waiting"; turn the network on: it uploads and the count goes to 0.
- [ ] Share while signed out: "Kept for later"; after sign-in the link uploads.
- [ ] Shortcuts → **Save to Stash** with a URL; Spotlight and the Action button find it.
- [ ] Revoke the token on the web, bring the app to the front: it shows sign-in again.
- [ ] **Sign out**: confirmation, then sign-in; the device's token is revoked on the web.
- [ ] The account screen shows **Your Safari tabs** with the way to turn the extension on.
- [ ] Settings → Apps → Safari → Extensions lists **Stash**. Turn it on and allow it on
      **All Websites** (Safari gives an extension a tab's address only on sites it may access).
- [ ] Open a few pages in Safari: within seconds Open now on the web lists them under the iPhone
      (the device from sign-in, not a new one). Close a tab: it leaves Open now. A private tab
      never shows.
- [ ] Web Inspector (Mac Safari → Develop → the iPhone → Stash background page) shows no errors; a
      signed-out app logs "Tab sync skipped: no usable config" at debug level and sends nothing.
- [ ] Sign out in the app, change a tab: nothing is sent (the api's device stays as it was).
- [ ] While `mac-agent` runs on a Mac, the iPhone shows twice in Open now: its own device and the
      iCloud copy `mac-agent` registered. Remove the iCloud one in Settings → Devices if you like;
      deduplicating them is a follow-up.
- [ ] Signed in, the tab bar shows Inbox, Open now, Account and the separate search button, in
      Liquid Glass, monochrome (no blue tint), and it shrinks when the Inbox scrolls down.
- [ ] Inbox: the links that are not done, newest first, a dot on new ones. Tap one: Safari opens
      it, and back in the app its dot is gone (and in the web app it is Seen). Pull to refresh.
      Scroll to the end of a long Inbox: the next page loads once, with no duplicate rows.
- [ ] Swipe a link right: it leaves the Inbox, shows under Show → Done, and is Done on the web.
      Swipe it right again in Done: back in the Inbox as seen. Swipe left: Delete. Airplane mode
      and swipe: the row comes back with "Stash can't be reached".
- [ ] Live: with the app open, save a link on the web or from the extension: it appears at the
      top within seconds. Mark it done on the web: it leaves the Inbox here. Edit nothing on the
      phone, lock it for a minute, change something on the web, unlock: the change is there
      (catch-up), without pulling to refresh.
- [ ] Search: type a topic, results after a short pause, done links included; tapping a result
      opens it; clearing the field shows the "Search your Stash" hint.
- [ ] Open now: one section per device that reports, a count per device, Saved marks. Open a tab
      on a computer: it appears within seconds. Swipe a tab right on a Zen in control mode: Done
      and close; the tab closes in Zen and does not come back. On a view-only device or a Mac
      agent, Done keeps the row and shows the Saved mark. Swipe left: Save, the mark appears.
      A device that stopped reporting is listed last, "Last seen …", without Done.
- [ ] Empty states: a new account's Inbox says "Inbox is empty"; offline on first launch says
      "Can't load links" with **Try again** (a bordered button).
- [ ] Dark mode, Dynamic Type at the largest size, VoiceOver labels on every button and row (a row
      reads as one element: title, summary, "New", site, time).

## On a device: how often iOS runs the extension

Not measured yet; fill this in from a real iPhone (the simulator's Safari behaves differently).
Watch `lastSeenAt` of the iPhone in `GET /api/tabs` (or the snapshot's `takenAt`) while you:

- [ ] use Safari normally: how soon a new tab reaches Open now (expected: a few seconds, the
      background page wakes on the tab event and syncs);
- [ ] leave Safari in the background for 10 minutes: does the 5-minute alarm still fire?
- [ ] force-quit Safari and reboot the phone: what Open now shows (expected: the last snapshot,
      unchanged and not marked silent, until Safari runs again);
- [ ] open Safari again after an hour: how soon the snapshot is fresh.

Write the results here and in `docs/architecture.md` (Product surface, iPhone).

## Not compiled yet: the riskiest spots

Fix these first if the build fails, roughly in order of likelihood. The Inbox, search and Open now
(#217) first:

1. **`Tab` API and `.tabBarMinimizeBehavior(.onScrollDown)`** in `App/SignedInView.swift`:
   `Tab(_:systemImage:value:)`, `Tab(value:role: .search)` with no label, `TabView(selection:)`.
   If the minimize behaviour does not compile, drop that one line.
2. **Typed throws through a protocol existential**: `any LinksService` and `any OpenTabsService`
   declare `async throws(LinksFailure)` / `throws(OpenTabsFailure)`; the models' `catch` blocks
   compare `error == .notFound`, which needs the error inferred as the typed failure. The
   adapters in `LinksService.swift` and `OpenTabsService.swift` rely on `do`/`catch` inferring the
   generated error enums, as `SignInFlow` does.
3. **Swift 6 isolation**: the `@MainActor` closures `onUnauthorized` and `deliver` (in
   `LiveUpdates.run(deliver:)`, called from `SignedInSession`), `[weak self]` in the
   `AppModel` closure, `SampleLinksService` / `SampleOpenTabsService` as actors with
   `static let` sample data, and `SignOutSpy` / `Deliveries` in the tests.
4. **`#if os(iOS)` inside a modifier chain** (`.listStyle(.insetGrouped)` in
   `OpenTabsView.swift`), and other iOS-only modifiers that would break `swift test` on macOS:
   the package views use only `.primaryAction`, `.swipeActions`, `.refreshable` and
   `.searchable`, which exist on both.
5. **`XCUIDevice.shared.appearance`**, `app.tabBars.buttons["Search"]` (the search tab's
   label) and finding rows by identifier (`link-link-1`) in `e2e/StashDemoUITests.swift`. If the
   rows are not found, look at `app.debugDescription` for how the List exposes them.
6. **`LiveUpdates` tests** wait for a parked third connection (`ScriptedEvents.parked`) and then
   cancel the run; a hang there means the stream's iteration did not end on cancellation.
7. **XcodeGen local packages** `StashLinks` and `StashOpenTabs` (`project.yml` `packages:`), whose
   product names must match the keys.
8. **Imports of types used only through other modules**: `AppModel` compares `ApiTokenID?`
   (from `StashAPI`) and now imports `StashAPI` for it. If the `MemberImportVisibility` upcoming
   feature is ever turned on, every file must import the module of each member it uses; look
   for the same in other files (`StashApp.swift`, `SignedInSession.swift`) then.

Then the skeleton (#215) and the Safari extension (#216), whose spots come after the
skeleton's first ten:

1. **`AuthorizationController` and `ASAuthorizationResult`** in
   `packages/ios/platform/Sources/StashPlatform/PasskeyAuthenticator.swift`: the SwiftUI overlay of
   AuthenticationServices (`performRequest(_:)`, `case .passkeyAssertion`). Check the case name and
   whether `AuthorizationController` can be stored in a `@MainActor` struct.
2. **Swift 6 concurrency** around the app delegate's `completionHandler`
   (`apps/ios/App/AppDelegate.swift`, `nonisolated(unsafe)`), the `@MainActor @Sendable` handler in
   `BackgroundTransfer` (it remembers events that end before the handler arrives), and
   `SharedItemReader`'s `@MainActor` loaders with `@Sendable` completion closures (NSItemProvider
   calls them off the main thread).
3. **`BackgroundTransfer`** (`NSObject` + `Sendable` + `Mutex<URLSession?>`): if the compiler
   rejects `Sendable` on the `NSObject` subclass, use `@unchecked Sendable` with a comment.
4. **App Intents**: `static let title` / `static let description` on `SaveToStashIntent` under
   Swift 6, the optional `@Parameter`, and the App Shortcut phrase (it must contain
   `\(.applicationName)`).
5. **XcodeGen**: build settings inside `info.properties` and `entitlements.properties`
   (`$(STASH_BUNDLE_ID)`, `$(AppIdentifierPrefix)`), `${APPLE_TEAM_ID}` left empty when unset, and
   the scheme `preActions` running before the package build, and the `StashUITests` target
   (`bundle.ui-testing`, `TEST_TARGET_NAME`).
6. **Liquid Glass APIs**: `.buttonStyle(.glass)`, `.buttonStyle(.glassProminent)` and
   `GlassEffectContainer(spacing:)` in `packages/ios/ui` and `packages/ios/auth`.
7. **Keychain in the simulator** without signing: `AppIdentifierPrefix` is empty, the access
   group does not match and `SecItem…` answers `-34018`. Sign for the simulator ("Sign to Run
   Locally" with the team) to test sign-in there.
8. **Typed throws**: the `switch error` blocks in `SignInFlow.swift` must stay exhaustive over the
   generated error enums; a contract change that adds an error case breaks them on purpose.
9. **Package tests on macOS**: `SharedItemReader` and the UIKit parts are behind `#if os(iOS)`;
   `Data.WritingOptions.completeFileProtectionUntilFirstUserAuthentication` must exist on macOS.
10. **App icon**: there is no asset catalog yet. TestFlight refuses a build without an icon; add
    `App/Assets.xcassets` with a 1024 px `AppIcon` (from the web app's logo,
    `apps/web/scripts/brand-icons.ts`) and `ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon`.
11. **The Safari extension's bundle layout**: `build-web-extension.sh` copies the WXT output to
    `$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH` (the `.appex` root on iOS). If Safari
    says the extension has no manifest, check that `manifest.json` sits there, and that the
    script ran (it needs `ENABLE_USER_SCRIPT_SANDBOXING: NO`, set on the target).
    **Stale files:** the script copies with `cp -R` and no `--delete` (the bundle also holds the
    binary and Info.plist), so in an incremental build a file the WXT build no longer writes (a
    renamed `background.js` chunk, an old icon) stays in the `.appex`. After changing the extension's
    files, clean first: `rm -rf apps/ios/build` or Product → Clean Build Folder.
12. **`SafariWebExtensionHandler`**: `NSExtensionRequestHandling.beginRequest(with:)` under Swift 6
    (the class is not `@MainActor`), and `SFExtensionMessageKey` from SafariServices in
    `packages/ios/platform/Sources/StashPlatform/WebExtensionRequest.swift` (iOS only). The answer
    is a `[String: String]`, which Safari hands to the extension as a JSON object.
13. **Native messaging from the background page**: `browser.runtime.sendNativeMessage` needs the
    `nativeMessaging` permission (in the Safari manifest) and the extension embedded in the app
    that answers; the application id argument is ignored by Safari.
14. **Waking the non-persistent background page**: `entrypoints/background.ts` registers do-nothing
    tab listeners synchronously (`wakeOnTabChanges`) so Safari wakes the page for tab events; tab
    sync then sends a snapshot as it starts. If tabs reach Stash only when Safari opens, this is
    the place.
15. **Safari's `tabs` API**: events Safari lacks are skipped (`onReplaced`, `onAttached`,
    `windows.onRemoved` when missing); `tab.url` and `title` are empty on sites the extension may
    not access, so those tabs are left out of the report.
