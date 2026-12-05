// swift-tools-version: 6.2
import PackageDescription

// Shared SwiftUI views on system controls and iOS 26 Liquid Glass. Calm and monochrome: the
// system font, `.primary` as the tint, glass only on floating controls.
let package = Package(
    name: "StashUI",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "StashUI", targets: ["StashUI"]),
    ],
    targets: [
        .target(name: "StashUI", resources: [.process("Resources")]),
    ]
)
