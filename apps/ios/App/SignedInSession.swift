import Foundation
import StashAPI
import StashLinks
import StashOpenTabs

/// The screens' models of one signed-in account, and the live stream that keeps them current.
/// A new sign-in gets a new session, so nothing of the previous account stays on screen.
@MainActor
final class SignedInSession {
    let tokenID: ApiTokenID?
    let links: LinksModel
    let openTabs: OpenTabsModel
    /// `nil` in the demo launch, which has no server to stream from.
    private let stream: LiveUpdates?

    private init(
        tokenID: ApiTokenID?,
        links: LinksModel,
        openTabs: OpenTabsModel,
        stream: LiveUpdates?
    ) {
        self.tokenID = tokenID
        self.links = links
        self.openTabs = openTabs
        self.stream = stream
    }

    /// The live session: every request reads the device token from the Keychain when it is sent.
    /// A 401 on any screen asks `onUnauthorized` to check the token, which signs out if it is gone.
    static func live(
        tokenID: ApiTokenID,
        apiBaseURL: URL,
        token: @escaping @Sendable () async -> String?,
        onUnauthorized: @escaping @MainActor () async -> Void
    ) -> SignedInSession {
        let client = StashClient(baseURL: apiBaseURL, token: token)
        let linksService = StashLinksService(client: client)
        return SignedInSession(
            tokenID: tokenID,
            links: LinksModel(service: linksService, onUnauthorized: onUnauthorized),
            openTabs: OpenTabsModel(
                service: StashOpenTabsService(client: client),
                onUnauthorized: onUnauthorized
            ),
            stream: LiveUpdates(client: client, service: linksService)
        )
    }

    /// Invented links and tabs, no server: for simulator screenshots and UI tests.
    static func demo() -> SignedInSession {
        SignedInSession(
            tokenID: nil,
            links: LinksModel(service: SampleLinksService()),
            openTabs: OpenTabsModel(service: SampleOpenTabsService()),
            stream: nil
        )
    }

    /// Holds the live stream open until the calling task is cancelled (the app leaves the
    /// foreground), and lays every change over the screens.
    func runLiveUpdates() async {
        guard let stream else {
            return
        }
        await stream.run { change in
            self.route(change)
        }
    }

    private func route(_ change: LiveChange) {
        switch change {
        case .event(let event):
            links.apply(event)
            openTabs.apply(event)
        case .reconnected:
            // Tabs have no catch-up by time: Open now asks for all of them again.
            Task { await openTabs.reload() }
        case .caughtUp(let changed):
            for link in changed {
                links.apply(link)
            }
        }
    }
}
