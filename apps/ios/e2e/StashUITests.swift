import XCTest

/// Launches the built app in the simulator: a fresh install opens on the passkey sign-in, which
/// also proves the Info.plist configuration and the packages load. Signing in itself needs a real
/// passkey and a signed build; apps/ios/README.md lists it under the checks by hand.
@MainActor
final class StashUITests: XCTestCase {
    /// Long enough for a cold launch on a busy simulator.
    private static let launchTimeout: TimeInterval = 30

    override func setUp() async throws {
        continueAfterFailure = false
    }

    func testAFreshInstallOpensOnPasskeySignIn() {
        let app = XCUIApplication()
        app.launch()

        let signIn = app.buttons["sign-in"]
        XCTAssertTrue(signIn.waitForExistence(timeout: Self.launchTimeout))
        XCTAssertTrue(signIn.isEnabled)
        XCTAssertTrue(app.staticTexts["sign-in-headline"].exists)
    }
}
