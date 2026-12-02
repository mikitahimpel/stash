import AppIntents
import Foundation
import StashCapture

/// “Save to Stash” in Shortcuts, Spotlight, Siri and on the Action button. It queues the link
/// like the share extension does and uploads it in the background.
struct SaveToStashIntent: AppIntent {
    static let title: LocalizedStringResource = "Save to Stash"
    static let description = IntentDescription(
        "Saves a link to Stash. It uploads in the background, also when you're offline."
    )

    @Parameter(title: "Link")
    var link: URL

    @Parameter(title: "Title")
    var linkTitle: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Save \(\.$link) to Stash")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let wiring = try AppServices.wiring.get()
        let receipt = try await wiring.service.save(url: link, title: linkTitle)
        switch receipt {
        case .uploading:
            return .result(dialog: "Saved to Stash.")
        case .waitingForSignIn:
            return .result(dialog: "Kept for later. Open Stash and sign in to upload it.")
        }
    }
}

struct StashShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SaveToStashIntent(),
            phrases: ["Save to \(.applicationName)"],
            shortTitle: "Save to Stash",
            systemImageName: "tray.and.arrow.down"
        )
    }
}
