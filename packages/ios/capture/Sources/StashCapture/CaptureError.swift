import Foundation

public enum CaptureError: Error, Equatable, Sendable, LocalizedError {
    /// Only http and https links can be saved.
    case notAWebLink
    /// The queue's folder or file could not be written.
    case storage(String)

    public var errorDescription: String? {
        switch self {
        case .notAWebLink:
            "Only web links can be saved to SeeLater."
        case .storage:
            "This iPhone couldn't keep the link. Try again."
        }
    }
}
