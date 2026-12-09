import Foundation
import StashAPI

/// What can go wrong when Open now asks the api, reduced to what the screen does about it.
public enum OpenTabsFailure: Error, Sendable, Equatable {
    /// The token no longer works: the app signs out.
    case unauthorized
    /// The device or the tab is gone already: the row leaves.
    case notFound
    case rateLimited
    /// No answer: offline, timed out.
    case unreachable
    case unexpected(String)

    public var message: String {
        switch self {
        case .unauthorized:
            "This iPhone is signed out."
        case .notFound:
            "That tab is gone already."
        case .rateLimited:
            "Too many requests. Wait a moment and try again."
        case .unreachable:
            "SeeLater can't be reached. Check the connection and try again."
        case .unexpected:
            "Something went wrong. Try again."
        }
    }

    init(_ failure: StashFailure) {
        switch failure {
        case .transport:
            self = .unreachable
        default:
            self = .unexpected(String(describing: failure))
        }
    }
}

/// What Open now asks of the api. `StashOpenTabsService` is the live one; tests, previews and the
/// app's demo launch use `SampleOpenTabsService`.
public protocol OpenTabsService: Sendable {
    /// Every device with its latest tabs and which of them are saved (`GET /tabs`).
    func all() async throws(OpenTabsFailure) -> AllTabs
    /// Saves the tab as a done link and, when its device lets Stash control its browser, closes
    /// it there (`POST /tabs/archive`).
    func markDone(_ tab: ArchiveTab) async throws(OpenTabsFailure) -> Link
    /// Saves the tab and leaves it open (`POST /links`).
    func save(_ tab: SaveLinkInput) async throws(OpenTabsFailure) -> LinkID
}

/// `OpenTabsService` over the generated client.
public struct StashOpenTabsService: OpenTabsService {
    let client: StashClient

    public init(client: StashClient) {
        self.client = client
    }

    public func all() async throws(OpenTabsFailure) -> AllTabs {
        do {
            return try await client.tabs.list()
        } catch {
            switch error {
            case .unauthorized:
                throw .unauthorized
            case .unexpected(let failure):
                throw OpenTabsFailure(failure)
            }
        }
    }

    public func markDone(_ tab: ArchiveTab) async throws(OpenTabsFailure) -> Link {
        do {
            return try await client.tabs.archive(tab).link
        } catch {
            switch error {
            case .unauthorized:
                throw .unauthorized
            case .notFound:
                throw .notFound
            case .rateLimited:
                throw .rateLimited
            case .unexpected(let failure):
                throw OpenTabsFailure(failure)
            }
        }
    }

    public func save(_ tab: SaveLinkInput) async throws(OpenTabsFailure) -> LinkID {
        do {
            return try await client.links.save(tab).id
        } catch {
            switch error {
            case .unauthorized:
                throw .unauthorized
            case .rateLimited:
                throw .rateLimited
            case .unexpected(let failure):
                throw OpenTabsFailure(failure)
            }
        }
    }
}
