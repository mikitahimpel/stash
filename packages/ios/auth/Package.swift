// swift-tools-version: 6.2
import PackageDescription

// Signing in on iPhone: a passkey of the web app, then a device of kind `ios` with its own API
// token in the shared Keychain, which the share extension and the App Intent read.
let package = Package(
    name: "StashAuth",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashAuth", targets: ["StashAuth"]),
    ],
    dependencies: [
        .package(path: "../api"),
        .package(path: "../platform"),
        .package(path: "../ui"),
    ],
    targets: [
        .target(
            name: "StashAuth",
            dependencies: [
                .product(name: "StashAPI", package: "api"),
                .product(name: "StashPlatform", package: "platform"),
                .product(name: "StashUI", package: "ui"),
            ]
        ),
        .testTarget(name: "StashAuthTests", dependencies: ["StashAuth"]),
    ]
)
