# CLAUDE.md — packages/ios

Read the root [CLAUDE.md](../../CLAUDE.md) first. This file adds the rules for the iOS context.
The app that composes these packages is `apps/ios` (see [apps/ios/README.md](../../apps/ios/README.md)).

## Purpose

Swift packages, one job each. pnpm and turbo skip them (no `package.json`); they are built and
tested on a Mac with `swift test` and `xcodebuild` (no macOS CI job for now).

| Package | Module | Contents |
|---|---|---|
| `api/` | `StashAPI` | the API client, generated from `openapi.json` by `pnpm codegen` (see its README) |
| `platform/` | `StashPlatform` | `AppConfiguration` (from the Info.plist), `KeychainStore` / `SecretStore`, `SharedContainer` (App Group folders), `BackgroundTransfer` (background `URLSession` uploads), `SystemPasskeyAuthenticator` (passkeys via SwiftUI's `AuthorizationController`), `SharedItemReader` (the share sheet's items), `WebExtensionRequest` (a native message from the Safari extension), `DeviceInfo` |
| `auth/` | `StashAuth` | `SignInFlow` (passkey → web session → `ios` device and token → logout), `CredentialStore` (the token in the shared Keychain), `WebExtensionConfig` (the token's answer to the Safari extension), `AccountModel`, `SignInView`, `AccountView` |
| `capture/` | `StashCapture` | `CaptureQueue` (one request body per file in the App Group), `CaptureUploader` (background upload, what each status means), `CaptureService` (save = queue + upload), `ShareView` |
| `links/` | `StashLinks` | `LinksService` (live and `SampleLinksService`), `LinkFeed` (a feed with changes laid over it), `LinksModel` (Inbox, search, Done, Delete), `LiveUpdates` (`GET /events` while in the foreground, catch-up with `updatedSince`), `InboxView`, `SearchView` |
| `open-tabs/` | `StashOpenTabs` | `OpenTabsService` (live and `SampleOpenTabsService`), `OpenTabsBoard` (every device's tabs, laid over by `tabs.updated`), `OpenTabsModel` (Done, Save), `OpenTabsView` |
| `ui/` | `StashUI` | shared views: `StashMark`, `StatusMessage`, `FloatingGlassBar`, `RemoteThumbnail` |

## May depend on

- Each other, through `Package.swift` path dependencies (`.package(path: "../api")`), never by a
  relative path into another package's sources. No cycles: `ui` and `platform` depend on nothing,
  `auth` and `capture` on `api`, `platform` and `ui`; `links` and `open-tabs` on `api` and `ui`.
- Apple's frameworks. No third-party packages unless there is no reasonable way without one.
- Nothing from `apps/ios`: features never know the app.

## Platform

Only `platform` touches runtime services: UIKit, Security (Keychain), the App Group container,
`URLSession` background configurations, AuthenticationServices, `NSExtensionItem`. Features use
its types and protocols (`SecretStore`, `PasskeyAuthenticating`) and tests pass in-memory or fake
versions (`InMemorySecretStore`). A feature that talks to the api does it through its own
service protocol (`LinksService`, `OpenTabsService`) with an in-memory `Sample…` version that
tests, SwiftUI previews and the app's `-demo` launch share. The generated `StashAPI` client does
plain `URLSession` HTTP and is the exception, as the api context's own client. `apps/ios` wires
the live versions.

## Rules

- SwiftUI with the system font and system controls; iOS 26 Liquid Glass (`.glass`,
  `.glassProminent`, `GlassEffectContainer`) for floating controls only. Calm and monochrome:
  `.tint(.primary)`, no colour gradients. A control looks like a control: a tappable thing is a
  button or a link with a button style, never plain text.
- Swift 6.2 language mode with strict concurrency. Types that cross actors are `Sendable`; UI
  state is `@MainActor @Observable`.
- Typed throws (`throws(SomeError)`) for the errors a caller handles, as the generated client does.
- Personal values (Team ID) never appear here; identifiers come from the Info.plist that
  `apps/ios/project.yml` writes.
- Tests use Swift Testing (`import Testing`), run on the macOS host, and use synthetic values
  (`https://example.com/...`, `stash.example.com`). Code that only exists on iOS stays behind
  `#if os(iOS)` so `swift test` builds on macOS.
- Every package declares `platforms: [.iOS(.v26), .macOS(.v26)]` and `swift-tools-version: 6.2`.

## File naming

Swift convention, not kebab-case: one main type per file, named after it (`SignInFlow.swift`,
`CaptureQueue.swift`). Tests are `<Subject>Tests.swift`.
