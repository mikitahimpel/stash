// swift-tools-version: 6.2
import PackageDescription

// The Inbox and search on iPhone, and the live stream that keeps them current while the app is
// in the foreground (`GET /events`, with the catch-up `GET /links?updatedSince=` after a gap).
let package = Package(
    name: "StashLinks",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashLinks", targets: ["StashLinks"]),
    ],
    dependencies: [
        .package(path: "../api"),
        .package(path: "../ui"),
    ],
    targets: [
        .target(
            name: "StashLinks",
            dependencies: [
                .product(name: "StashAPI", package: "api"),
                .product(name: "StashUI", package: "ui"),
            ]
        ),
        .testTarget(name: "StashLinksTests", dependencies: ["StashLinks"]),
    ]
)
