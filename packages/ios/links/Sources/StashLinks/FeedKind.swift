import StashAPI

/// Which links the list shows, as on the web: the Inbox is every link that is not done (`new`
/// and `seen`), `new` only the unopened ones, `done` the finished ones. Each is newest first.
public enum FeedKind: String, CaseIterable, Identifiable, Sendable {
    case inbox
    case new
    case done

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .inbox:
            "Inbox"
        case .new:
            "New"
        case .done:
            "Done"
        }
    }

    public var systemImage: String {
        switch self {
        case .inbox:
            "tray"
        case .new:
            "circlebadge"
        case .done:
            "checkmark.circle"
        }
    }

    /// Whether a link with `status` belongs in this feed. A link that changes status while the
    /// list is open (marked done here or elsewhere, opened on another device) leaves it at once.
    public func shows(_ status: LinkStatus) -> Bool {
        switch self {
        case .inbox:
            status != .done
        case .new:
            status == .new
        case .done:
            status == .done
        }
    }

    /// The `status` filter of `GET /links` for this feed; the Inbox filters on `done` instead.
    var statusFilter: LinkStatusInput? {
        switch self {
        case .inbox:
            nil
        case .new:
            .new
        case .done:
            .done
        }
    }

    /// The `done` filter of `GET /links`: only the Inbox uses it.
    var doneFilter: Bool? {
        self == .inbox ? false : nil
    }
}
