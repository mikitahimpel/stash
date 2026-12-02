import Foundation
import StashAPI
import StashPlatform

/// The two WebAuthn JSON shapes the api speaks (`@simplewebauthn/server`'s), and the native
/// bytes on the other side.
enum PasskeyJSON {
    /// What the app needs from `PublicKeyCredentialRequestOptionsJSON`.
    struct RequestOptions: Equatable {
        let challenge: Data
        let relyingPartyID: String?
    }

    /// Reads the challenge and the RP id out of the options `POST /auth/passkey/options` sent.
    static func requestOptions(from options: JSONValue) -> RequestOptions? {
        guard case .object(let fields) = options,
            case .string(let challengeText)? = fields["challenge"],
            let challenge = Base64URL.decode(challengeText)
        else {
            return nil
        }
        var relyingPartyID: String?
        if case .string(let id)? = fields["rpId"] {
            relyingPartyID = id
        }
        return RequestOptions(challenge: challenge, relyingPartyID: relyingPartyID)
    }

    /// The assertion as `AuthenticationResponseJSON`, which `POST /auth/passkey/sign-in` checks.
    static func credential(from assertion: PasskeyAssertion) -> PasskeyCredential {
        let id = Base64URL.encode(assertion.credentialID)
        var response: [String: JSONValue] = [
            "clientDataJSON": .string(Base64URL.encode(assertion.clientDataJSON)),
            "authenticatorData": .string(Base64URL.encode(assertion.authenticatorData)),
            "signature": .string(Base64URL.encode(assertion.signature)),
        ]
        if let userID = assertion.userID {
            response["userHandle"] = .string(Base64URL.encode(userID))
        }
        return PasskeyCredential(
            id: id,
            rawId: id,
            type: .publicKey,
            response: .object(response),
            clientExtensionResults: .object([:]),
            authenticatorAttachment: "platform"
        )
    }
}
