import Foundation
import StashAPI
import Testing
@testable import StashLinks

func link(
    _ number: Int,
    _ status: LinkStatus = .new,
    minutesAgo: Int,
    title: String? = nil
) -> Link {
    let base = Date(timeIntervalSince1970: 1_800_000_000)
    return Link(
        id: LinkID("link-\(number)"),
        url: "https://example.com/\(number)",
        title: title ?? "Link \(number)",
        status: status,
        tags: [],
        createdAt: base.addingTimeInterval(-Double(minutesAgo) * 60)
    )
}

struct LinkFeedTests {
    @Test func aPageKeepsOnlyTheLinksOfTheFeed() {
        var feed = LinkFeed(kind: .inbox)
        let page = LinksPage(items: [link(1, minutesAgo: 1), link(2, .done, minutesAgo: 2)])
        feed.replace(with: page)

        #expect(feed.links.map(\.id.rawValue) == ["link-1"])
        #expect(feed.isLoaded)
        #expect(!feed.hasMore)
    }

    @Test func theNextPageSkipsLinksAlreadyHeld() {
        var feed = LinkFeed(kind: .inbox)
        feed.replace(with: LinksPage(items: [link(1, minutesAgo: 1)], nextCursor: "1"))
        feed.append(LinksPage(items: [link(1, minutesAgo: 1), link(2, minutesAgo: 2)]))

        #expect(feed.links.map(\.id.rawValue) == ["link-1", "link-2"])
        #expect(!feed.hasMore)
    }

    @Test func aChangedLinkReplacesItsRow() {
        var feed = LinkFeed(kind: .inbox)
        feed.replace(with: LinksPage(items: [link(1, minutesAgo: 1), link(2, minutesAgo: 2)]))
        feed.apply(link(2, .seen, minutesAgo: 2, title: "Enriched"))

        #expect(feed.links.map(\.title) == ["Link 1", "Enriched"])
        #expect(feed.links[1].status == .seen)
    }

    @Test func aLinkMarkedDoneLeavesTheInboxAndJoinsDone() {
        var inbox = LinkFeed(kind: .inbox)
        var done = LinkFeed(kind: .done)
        inbox.replace(with: LinksPage(items: [link(1, minutesAgo: 1)]))
        done.replace(with: LinksPage(items: []))

        inbox.apply(link(1, .done, minutesAgo: 1))
        done.apply(link(1, .done, minutesAgo: 1))

        #expect(inbox.links.isEmpty)
        #expect(done.links.map(\.id.rawValue) == ["link-1"])
    }

    @Test func aNewLinkComesInAtItsPlaceByTheTimeItWasSaved() {
        var feed = LinkFeed(kind: .inbox)
        feed.replace(with: LinksPage(items: [link(1, minutesAgo: 1), link(3, minutesAgo: 30)]))
        feed.apply(link(2, minutesAgo: 10))
        feed.apply(link(0, minutesAgo: 0))

        #expect(feed.links.map(\.id.rawValue) == ["link-0", "link-1", "link-2", "link-3"])
    }

    @Test func anOlderLinkWaitsForItsPageWhileMorePagesWait() {
        var feed = LinkFeed(kind: .inbox)
        feed.replace(with: LinksPage(items: [link(1, minutesAgo: 1)], nextCursor: "1"))
        feed.apply(link(9, minutesAgo: 90))

        #expect(feed.links.map(\.id.rawValue) == ["link-1"])
    }

    @Test func anOlderLinkIsAddedAtTheEndOfTheLastPage() {
        var feed = LinkFeed(kind: .inbox)
        feed.replace(with: LinksPage(items: [link(1, minutesAgo: 1)]))
        feed.apply(link(9, minutesAgo: 90))

        #expect(feed.links.map(\.id.rawValue) == ["link-1", "link-9"])
    }

    @Test func aLinkOfAnotherFeedIsNotAdded() {
        var feed = LinkFeed(kind: .new)
        feed.replace(with: LinksPage(items: []))
        feed.apply(link(1, .seen, minutesAgo: 1))

        #expect(feed.links.isEmpty)
    }

    @Test func theDoneActionTogglesAndOpeningOnlyChangesNewLinks() {
        #expect(LinkStatusChange.toggledDone(link(1, .new, minutesAgo: 1)) == .done)
        #expect(LinkStatusChange.toggledDone(link(1, .done, minutesAgo: 1)) == .seen)
        #expect(LinkStatusChange.opened(link(1, .new, minutesAgo: 1)) == .seen)
        #expect(LinkStatusChange.opened(link(1, .seen, minutesAgo: 1)) == nil)
    }
}
