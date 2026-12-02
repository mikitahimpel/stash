// swift-tools-version: 6.2
import PackageDescription

// The only iOS package that touches the system: Keychain, the App Group container, the background
// URLSession, passkeys (AuthenticationServices) and what a share extension receives. Features
// depend on its protocols and types; tests give them in-memory versions.
let package = Package(
    name: "StashPlatform",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashPlatform", targets: ["StashPlatform"]),
    ],
    targets: [
        .target(name: "StashPlatform"),
        .testTarget(name: "StashPlatformTests", dependencies: ["StashPlatform"]),
    ]
)
