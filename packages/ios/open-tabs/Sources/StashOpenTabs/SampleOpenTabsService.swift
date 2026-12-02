import Foundation
import StashAPI

/// An `OpenTabsService` that keeps its tabs in memory: for tests, SwiftUI previews and the app's
/// demo launch (screenshots without an account). Every value in it is invented.
public actor SampleOpenTabsService: OpenTabsService {
    private var tabs: AllTabs
    private var failure: OpenTabsFailure?
    public private(set) var markedDone: [ArchiveTab] = []
    public private(set) var saved: [SaveLinkInput] = []

    public init(tabs: AllTabs = SampleOpenTabsService.tabs) {
        self.tabs = tabs
    }

    public func fail(with failure: OpenTabsFailure?) {
        self.failure = failure
    }

    public func all() async throws(OpenTabsFailure) -> AllTabs {
        try check()
        return tabs
    }

    public func markDone(_ tab: ArchiveTab) async throws(OpenTabsFailure) -> Link {
        try check()
        markedDone.append(tab)
        return Link(
            id: LinkID("link-done-\(markedDone.count)"),
            url: tab.url,
            title: tab.title,
            status: .done,
            tags: [],
            createdAt: Date()
        )
    }

    public func save(_ tab: SaveLinkInput) async throws(OpenTabsFailure) -> LinkID {
        try check()
        saved.append(tab)
        return LinkID("link-saved-\(saved.count)")
    }

    private func check() throws(OpenTabsFailure) {
        if let failure {
            throw failure
        }
    }
}

extension SampleOpenTabsService {
    /// The tabs' times count back from the first use, so a screenshot reads the same on any day.
    public static let now = Date()

    /// Two invented devices: a browser Stash may control, and an iPhone.
    public static let tabs = AllTabs(
        devices: [
            device(
                id: "device-laptop",
                name: "Work laptop",
                kind: .zen,
                mode: .control,
                tabs: [
                    ("https://example.com/docs/getting-started", "Getting started — Example Docs"),
                    ("https://code.example.net/tools/tidy-tabs", "tidy-tabs on Example Code"),
                    ("https://example.org/news/city-trains", "The new city trains, line by line"),
                ],
                saved: [("https://code.example.net/tools/tidy-tabs", "link-3")]
            ),
            device(
                id: "device-phone",
                name: "iPhone",
                kind: .ios,
                mode: .view,
                tabs: [
                    ("https://example.com/recipes/lentil-soup", "Lentil soup in 30 minutes"),
                    ("https://maps.example.org/place/harbour-cafe", "Harbour Café"),
                ],
                saved: []
            ),
        ],
        at: now
    )

    static func device(
        id: String,
        name: String,
        kind: DeviceKind,
        mode: DeviceMode,
        tabs: [(url: String, title: String)],
        saved: [(url: String, linkID: String)]
    ) -> DeviceTabs {
        let deviceID = DeviceID(id)
        let openTabs = tabs.enumerated().map { index, tab in
            OpenTab(
                url: tab.url,
                title: tab.title,
                openedAt: now.addingTimeInterval(-Double(index + 1) * 3600),
                lastSeenAt: now
            )
        }
        return DeviceTabs(
            device: Device(
                id: deviceID,
                name: name,
                kind: kind,
                mode: mode,
                createdAt: now.addingTimeInterval(-30 * 86_400)
            ),
            snapshot: TabsSnapshot(deviceId: deviceID, takenAt: now, tabs: openTabs),
            saved: saved.map { SavedTab(url: $0.url, linkId: LinkID($0.linkID)) },
            lastSeenAt: now,
            silent: false
        )
    }
}
