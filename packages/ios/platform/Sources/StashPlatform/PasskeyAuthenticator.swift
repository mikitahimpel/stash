import AuthenticationServices
import Foundation
import SwiftUI

/// What the authenticator signed for a passkey sign-in, as raw bytes.
public struct PasskeyAssertion: Sendable, Equatable {
    public let credentialID: Data
    public let clientDataJSON: Data
    public let authenticatorData: Data
    public let signature: Data
    public let userID: Data?

    public init(
        credentialID: Data,
        clientDataJSON: Data,
        authenticatorData: Data,
        signature: Data,
        userID: Data?
    ) {
        self.credentialID = credentialID
        self.clientDataJSON = clientDataJSON
        self.authenticatorData = authenticatorData
        self.signature = signature
        self.userID = userID
    }
}

public enum PasskeyError: Error, Equatable, Sendable {
    /// The person closed the sheet.
    case cancelled
    /// The system answered with something other than a passkey assertion, or failed.
    case failed(String)
}

/// Asks the person for a passkey of the relying party and signs the challenge with it.
public protocol PasskeyAuthenticating: Sendable {
    @MainActor
    func assertion(relyingPartyID: String, challenge: Data) async throws(PasskeyError)
        -> PasskeyAssertion
}

/// Passkeys through the system sheet, via SwiftUI's `AuthorizationController` (read it from
/// `@Environment(\.authorizationController)` in the view that signs in). The relying party must
/// list this app in its apple-app-site-association (`webcredentials`), and the app must have the
/// `webcredentials:<host>` associated domain.
@MainActor
public struct SystemPasskeyAuthenticator: PasskeyAuthenticating {
    let controller: AuthorizationController

    public init(controller: AuthorizationController) {
        self.controller = controller
    }

    public func assertion(relyingPartyID: String, challenge: Data) async throws(PasskeyError)
        -> PasskeyAssertion
    {
        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: relyingPartyID
        )
        let request = provider.createCredentialAssertionRequest(challenge: challenge)
        // The api requires user verification (Face ID, Touch ID or the passcode).
        request.userVerificationPreference = .required
        let result: ASAuthorizationResult
        do {
            result = try await controller.performRequest(request)
        } catch let error as ASAuthorizationError where error.code == .canceled {
            throw .cancelled
        } catch {
            throw .failed(error.localizedDescription)
        }
        guard case .passkeyAssertion(let assertion) = result else {
            throw .failed("The system did not answer with a passkey.")
        }
        return PasskeyAssertion(
            credentialID: assertion.credentialID,
            clientDataJSON: assertion.rawClientDataJSON,
            authenticatorData: assertion.rawAuthenticatorData,
            signature: assertion.signature,
            userID: assertion.userID
        )
    }
}
