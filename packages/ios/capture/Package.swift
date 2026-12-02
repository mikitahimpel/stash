// swift-tools-version: 6.2
import PackageDescription

// Saving a link from the share extension or the App Intent: a queue of request bodies in the App
// Group, uploaded with a background URLSession so nothing is lost offline.
let package = Package(
    name: "StashCapture",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashCapture", targets: ["StashCapture"]),
    ],
    dependencies: [
        .package(path: "../api"),
        .package(path: "../platform"),
        .package(path: "../ui"),
    ],
    targets: [
        .target(
            name: "StashCapture",
            dependencies: [
                .product(name: "StashAPI", package: "api"),
                .product(name: "StashPlatform", package: "platform"),
                .product(name: "StashUI", package: "ui"),
            ]
        ),
        .testTarget(name: "StashCaptureTests", dependencies: ["StashCapture"]),
    ]
)
