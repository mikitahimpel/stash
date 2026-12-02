import Foundation
import Observation
import StashAPI

/// The state of the Inbox and of search, and what a person does to a link from either. Both
/// screens read this one model, so a link marked done in search leaves the Inbox too, and a
/// change from the live stream reaches both.
@MainActor
@Observable
public final class LinksModel {
    public private(set) var feed = LinkFeed(kind: .inbox)
    public private(set) var isLoading = false
    public private(set) var isLoadingMore = false
    /// The last thing that failed in the feed or in an action on a link, for a line over the
    /// list. Cleared by the next success.
    public private(set) var failure: LinksFailure?
    /// The next page failed to load: the list offers Try again where the page would be.
    public private(set) var loadMoreFailed = false

    /// What search asks for; the search field binds to it.
    public var query = ""
    /// The hits of the last finished search, best first; `nil` before any search.
    public private(set) var searchResults: [Link]?
    public private(set) var isSearching = false
    /// The last search failed; kept apart from `failure` so neither screen shows the other's.
    public private(set) var searchFailure: LinksFailure?

    @ObservationIgnored private let service: any LinksService
    @ObservationIgnored private let onUnauthorized: @MainActor () async -> Void

    public init(
        service: any LinksService,
        onUnauthorized: @escaping @MainActor () async -> Void = {}
    ) {
        self.service = service
        self.onUnauthorized = onUnauthorized
    }

    // MARK: Feed

    /// Switches to `kind` and loads its first page.
    public func show(_ kind: FeedKind) async {
        guard kind != feed.kind else {
            return
        }
        feed = LinkFeed(kind: kind)
        await reload()
    }

    /// Loads the first page of the current feed again (pull to refresh, the app coming back).
    public func reload() async {
        let kind = feed.kind
        isLoading = true
        defer { isLoading = false }
        do {
            let page = try await service.feedPage(kind, cursor: nil)
            // The person may have switched feeds while this page was on its way.
            guard feed.kind == kind else {
                return
            }
            feed.replace(with: page)
            loadMoreFailed = false
            failure = nil
        } catch {
            await handle(error)
        }
    }

    /// Loads the next page, once, when the last row comes on screen.
    public func loadMore() async {
        guard let cursor = feed.nextCursor, !isLoadingMore, !isLoading else {
            return
        }
        let kind = feed.kind
        isLoadingMore = true
        defer { isLoadingMore = false }
        do {
            let page = try await service.feedPage(kind, cursor: cursor)
            guard feed.kind == kind, feed.nextCursor == cursor else {
                return
            }
            feed.append(page)
            loadMoreFailed = false
            failure = nil
        } catch {
            loadMoreFailed = true
            await handle(error)
        }
    }

    // MARK: Actions

    /// Done, or Not done on a done link. The row moves at once and comes back if the api says no.
    public func toggleDone(_ link: Link) async {
        await setStatus(LinkStatusChange.toggledDone(link), of: link)
    }

    /// The person opened `link`: a new link becomes seen.
    public func markOpened(_ link: Link) async {
        guard let status = LinkStatusChange.opened(link) else {
            return
        }
        await setStatus(status, of: link)
    }

    public func delete(_ link: Link) async {
        applyDeleted(link.id)
        do {
            try await service.remove(link.id)
            failure = nil
        } catch {
            if error == .notFound {
                return
            }
            apply(link)
            await handle(error)
        }
    }

    private func setStatus(_ status: LinkStatus, of link: Link) async {
        var changed = link
        changed.status = status
        apply(changed)
        do {
            let saved = try await service.setStatus(LinkStatusChange.input(status), of: link.id)
            apply(saved)
            failure = nil
        } catch {
            if error == .notFound {
                applyDeleted(link.id)
                return
            }
            apply(link)
            await handle(error)
        }
    }

    // MARK: Search

    /// Runs the search for the current `query`. An empty query clears the results.
    public func search() async {
        let text = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else {
            searchResults = nil
            searchFailure = nil
            return
        }
        isSearching = true
        defer { isSearching = false }
        do {
            let hits = try await service.search(text)
            // A newer query replaces this one; its own search shows its hits.
            guard query.trimmingCharacters(in: .whitespacesAndNewlines) == text else {
                return
            }
            searchResults = hits
            searchFailure = nil
        } catch {
            searchFailure = error
            if error == .unauthorized {
                await onUnauthorized()
            }
        }
    }

    // MARK: Changes from elsewhere

    /// A link that changed: on this iPhone, on another device (the live stream) or found by the
    /// catch-up after a gap.
    public func apply(_ link: Link) {
        feed.apply(link)
        guard var results = searchResults else {
            return
        }
        if let index = results.firstIndex(where: { $0.id == link.id }) {
            results[index] = link
            searchResults = results
        }
    }

    public func applyDeleted(_ id: LinkID) {
        feed.remove(id)
        searchResults?.removeAll { $0.id == id }
    }

    /// The link events of the live stream; the others are for Open now.
    public func apply(_ event: LinkEvent) {
        switch event {
        case .linkUpdated(let update):
            apply(update.link)
        case .linkDeleted(let deletion):
            applyDeleted(deletion.id)
        case .tabsUpdated, .deviceUpdated, .streamReady:
            break
        }
    }

    private func handle(_ error: LinksFailure) async {
        failure = error
        if error == .unauthorized {
            await onUnauthorized()
        }
    }
}
