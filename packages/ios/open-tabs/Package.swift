// swift-tools-version: 6.2
import PackageDescription

// Open now on iPhone: the tabs every device reports, kept current by the live stream's
// `tabs.updated` and `device.updated`, with Done and Save on each tab.
let package = Package(
    name: "StashOpenTabs",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashOpenTabs", targets: ["StashOpenTabs"]),
    ],
    dependencies: [
        .package(path: "../api"),
        .package(path: "../ui"),
    ],
    targets: [
        .target(
            name: "StashOpenTabs",
            dependencies: [
                .product(name: "StashAPI", package: "api"),
                .product(name: "StashUI", package: "ui"),
            ]
        ),
        .testTarget(name: "StashOpenTabsTests", dependencies: ["StashOpenTabs"]),
    ]
)
