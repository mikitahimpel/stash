import StashAPI

/// What can go wrong when the Inbox or search asks the api, reduced to what a screen does about
/// it: sign out, drop the row, or say that Stash can't be reached.
public enum LinksFailure: Error, Sendable, Equatable {
    /// The token no longer works (revoked, device removed): the app signs out.
    case unauthorized
    /// The link is gone, deleted elsewhere: the row leaves.
    case notFound
    /// No answer: offline, timed out.
    case unreachable
    /// Anything else, with a description for the log.
    case unexpected(String)

    public var message: String {
        switch self {
        case .unauthorized:
            "This iPhone is signed out."
        case .notFound:
            "This link was deleted."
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

    init(_ error: LinksListError) {
        switch error {
        case .unauthorized:
            self = .unauthorized
        case .unexpected(let failure):
            self.init(failure)
        }
    }

    init(_ error: LinksUpdateError) {
        switch error {
        case .unauthorized:
            self = .unauthorized
        case .notFound:
            self = .notFound
        case .unexpected(let failure):
            self.init(failure)
        }
    }

    init(_ error: LinksRemoveError) {
        switch error {
        case .unauthorized:
            self = .unauthorized
        case .notFound:
            self = .notFound
        case .unexpected(let failure):
            self.init(failure)
        }
    }

    init(_ error: SearchError) {
        switch error {
        case .unauthorized:
            self = .unauthorized
        case .unexpected(let failure):
            self.init(failure)
        }
    }
}
