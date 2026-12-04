import Foundation
import StashAPI
import StashPlatform

/// Signs this iPhone in: a passkey of the web app opens a web session, the session registers an
/// `ios` device and mints its API token, and the session ends. From then on the app and its
/// extensions use the device token only.
///
/// The session cookie lives only in an ephemeral `URLSession`'s cookie storage, so nothing of it
/// outlasts the sign-in. The api checks the passkey's origin against the web origin; a native
/// passkey's client data names `https://<relying party id>`, which is that origin.
public struct SignInFlow: Sendable {
    let apiBaseURL: URL
    let relyingPartyID: String
    let credentials: CredentialStore
    let makeSession: @Sendable () -> URLSession

    public init(
        apiBaseURL: URL,
        relyingPartyID: String,
        credentials: CredentialStore,
        makeSession: @escaping @Sendable () -> URLSession = {
            URLSession(configuration: .ephemeral)
        }
    ) {
        self.apiBaseURL = apiBaseURL
        self.relyingPartyID = relyingPartyID
        self.credentials = credentials
        self.makeSession = makeSession
    }

    @MainActor
    public func signIn(
        deviceName: String,
        using authenticator: some PasskeyAuthenticating
    ) async throws(SignInError) -> DeviceCredentials {
        let session = makeSession()
        defer { session.finishTasksAndInvalidate() }
        let client = StashClient(baseURL: apiBaseURL, session: session, token: { nil })
        let challenge = try await Self.requestChallenge(client)
        guard let options = PasskeyJSON.requestOptions(from: challenge.options) else {
            throw .unexpected("The sign-in options were not understood.")
        }
        let assertion = try await Self.assert(
            with: authenticator,
            relyingPartyID: options.relyingPartyID ?? relyingPartyID,
            challenge: options.challenge
        )
        try await Self.startSession(
            client,
            challengeID: challenge.challengeId,
            assertion: assertion
        )
        let created = try await Self.registerDevice(client, name: deviceName)
        await Self.endSession(client)
        do {
            try credentials.save(created)
        } catch {
            throw .keychain
        }
        return created
    }

    static func requestChallenge(_ client: StashClient) async throws(SignInError)
        -> PasskeyChallenge
    {
        do {
            return try await client.signIn.passkeyOptions()
        } catch {
            switch error {
            case .rateLimited:
                throw .rateLimited
            case .unexpected(let failure):
                throw SignInError(failure)
            }
        }
    }

    @MainActor
    static func assert(
        with authenticator: some PasskeyAuthenticating,
        relyingPartyID: String,
        challenge: Data
    ) async throws(SignInError) -> PasskeyAssertion {
        do {
            return try await authenticator.assertion(
                relyingPartyID: relyingPartyID,
                challenge: challenge
            )
        } catch {
            switch error {
            case .cancelled:
                throw .cancelled
            case .failed(let detail):
                throw .unexpected(detail)
            }
        }
    }

    static func startSession(
        _ client: StashClient,
        challengeID: ChallengeID,
        assertion: PasskeyAssertion
    ) async throws(SignInError) {
        let body = PasskeySignIn(
            challengeId: challengeID,
            credential: PasskeyJSON.credential(from: assertion)
        )
        do {
            _ = try await client.signIn.passkeySignIn(body)
        } catch {
            switch error {
            case .loginNotAllowed:
                throw .notAllowed
            case .rateLimited:
                throw .rateLimited
            case .unexpected(let failure):
                throw SignInError(failure)
            }
        }
    }

    /// Registers the device and mints its token. A device left without a token is removed again,
    /// so a failed sign-in adds nothing to Settings → Devices.
    static func registerDevice(_ client: StashClient, name: String) async throws(SignInError)
        -> DeviceCredentials
    {
        let device: Device
        do {
            device = try await client.devices.register(RegisterDevice(name: name, kind: .ios))
        } catch {
            throw SignInError(endpointError: error)
        }
        do {
            let token = try await client.tokens.create(CreateToken(deviceId: device.id))
            return DeviceCredentials(deviceID: device.id, tokenID: token.id, token: token.token)
        } catch {
            try? await client.devices.remove(id: device.id)
            throw SignInError(endpointError: error)
        }
    }

    /// Ends the web session. Best effort: it expires on its own, and the cookie dies with the
    /// ephemeral session either way.
    static func endSession(_ client: StashClient) async {
        try? await client.auth.logout()
    }
}

extension SignInError {
    init(_ failure: StashFailure) {
        switch failure {
        case .transport:
            self = .offline
        case .status(let status, _):
            self = .unexpected("SeeLater answered \(status).")
        case .decoding, .encoding, .invalidURL, .notHTTP:
            self = .unexpected("SeeLater's answer was not understood.")
        }
    }

    /// The errors of the guarded calls, which the fresh session should never see.
    init(endpointError: any Error) {
        if let failure = Self.failure(in: endpointError) {
            self.init(failure)
        } else {
            self = .unexpected("SeeLater refused to register this iPhone.")
        }
    }

    private static func failure(in error: any Error) -> StashFailure? {
        switch error {
        case DevicesRegisterError.unexpected(let failure):
            failure
        case TokensCreateError.unexpected(let failure):
            failure
        default:
            nil
        }
    }
}
