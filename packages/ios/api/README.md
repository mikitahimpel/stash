# StashAPI (packages/ios/api)

The Stash HTTP API for Swift (iOS 26, macOS 26, Swift 6.2). The models and one client per API
group are generated from `packages/contracts/api/openapi.json` by `packages/contracts/swift-gen`;
the connection, JSON coding and the live event stream are hand-written here.

Only `Package.swift`, this README and the hand-written files are committed. `pnpm codegen` writes
the rest, so **run it before every build and test**:

| Path | What | Committed |
|---|---|---|
| `Sources/StashAPI/StashClient.swift` | `StashClient`, requests, `StashFailure` | yes |
| `Sources/StashAPI/StashJSON.swift` | JSON coder setup, `StashDate`, `JSONValue` | yes |
| `Sources/StashAPI/StashEvents.swift` | `stash.events()`, the `GET /events` WebSocket | yes |
| `Sources/StashAPI/Generated/Models.swift` | every schema of the spec | no |
| `Sources/StashAPI/Generated/Endpoints.swift` | `stash.links`, `stash.tabs`, … and an error enum per endpoint | no |
| `Tests/StashAPITests/*.swift` | conformance and client tests | yes |
| `Tests/StashAPITests/Generated/` | the type table and `fixtures.json` for the conformance test | no |

## Build and test (on a Mac)

Needs Xcode 26 (Swift 6.2), Node 24 and pnpm (the version in the root `package.json`). No env,
secrets or Team ID: the package is a plain library.

```sh
# at the repo root
pnpm install
pnpm codegen                                  # writes the Generated/ folders
swift build --package-path packages/ios/api
swift test --package-path packages/ios/api
```

Or for the iOS Simulator:

```sh
cd packages/ios/api
xcodebuild test -scheme StashAPI -destination 'platform=iOS Simulator,name=iPhone 17'
# if that scheme has no test action, `xcodebuild -list` shows the package scheme (StashAPI-Package)
```

After a contract change (a new `openapi.json`), run `pnpm codegen` again: the generated folders are
emptied and rewritten.

## Use

```swift
import StashAPI

let stash = StashClient(baseURL: URL(string: "https://stash.example.com/api")!) {
    await keychain.deviceToken()           // the bearer token, or nil
}

let page = try await stash.links.list(status: .new, limit: 20)
let hits = try await stash.search(q: "economics")   // the search group's callAsFunction
do {
    let link = try await stash.links.get(id: LinkID("link-1"))
} catch .notFound {
    // typed throws: LinksGetError has a case per declared error, plus .unexpected(StashFailure)
}

for try await event in stash.events() {
    if case .linkUpdated(let update) = event { … }
}
```

- `Link` shares its name with SwiftUI's `Link` view; in a file that imports both, write
  `StashAPI.Link`.
- An optional property that the server always sends as `null` and one it leaves out are both
  `nil`. A required nullable property is encoded as `null`, as the server expects.

## What to check by hand

- `swift test` passes: `fixturesRoundTripThroughTheSwiftTypes` decodes every fixture the
  TypeScript schemas wrote and encodes it back to the same JSON (ignoring `null`s), so a failure
  there is a real drift between the contracts and the generated Swift.
- Dates come back as `2026-01-02T03:04:05.000Z` (milliseconds, `Z`), and a fixture time such as
  `…06.123Z` is written back unchanged (not `.122`), which `links.list(updatedSince:)` relies on.
- Against a real api (`pnpm dev:api`, then a device token): `stash.links.list()` and
  `stash.events()` receive `stream.ready`.
