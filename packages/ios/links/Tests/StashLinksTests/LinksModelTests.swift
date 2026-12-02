import Foundation
import StashAPI
import Testing
@testable import StashLinks

/// Counts how often a model asked the app to sign out.
@MainActor
final class SignOutSpy {
    var calls = 0
}

@MainActor
struct LinksModelTests {
    let links = [
        link(1, .new, minutesAgo: 1, title: "Slow software"),
        link(2, .seen, minutesAgo: 2, title: "Garden cities"),
        link(3, .done, minutesAgo: 3, title: "Lighthouse keepers"),
    ]

    @Test func theInboxLoadsTheLinksThatAreNotDone() async {
        let model = LinksModel(service: SampleLinksService(links: links))
        await model.reload()

        #expect(model.feed.links.map(\.id.rawValue) == ["link-1", "link-2"])
        #expect(model.failure == nil)
    }

    @Test func switchingFeedsLoadsTheOtherFeed() async {
        let model = LinksModel(service: SampleLinksService(links: links))
        await model.reload()
        await model.show(.done)

        #expect(model.feed.kind == .done)
        #expect(model.feed.links.map(\.id.rawValue) == ["link-3"])
    }

    @Test func pagesLoadOneAfterTheOther() async {
        let model = LinksModel(service: SampleLinksService(links: links, pageSize: 1))
        await model.reload()
        #expect(model.feed.links.count == 1)
        #expect(model.feed.hasMore)

        await model.loadMore()

        #expect(model.feed.links.map(\.id.rawValue) == ["link-1", "link-2"])
    }

    @Test func aFailedNextPageOffersTryAgainAndARetryLoadsIt() async {
        let service = SampleLinksService(links: links, pageSize: 1)
        let model = LinksModel(service: service)
        await model.reload()
        await service.fail(with: .unreachable)

        await model.loadMore()
        #expect(model.loadMoreFailed)
        #expect(model.feed.links.count == 1)

        await service.fail(with: nil)
        await model.loadMore()

        #expect(!model.loadMoreFailed)
        #expect(model.feed.links.map(\.id.rawValue) == ["link-1", "link-2"])
    }

    @Test func aFailedSearchDoesNotShowOverTheInboxAndTheOtherWayRound() async {
        let service = SampleLinksService(links: links)
        let model = LinksModel(service: service)
        await model.reload()
        await service.fail(with: .unreachable)

        model.query = "garden"
        await model.search()
        #expect(model.searchFailure == .unreachable)
        #expect(model.failure == nil)

        await model.reload()
        #expect(model.failure == .unreachable)
        await service.fail(with: nil)
        await model.search()
        #expect(model.searchFailure == nil)
        #expect(model.failure == .unreachable)
    }

    @Test func doneTakesTheLinkOutOfTheInboxAndTellsTheApi() async {
        let service = SampleLinksService(links: links)
        let model = LinksModel(service: service)
        await model.reload()

        await model.toggleDone(model.feed.links[0])

        #expect(model.feed.links.map(\.id.rawValue) == ["link-2"])
        let changes = await service.statusChanges
        #expect(changes.map { $0.0.rawValue } == ["link-1"])
        #expect(changes.map { $0.1 } == [.done])
    }

    @Test func aFailedDoneBringsTheRowBack() async {
        let service = SampleLinksService(links: links)
        let model = LinksModel(service: service)
        await model.reload()
        await service.fail(with: .unreachable)

        await model.toggleDone(model.feed.links[0])

        #expect(model.feed.links.map(\.id.rawValue) == ["link-1", "link-2"])
        #expect(model.failure == .unreachable)
    }

    @Test func openingANewLinkMakesItSeenAndKeepsItInTheInbox() async {
        let service = SampleLinksService(links: links)
        let model = LinksModel(service: service)
        await model.reload()

        await model.markOpened(model.feed.links[0])
        await model.markOpened(model.feed.links[1])

        #expect(model.feed.links.map(\.status) == [.seen, .seen])
        let changes = await service.statusChanges
        #expect(changes.map { $0.1 } == [.seen])
    }

    @Test func deleteRemovesTheRow() async {
        let model = LinksModel(service: SampleLinksService(links: links))
        await model.reload()

        await model.delete(model.feed.links[1])

        #expect(model.feed.links.map(\.id.rawValue) == ["link-1"])
    }

    @Test func aRevokedTokenSignsOut() async {
        let service = SampleLinksService(links: links)
        await service.fail(with: .unauthorized)
        let signOut = SignOutSpy()
        let model = LinksModel(service: service, onUnauthorized: { signOut.calls += 1 })

        await model.reload()

        #expect(signOut.calls == 1)
        #expect(model.failure == .unauthorized)
    }

    @Test func searchFindsDoneLinksTooAndAnEmptyQueryClears() async {
        let model = LinksModel(service: SampleLinksService(links: links))
        model.query = "lighthouse"
        await model.search()
        #expect(model.searchResults?.map(\.id.rawValue) == ["link-3"])

        model.query = "  "
        await model.search()
        #expect(model.searchResults == nil)
    }

    @Test func aChangeFromTheStreamReachesTheInboxAndTheSearchResults() async {
        let model = LinksModel(service: SampleLinksService(links: links))
        await model.reload()
        model.query = "slow"
        await model.search()

        let done = link(1, .done, minutesAgo: 1, title: "Slow software")
        model.apply(.linkUpdated(LinkUpdated(at: Date(), link: done)))

        #expect(model.feed.links.map(\.id.rawValue) == ["link-2"])
        #expect(model.searchResults?.first?.status == .done)

        model.apply(.linkDeleted(LinkDeleted(at: Date(), id: LinkID("link-1"))))
        #expect(model.searchResults?.isEmpty == true)
    }
}
