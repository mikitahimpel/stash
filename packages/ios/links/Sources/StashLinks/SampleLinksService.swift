import Foundation
import StashAPI

/// A `LinksService` that keeps its links in memory: for tests, SwiftUI previews and the app's
/// demo launch (screenshots without an account). Every value in it is invented.
public actor SampleLinksService: LinksService {
    private var links: [Link]
    private let pageSize: Int
    /// What a test wants the next calls to fail with, if anything.
    private var failure: LinksFailure?
    public private(set) var statusChanges: [(LinkID, LinkStatusInput)] = []
    public private(set) var changedSinceAsked: [Date] = []

    public init(links: [Link] = SampleLinksService.links, pageSize: Int = 30) {
        self.links = links.sorted { $0.createdAt > $1.createdAt }
        self.pageSize = pageSize
    }

    public func fail(with failure: LinksFailure?) {
        self.failure = failure
    }

    public func feedPage(_ feed: FeedKind, cursor: String?) async throws(LinksFailure)
        -> LinksPage
    {
        try check()
        let matching = links.filter { feed.shows($0.status) }
        return page(of: matching, after: cursor)
    }

    public func changedPage(since date: Date, cursor: String?) async throws(LinksFailure)
        -> LinksPage
    {
        try check()
        changedSinceAsked.append(date)
        let matching = links.filter { ($0.updatedAt ?? $0.createdAt) >= date }
        return page(of: matching, after: cursor)
    }

    public func setStatus(_ status: LinkStatusInput, of id: LinkID) async throws(LinksFailure)
        -> Link
    {
        try check()
        guard let index = links.firstIndex(where: { $0.id == id }) else {
            throw .notFound
        }
        statusChanges.append((id, status))
        // The api maps an old client's `archived` to `done`.
        links[index].status = LinkStatus(rawValue: status.rawValue) ?? .done
        links[index].updatedAt = Date()
        return links[index]
    }

    public func remove(_ id: LinkID) async throws(LinksFailure) {
        try check()
        guard links.contains(where: { $0.id == id }) else {
            throw .notFound
        }
        links.removeAll { $0.id == id }
    }

    public func search(_ text: String) async throws(LinksFailure) -> [Link] {
        try check()
        return links.filter { link in
            let fields = [link.title, link.summary, link.url].compactMap { $0 }
            let haystack = fields.joined(separator: " ")
            return haystack.localizedStandardContains(text)
        }
    }

    private func check() throws(LinksFailure) {
        if let failure {
            throw failure
        }
    }

    /// A page of `matching` after `cursor`, where a cursor is the index of the page's first link.
    private func page(of matching: [Link], after cursor: String?) -> LinksPage {
        let start = cursor.flatMap(Int.init) ?? 0
        let end = min(start + pageSize, matching.count)
        let items = start < end ? Array(matching[start..<end]) : []
        let next = end < matching.count ? String(end) : nil
        return LinksPage(items: items, nextCursor: next)
    }
}

extension SampleLinksService {
    /// The links' times count back from the first use, so a screenshot reads "12 min ago" on any
    /// day.
    public static let now = Date()

    /// Invented links of every type and status.
    public static let links: [Link] = [
        sample(
            1, "https://example.com/essays/slow-software",
            "In praise of slow software",
            "Why tools that take a moment to think often age better than the ones that rush.",
            .article, .new, minutesAgo: 12, tags: ["software", "essays"]
        ),
        sample(
            2, "https://video.example.org/watch/garden-cities",
            "Garden cities, a hundred years on",
            "A walk through three planned towns and what their streets got right.",
            .video, .new, minutesAgo: 95, tags: ["cities"]
        ),
        sample(
            3, "https://code.example.net/tools/tidy-tabs",
            "tidy-tabs: close what you finished",
            "A small command-line tool that groups open tabs by site and age.",
            .repo, .seen, minutesAgo: 60 * 5, tags: ["tools"]
        ),
        sample(
            4, "https://example.com/notes/sourdough-schedule",
            "A sourdough schedule for people with jobs",
            "Feed at night, shape in the morning, bake after work.",
            .article, .seen, minutesAgo: 60 * 26, tags: ["cooking"]
        ),
        sample(
            5, "https://app.example.org/",
            "Plain Calendar",
            "A calendar that shows the week as text.",
            .tool, .new, minutesAgo: 60 * 50, tags: []
        ),
        sample(
            6, "https://example.net/longreads/lighthouse-keepers",
            "The last lighthouse keepers",
            "Letters from the people who kept the lights on before automation.",
            .article, .done, minutesAgo: 60 * 24 * 4, tags: ["history"]
        ),
    ]

    static func sample(
        _ number: Int,
        _ url: String,
        _ title: String,
        _ summary: String,
        _ type: LinkType,
        _ status: LinkStatus,
        minutesAgo: Int,
        tags: [String]
    ) -> Link {
        let created = now.addingTimeInterval(-Double(minutesAgo) * 60)
        return Link(
            id: LinkID("link-\(number)"),
            url: url,
            title: title,
            status: status,
            type: type,
            summary: summary,
            tags: tags,
            createdAt: created,
            updatedAt: created
        )
    }
}
