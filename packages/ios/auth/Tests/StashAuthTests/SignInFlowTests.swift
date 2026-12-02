import Foundation
import StashAPI
import StashPlatform
import Synchronization
import Testing
@testable import StashAuth

/// Answers every request of a test session from `StubAPI.routes` and records what was asked.
final class StubProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path() ?? ""
        let (status, body) = StubAPI.answer(method: method, path: path)
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

enum StubAPI {
    static let routes = Mutex<[String: (Int, String)]>([:])
    static let asked = Mutex<[String]>([])

    static func answer(method: String, path: String) -> (Int, String) {
        let key = "\(method) \(path)"
        asked.withLock { $0.append(key) }
        return routes.withLock { $0[key] } ?? (404, #"{"_tag":"NotFound"}"#)
    }

    static func reset(_ newRoutes: [String: (Int, String)]) {
        routes.withLock { $0 = newRoutes }
        asked.withLock { $0 = [] }
    }

    static func session() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: configuration)
    }
}

final class FakeAuthenticator: PasskeyAuthenticating {
    let asked = Mutex<[(String, Data)]>([])

    @MainActor
    func assertion(relyingPartyID: String, challenge: Data) async throws(PasskeyError)
        -> PasskeyAssertion
    {
        asked.withLock { $0.append((relyingPartyID, challenge)) }
        return PasskeyAssertion(
            credentialID: Data([1, 2, 3]),
            clientDataJSON: Data("{}".utf8),
            authenticatorData: Data([4]),
            signature: Data([5]),
            userID: nil
        )
    }
}

// The stub's routes are shared, so these tests run one at a time.
@Suite(.serialized)
@MainActor
struct SignInFlowTests {
    static let device = #"""
        {"id":"device-1","name":"iPhone","kind":"ios","mode":"view",\#
        "createdAt":"2026-06-17T12:00:00.000Z"}
        """#
    static let token = #"""
        {"id":"token-1","deviceId":"device-1","name":null,\#
        "createdAt":"2026-06-17T12:00:00.000Z","revokedAt":null,"token":"synthetic-token"}
        """#
    static let signInRoutes: [String: (Int, String)] = [
        "POST /api/auth/passkey/options": (
            200,
            #"{"challengeId":"challenge-1","options":"#
                + #"{"challenge":"Y2hhbGxlbmdl","rpId":"stash.example.com"}}"#
        ),
        "POST /api/auth/passkey/sign-in": (200, #"{"me":{"kind":"user"}}"#),
        "POST /api/devices": (201, device),
        "POST /api/auth/logout": (204, ""),
    ]

    func makeFlow(store: CredentialStore) -> SignInFlow {
        SignInFlow(
            apiBaseURL: URL(string: "https://stash.example.com/api")!,
            relyingPartyID: "stash.example.com",
            credentials: store,
            makeSession: { StubAPI.session() }
        )
    }

    @Test func signsInRegistersTheDeviceAndKeepsItsToken() async throws {
        var routes = Self.signInRoutes
        routes["POST /api/tokens"] = (201, Self.token)
        StubAPI.reset(routes)
        let store = CredentialStore(secrets: InMemorySecretStore())
        let authenticator = FakeAuthenticator()

        let credentials = try await makeFlow(store: store)
            .signIn(deviceName: "iPhone", using: authenticator)

        #expect(credentials.token == "synthetic-token")
        #expect(credentials.deviceID == DeviceID("device-1"))
        #expect(store.load() == credentials)
        let asked = authenticator.asked.withLock { $0 }
        #expect(asked.first?.0 == "stash.example.com")
        #expect(asked.first?.1 == Data("challenge".utf8))
        #expect(
            StubAPI.asked.withLock { $0 } == [
                "POST /api/auth/passkey/options",
                "POST /api/auth/passkey/sign-in",
                "POST /api/devices",
                "POST /api/tokens",
                "POST /api/auth/logout",
            ]
        )
    }

    @Test func removesTheDeviceAgainWhenNoTokenComes() async {
        var routes = Self.signInRoutes
        routes["POST /api/tokens"] = (500, "{}")
        routes["DELETE /api/devices/device-1"] = (204, "")
        StubAPI.reset(routes)
        let store = CredentialStore(secrets: InMemorySecretStore())

        await #expect(throws: SignInError.self) {
            try await makeFlow(store: store)
                .signIn(deviceName: "iPhone", using: FakeAuthenticator())
        }
        #expect(store.load() == nil)
        #expect(StubAPI.asked.withLock { $0 }.contains("DELETE /api/devices/device-1"))
    }

    @Test func saysWhenThePasskeyIsNotAllowed() async {
        var routes = Self.signInRoutes
        routes["POST /api/auth/passkey/sign-in"] = (
            403,
            #"{"_tag":"LoginNotAllowed","message":"Not allowed"}"#
        )
        StubAPI.reset(routes)

        await #expect(throws: SignInError.notAllowed) {
            try await makeFlow(store: CredentialStore(secrets: InMemorySecretStore()))
                .signIn(deviceName: "iPhone", using: FakeAuthenticator())
        }
    }
}
