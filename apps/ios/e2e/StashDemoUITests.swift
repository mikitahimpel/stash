import XCTest

/// Launches the built app on its demo session (`-demo`: invented links and tabs, signed in, no
/// server) and walks the Inbox, Open now and search in light and dark mode. Each screen is kept
/// as a screenshot attachment of the test result; apps/ios/README.md says how to export them.
@MainActor
final class StashDemoUITests: XCTestCase {
    /// Long enough for a cold launch on a busy simulator.
    private static let launchTimeout: TimeInterval = 30
    /// Long enough for a screen change or a search to finish.
    private static let stepTimeout: TimeInterval = 10
    /// How long to look for a revealed swipe action before deciding the swipe went all the way.
    private static let revealTimeout: TimeInterval = 2

    override func setUp() async throws {
        continueAfterFailure = false
    }

    override func tearDown() async throws {
        XCUIDevice.shared.appearance = .light
    }

    func testTheScreensInLightAndDarkMode() {
        for (appearance, name) in [(XCUIDevice.Appearance.light, "light"), (.dark, "dark")] {
            XCUIDevice.shared.appearance = appearance
            let app = launchDemo()

            let firstLink = element(app, "link-link-1")
            XCTAssertTrue(firstLink.waitForExistence(timeout: Self.launchTimeout))
            keepScreenshot(app, "inbox-\(name)")

            app.tabBars.buttons["Open now"].tap()
            let laptop = app.staticTexts["Work laptop"]
            XCTAssertTrue(laptop.waitForExistence(timeout: Self.stepTimeout))
            keepScreenshot(app, "open-now-\(name)")

            app.tabBars.buttons["Search"].tap()
            let field = app.searchFields.firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: Self.stepTimeout))
            field.tap()
            field.typeText("garden")
            XCTAssertTrue(element(app, "link-link-2").waitForExistence(timeout: Self.stepTimeout))
            keepScreenshot(app, "search-\(name)")

            app.terminate()
        }
    }

    func testDoneTakesALinkOutOfTheInbox() {
        let app = launchDemo()
        let firstLink = element(app, "link-link-1")
        XCTAssertTrue(firstLink.waitForExistence(timeout: Self.launchTimeout))

        // A swipe may run Done itself (a full swipe) or only reveal the button; tap it then.
        firstLink.swipeRight()
        let revealedDone = app.buttons["Done"]
        if firstLink.exists, revealedDone.waitForExistence(timeout: Self.revealTimeout) {
            revealedDone.tap()
        }

        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: firstLink)
        waitForExpectations(timeout: Self.stepTimeout)
    }

    private func launchDemo() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-demo"]
        app.launch()
        return app
    }

    /// A row by its accessibility identifier, whatever element type the list exposes it as.
    private func element(_ app: XCUIApplication, _ identifier: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }

    private func keepScreenshot(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
