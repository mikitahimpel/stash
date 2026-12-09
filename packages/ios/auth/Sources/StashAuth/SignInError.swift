import Foundation

/// Why signing in did not finish, in words for the sign-in screen.
public enum SignInError: Error, Equatable, Sendable {
    case cancelled
    /// The passkey is not one of this Stash's, or its account cannot sign in.
    case notAllowed
    case rateLimited
    case offline
    /// The device token could not be stored (the build lacks the Keychain group).
    case keychain
    case unexpected(String)

    public var message: String {
        switch self {
        case .cancelled:
            "Sign-in was cancelled."
        case .notAllowed:
            "This passkey can't sign in to SeeLater. Use the passkey you made on the web."
        case .rateLimited:
            "Too many tries. Wait a minute and try again."
        case .offline:
            "SeeLater can't be reached. Check the connection and try again."
        case .keychain:
            "Signed in, but this iPhone couldn't keep the key. Try again."
        case .unexpected(let detail):
            "Something went wrong: \(detail)"
        }
    }
}
