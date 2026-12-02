import Foundation
import StashAPI

/// What the live stream tells the screens.
public enum LiveChange: Sendable {
    /// An event of the stream, for links and for Open now alike.
    case event(LinkEvent)
    /// The stream opened again after a gap. Readers without a catch-up by time (Open now) ask
    /// again; the links are caught up right after (`caughtUp`).
    case reconnected
    /// The links that changed during the gap.
    case caughtUp([Link])
}

/// The live stream `GET /events` while the app is in the foreground, with the web app's rules:
///
/// - The stream replays nothing. Each time it opens again (after a drop, or when the app comes
///   back to the foreground), the links changed since the last event seen are asked for with
///   `GET /links?updatedSince=`, by the server's clock, a few pages at most.
/// - A stream that drops is opened again after 1 s, 2 s, 4 s … up to 30 s.
///
/// The app runs `run(deliver:)` in a task that lives while its scene is active; cancelling that
/// task closes the socket. The time of the last event outlives the task, so the next run catches
/// up on what happened in the background.
@MainActor
public final class LiveUpdates {
    public struct Timings: Sendable {
        public var reconnectFirst: Duration
        public var reconnectMax: Duration

        public init(reconnectFirst: Duration, reconnectMax: Duration) {
            self.reconnectFirst = reconnectFirst
            self.reconnectMax = reconnectMax
        }

        /// The web app's waits.
        public static let standard = Timings(
            reconnectFirst: .seconds(1),
            reconnectMax: .seconds(30)
        )
    }

    /// The most pages one catch-up reads. Past that, pull to refresh brings the rest.
    public static let catchUpMaxPages = 5
    /// How far before the last event seen a catch-up asks from, in seconds. An event carries the
    /// time the api published it, a little after the write was committed (`updatedAt`); a write
    /// committed just before the last event but published after the stream dropped would be
    /// missed without it.
    public static let catchUpOverlap: TimeInterval = 5

    private let events: @Sendable () -> AsyncThrowingStream<LinkEvent, any Error>
    private let service: any LinksService
    private let timings: Timings
    /// The server's time of the last event seen, by any run.
    public private(set) var lastEventAt: Date?

    public init(
        events: @escaping @Sendable () -> AsyncThrowingStream<LinkEvent, any Error>,
        service: any LinksService,
        timings: Timings = .standard
    ) {
        self.events = events
        self.service = service
        self.timings = timings
    }

    /// The stream of `client`, the usual source of events.
    public convenience init(client: StashClient, service: any LinksService) {
        self.init(events: { client.events() }, service: service)
    }

    /// Holds the stream open and hands every change to `deliver` until the task is cancelled.
    public func run(deliver: @MainActor (LiveChange) -> Void) async {
        var wait = timings.reconnectFirst
        while !Task.isCancelled {
            do {
                for try await event in events() {
                    let opened = await receive(event, deliver: deliver)
                    if opened {
                        wait = timings.reconnectFirst
                    }
                }
            } catch {
                // A dropped stream is opened again below; what it missed is caught up then.
            }
            guard !Task.isCancelled else {
                return
            }
            try? await Task.sleep(for: wait)
            wait = min(wait * 2, timings.reconnectMax)
        }
    }

    /// Hands `event` on, and after a `stream.ready` that ends a gap, the catch-up. Answers
    /// whether the event opened the stream.
    private func receive(
        _ event: LinkEvent,
        deliver: @MainActor (LiveChange) -> Void
    ) async -> Bool {
        let previous = lastEventAt
        lastEventAt = event.at
        deliver(.event(event))
        guard case .streamReady = event else {
            return false
        }
        guard let previous else {
            return true
        }
        deliver(.reconnected)
        let changed = await catchUp(from: previous)
        if !changed.isEmpty {
            deliver(.caughtUp(changed))
        }
        return true
    }

    /// The links changed since `date`, less the overlap. A failure ends the catch-up early and
    /// leaves the rows as they are.
    func catchUp(from date: Date) async -> [Link] {
        let since = date.addingTimeInterval(-Self.catchUpOverlap)
        var changed: [Link] = []
        var cursor: String?
        for _ in 0..<Self.catchUpMaxPages {
            guard let page = try? await service.changedPage(since: since, cursor: cursor) else {
                break
            }
            changed.append(contentsOf: page.items)
            guard let next = page.nextCursor else {
                break
            }
            cursor = next
        }
        return changed
    }
}

extension LinkEvent {
    /// When the api published the event, by the server's clock.
    public var at: Date {
        switch self {
        case .linkUpdated(let event):
            event.at
        case .linkDeleted(let event):
            event.at
        case .tabsUpdated(let event):
            event.at
        case .deviceUpdated(let event):
            event.at
        case .streamReady(let event):
            event.at
        }
    }
}
