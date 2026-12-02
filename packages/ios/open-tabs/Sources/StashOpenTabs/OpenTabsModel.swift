import Foundation
import Observation
import StashAPI

/// The state of Open now and what a person does to a tab.
@MainActor
@Observable
public final class OpenTabsModel {
    /// The longest title the api takes for a saved link.
    static let maxTitleLength = 1000

    public private(set) var board = OpenTabsBoard()
    public private(set) var isLoading = false
    /// The last thing that failed, for a line over the list. Cleared by the next success.
    public private(set) var failure: OpenTabsFailure?

    @ObservationIgnored private let service: any OpenTabsService
    @ObservationIgnored private let onUnauthorized: @MainActor () async -> Void
    @ObservationIgnored private let now: @Sendable () -> Date

    public init(
        service: any OpenTabsService,
        onUnauthorized: @escaping @MainActor () async -> Void = {},
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.service = service
        self.onUnauthorized = onUnauthorized
        self.now = now
    }

    /// Asks for every device's tabs again: on first show, pull to refresh, and after a gap in the
    /// live stream (tabs have no catch-up by time).
    public func reload() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let all = try await service.all()
            board.replace(with: all)
            failure = nil
        } catch {
            await handle(error)
        }
    }

    /// The tab events of the live stream; the link events are for the Inbox.
    public func apply(_ event: LinkEvent) {
        switch event {
        case .tabsUpdated(let update):
            board.apply(update)
        case .deviceUpdated(let update):
            board.apply(update)
        case .linkUpdated, .linkDeleted, .streamReady:
            break
        }
    }

    /// Done: saves the tab as a done link and closes it on its device when Stash may. A tab that
    /// closes leaves at once and stays away until the device reports without it, or comes back if
    /// the api says no. A tab on a device Stash can't control stays open, so its row stays and
    /// says Saved, as on the web.
    public func markDone(_ row: TabRow) async {
        guard !row.silent else {
            return
        }
        if row.closesOnDone {
            board.hide(row, since: now())
        }
        let request = ArchiveTab(
            deviceId: row.deviceID,
            url: row.tab.url,
            title: Self.title(of: row),
            space: row.tab.space
        )
        do {
            let link = try await service.markDone(request)
            if !row.closesOnDone {
                board.markSaved(row, as: link.id)
            }
            failure = nil
        } catch {
            board.reveal(row)
            await handle(error)
        }
    }

    /// Saves the tab and leaves it open; the row says Saved.
    public func save(_ row: TabRow) async {
        guard !row.isSaved else {
            return
        }
        let request = SaveLinkInput(
            url: row.tab.url,
            title: Self.title(of: row),
            deviceId: row.deviceID,
            space: row.tab.space
        )
        do {
            let linkID = try await service.save(request)
            board.markSaved(row, as: linkID)
            failure = nil
        } catch {
            await handle(error)
        }
    }

    static func title(of row: TabRow) -> String? {
        guard let title = row.tab.title, !title.isEmpty else {
            return nil
        }
        return String(title.prefix(maxTitleLength))
    }

    private func handle(_ error: OpenTabsFailure) async {
        failure = error
        if error == .unauthorized {
            await onUnauthorized()
        }
    }
}
