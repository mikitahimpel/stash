// swift-tools-version: 6.2
import PackageDescription

// The Stash HTTP API for Swift. `Sources/StashAPI/Generated` and `Tests/StashAPITests/Generated`
// are written by `pnpm codegen` (apps/codegen) from packages/contracts/api/openapi.json and are
// not committed: run it before every build and test.
let package = Package(
    name: "StashAPI",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashAPI", targets: ["StashAPI"]),
    ],
    targets: [
        .target(name: "StashAPI"),
        .testTarget(
            name: "StashAPITests",
            dependencies: ["StashAPI"],
            exclude: ["Generated/fixtures.json"]
        ),
    ]
)
