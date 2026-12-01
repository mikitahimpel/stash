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

Effect Schema in `packages/contracts` stays the only source of truth. A Swift client cannot import
TypeScript, so the contracts also publish a language-neutral description of the API:

```
packages/contracts/domain + api     Effect Schema, HttpApi
        │  OpenApi.fromApi(StashApi)
        ▼
packages/contracts/api/openapi.json  committed; CI fails when it is stale
        │  packages/contracts/swift-gen (run by apps/codegen)
        ▼
packages/ios/api                     Swift package; its generated sources are not committed
```

Only `openapi.json` is committed. Its diff is short and reads as the change to the wire format, so
a review sees what a contract change does to every client, including changes TypeScript does not
notice (a lost `identifier`, a field that became required). The Swift sources are generated before
every Swift build and test, and are gitignored: one committed artifact is enough. `packages/ios/api`
commits only its `Package.swift` and hand-written code.

`openapi.json` is the header file of the API. The Swift generator reads it, not the TypeScript
AST, so the Swift side depends on a text format and not on `effect/unstable` internals.

What the spike against `effect@4.0.6` showed (2026-11-29):

- `OpenApi.fromApi(StashApi)` produces OpenAPI 3.1 with all 43 paths, but only the error schemas
  become components. Every other schema is inlined, because the domain schemas have no
  `identifier`. **Each exported domain schema gets `identifier`** (`Link`, `LinkId`, `Device`, …),
  which turns it into a named component referenced with `$ref`.
- Brands are lost: `LinkId` comes out as `string` with `minLength: 1`. The `identifier` keeps the
  name, and the generator turns a named string component whose name ends in `Id` into an ID type.
- `DateTimeUtcFromString` comes out as `string`. A `format: "date-time"` annotation is dropped, so
  the contracts use one shared `Timestamp` schema with `identifier: "Timestamp"` (emitted as
  `TimestampEncoded`), which the generator maps to `Date`.
- A union of structs comes out as `anyOf`, where each member has a one-value `type` enum. The
  generator turns that into a Swift enum with associated values.
- `includeAnnotationKey` passes custom `x-*` annotation keys through, if a mapping ever needs more
  than a name.
- `LinkEvent` travels over the WebSocket of `GET /events`, which OpenAPI cannot describe. An
  `OpenApi.Transform` annotation on `StashApi` adds it to `components.schemas`. Its internal refs
  (`#/$defs/…`) must be rewritten to `#/components/schemas/…`.

How the generator maps schemas to Swift:

| Schema | Swift |
|---|---|
| `Struct` | `struct …: Codable, Sendable, Hashable` |
| union of literals | `enum …: String, Codable` |
| union of structs with a `type` literal | `enum` with associated values, decoded by `type` |
| `Timestamp` | `Date` (ISO 8601) |
| `…Id` string component | `struct …ID: RawRepresentable, Codable, Hashable` |
| `NullOr(x)` | `x?` |
| endpoint | `async throws(…Error)` method on a group client (`stash.links.list(…)`) |
| endpoint errors | one `enum` per endpoint, from the error schemas and statuses |

Apple's `swift-openapi-generator` was considered. Its call sites are verbose
(`Operations.listLinks.Output.ok(.init(body: .json(…)))`) and it does not know the event stream.

**Conformance fixtures.** `packages/contracts/api/test/round-trip.test.ts` already round-trips the
schemas. The codegen run also writes synthetic fixtures (JSON files, gitignored like the Swift
sources) that the Swift tests decode, so a format drift fails on both sides.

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
Mac and in a macOS CI job. Both run `apps/codegen` first: a pre-build script in `project.yml` for
Xcode, a step before `swift test` in CI. So a Swift build needs Node and `pnpm install`.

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

1. Contracts: `identifier` on the domain schemas, `Timestamp`, `LinkEvent` in the spec, a
   committed `openapi.json` and a CI check that it is fresh.
2. Move library code out of `apps/` (one PR per app; `apps/web` and `apps/mcp` after #200 and #199), then the
   "no unit tests in `apps/`" check.
3. `packages/contracts/swift-gen`, `apps/codegen`, `packages/ios/api` (generated sources
   gitignored) and the conformance fixtures.
4. `apps/ios` skeleton: sign-in, device token, share extension, App Intent. Needs a Mac.
5. Safari Web Extension build of `apps/extension` and iPhone tabs. Needs a Mac.
6. Native Inbox, search and Open now. Needs a Mac.

Steps 1–3 run on any machine. Steps 4–6 need Xcode, an Apple Developer account and TestFlight.
