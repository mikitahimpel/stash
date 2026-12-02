import StashAPI

/// The status changes a person makes on iPhone, as on the web (#193). A link is `new` until it is
/// opened, which makes it `seen` by itself; there is no button for that. The one action is Done,
/// which takes the link out of the Inbox; on a done link the same action brings it back as `seen`.
public enum LinkStatusChange {
    /// The status Done moves `link` to: `done`, or back to `seen` when it is done already.
    public static func toggledDone(_ link: Link) -> LinkStatus {
        link.status == .done ? .seen : .done
    }

    /// The status opening `link` moves it to: a `new` link becomes `seen`, any other stays.
    public static func opened(_ link: Link) -> LinkStatus? {
        link.status == .new ? .seen : nil
    }

    /// The same status as the api's input type.
    static func input(_ status: LinkStatus) -> LinkStatusInput {
        switch status {
        case .new:
            .new
        case .seen:
            .seen
        case .done:
            .done
        }
    }
}
