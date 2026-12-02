import Foundation
import StashAPI

/// What the Inbox, search and the live catch-up ask of the api. `StashLinksService` is the live
/// one; tests, SwiftUI previews and the app's demo launch use `SampleLinksService`.
public protocol LinksService: Sendable {
    /// One page of `feed`, newest first, after `cursor`.
    func feedPage(_ feed: FeedKind, cursor: String?) async throws(LinksFailure) -> LinksPage
    /// One page of the links changed since `date` (`updatedAt`), after `cursor`.
    func changedPage(since date: Date, cursor: String?) async throws(LinksFailure) -> LinksPage
    func setStatus(_ status: LinkStatusInput, of id: LinkID) async throws(LinksFailure) -> Link
    func remove(_ id: LinkID) async throws(LinksFailure)
    func search(_ text: String) async throws(LinksFailure) -> [Link]
}

/// `LinksService` over the generated client.
public struct StashLinksService: LinksService {
    /// The api's largest page (`maxPageSize` in the links contract).
    public static let maxPageSize = 100
    /// A screen and a half of rows: enough to scroll before the next page is asked for.
    static let feedPageSize = 30

    let client: StashClient

    public init(client: StashClient) {
        self.client = client
    }

    public func feedPage(_ feed: FeedKind, cursor: String?) async throws(LinksFailure)
        -> LinksPage
    {
        do {
            return try await client.links.list(
                status: feed.statusFilter,
                done: feed.doneFilter,
                cursor: cursor,
                limit: Self.feedPageSize,
                sort: .recent
            )
        } catch {
            throw LinksFailure(error)
        }
    }

    public func changedPage(since date: Date, cursor: String?) async throws(LinksFailure)
        -> LinksPage
    {
        do {
            return try await client.links.list(
                updatedSince: date,
                cursor: cursor,
                limit: Self.maxPageSize
            )
        } catch {
            throw LinksFailure(error)
        }
    }

    public func setStatus(_ status: LinkStatusInput, of id: LinkID) async throws(LinksFailure)
        -> Link
    {
        do {
            return try await client.links.update(id: id, LinkPatch(status: status))
        } catch {
            throw LinksFailure(error)
        }
    }

    public func remove(_ id: LinkID) async throws(LinksFailure) {
        do {
            try await client.links.remove(id: id)
        } catch {
            throw LinksFailure(error)
        }
    }

    public func search(_ text: String) async throws(LinksFailure) -> [Link] {
        do {
            let results = try await client.search(q: text)
            return results.hits.map(\.link)
        } catch {
            throw LinksFailure(error)
        }
    }
}
