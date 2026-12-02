import Foundation
import StashAPI
import Synchronization
import Testing
@testable import StashLinks

/// Hands out one scripted stream per connection: each script is the events of one connection,
/// which then drops. Past the scripts, a connection stays open and says so through `parked`.
final class ScriptedEvents: Sendable {
    private let scripts: Mutex<[[LinkEvent]]>
    let parked: AsyncStream<Void>
    private let parkedContinuation: AsyncStream<Void>.Continuation

    init(_ scripts: [[LinkEvent]]) {
        self.scripts = Mutex(scripts)
        let signal = AsyncStream<Void>.makeStream()
        parked = signal.stream
        parkedContinuation = signal.continuation
    }

    func connect() -> AsyncThrowingStream<LinkEvent, any Error> {
        let script = scripts.withLock { scripts in
            scripts.isEmpty ? nil : scripts.removeFirst()
        }
        guard let script else {
            parkedContinuation.yield()
            return AsyncThrowingStream { _ in }
        }
        return AsyncThrowingStream { continuation in
            for event in script {
                continuation.yield(event)
            }
            continuation.finish(throwing: URLError(.networkConnectionLost))
        }
    }
}

/// What a run delivered, in order.
@MainActor
final class Deliveries {
    var changes: [String] = []

    func record(_ change: LiveChange) {
        switch change {
        case .event(let event):
            changes.append("event \(Self.name(event))")
        case .reconnected:
            changes.append("reconnected")
        case .caughtUp(let links):
            changes.append("caughtUp \(links.map(\.id.rawValue).joined(separator: ","))")
        }
    }

    static func name(_ event: LinkEvent) -> String {
        switch event {
        case .streamReady:
            "stream.ready"
        case .linkUpdated(let update):
            "link.updated \(update.link.id.rawValue)"
        case .linkDeleted:
            "link.deleted"
        case .tabsUpdated:
            "tabs.updated"
        case .deviceUpdated:
            "device.updated"
        }
    }
}

@MainActor
struct LiveUpdatesTests {
    static let instant = LiveUpdates.Timings(reconnectFirst: .zero, reconnectMax: .zero)
    let start = Date(timeIntervalSince1970: 1_800_000_000)

    @Test func aStreamThatOpensAgainCatchesUpFromTheLastEventLessTheOverlap() async {
        let lastEvent = start.addingTimeInterval(60)
        var changed = link(7, minutesAgo: 0)
        changed.updatedAt = lastEvent.addingTimeInterval(30)
        let service = SampleLinksService(links: [changed])
        let scripted = ScriptedEvents([
            [
                .streamReady(StreamReady(at: start)),
                .linkUpdated(LinkUpdated(at: lastEvent, link: link(1, minutesAgo: 1))),
            ],
            [.streamReady(StreamReady(at: lastEvent.addingTimeInterval(120)))],
        ])
        let live = LiveUpdates(
            events: { scripted.connect() },
            service: service,
            timings: Self.instant
        )
        let deliveries = Deliveries()

        let run = Task { await live.run { deliveries.record($0) } }
        for await _ in scripted.parked {
            break
        }
        run.cancel()
        await run.value

        #expect(deliveries.changes == [
            "event stream.ready",
            "event link.updated link-1",
            "event stream.ready",
            "reconnected",
            "caughtUp link-7",
        ])
        let asked = await service.changedSinceAsked
        #expect(asked == [lastEvent.addingTimeInterval(-LiveUpdates.catchUpOverlap)])
    }

    @Test func theFirstStreamOfALaunchDoesNotCatchUp() async {
        let service = SampleLinksService(links: [])
        let scripted = ScriptedEvents([[.streamReady(StreamReady(at: start))]])
        let live = LiveUpdates(
            events: { scripted.connect() },
            service: service,
            timings: Self.instant
        )
        let deliveries = Deliveries()

        let run = Task { await live.run { deliveries.record($0) } }
        for await _ in scripted.parked {
            break
        }
        run.cancel()
        await run.value

        #expect(deliveries.changes == ["event stream.ready"])
        #expect(await service.changedSinceAsked.isEmpty)
        #expect(live.lastEventAt == start)
    }

    @Test func aCatchUpReadsAFewPagesAtMost() async {
        let many = (0..<20).map { number in
            var changed = link(number, minutesAgo: number)
            changed.updatedAt = start
            return changed
        }
        let service = SampleLinksService(links: many, pageSize: 2)
        let live = LiveUpdates(
            events: { AsyncThrowingStream { _ in } },
            service: service,
            timings: Self.instant
        )

        let changed = await live.catchUp(from: start)

        #expect(changed.count == 2 * LiveUpdates.catchUpMaxPages)
    }
}
