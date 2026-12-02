import Foundation
import StashAPI
import StashPlatform
import Testing
@testable import StashAuth

struct Base64URLTests {
    @Test func roundTripsBytesWithoutPadding() {
        let bytes = Data([0xFB, 0xFF, 0xBF, 0x00, 0x01])
        let text = Base64URL.encode(bytes)
        #expect(text == "-_-_AAE")
        #expect(Base64URL.decode(text) == bytes)
    }
}

struct PasskeyJSONTests {
    @Test func readsTheChallengeAndRelyingPartyFromTheOptions() {
        let options = JSONValue.object([
            "challenge": .string("Y2hhbGxlbmdl"),
            "rpId": .string("stash.example.com"),
            "allowCredentials": .array([]),
            "userVerification": .string("required"),
        ])
        let parsed = PasskeyJSON.requestOptions(from: options)
        #expect(parsed?.challenge == Data("challenge".utf8))
        #expect(parsed?.relyingPartyID == "stash.example.com")
    }

    @Test func rejectsOptionsWithoutAChallenge() {
        #expect(PasskeyJSON.requestOptions(from: .object(["rpId": .string("x")])) == nil)
        #expect(PasskeyJSON.requestOptions(from: .string("challenge")) == nil)
    }

    @Test func writesTheAssertionAsAuthenticationResponseJSON() {
        let assertion = PasskeyAssertion(
            credentialID: Data([1, 2, 3]),
            clientDataJSON: Data("{}".utf8),
            authenticatorData: Data([4]),
            signature: Data([5]),
            userID: Data("owner".utf8)
        )
        let credential = PasskeyJSON.credential(from: assertion)
        #expect(credential.id == "AQID")
        #expect(credential.rawId == "AQID")
        #expect(credential.type == .publicKey)
        #expect(credential.authenticatorAttachment == "platform")
        #expect(
            credential.response == .object([
                "clientDataJSON": .string("e30"),
                "authenticatorData": .string("BA"),
                "signature": .string("BQ"),
                "userHandle": .string("b3duZXI"),
            ])
        )
    }
}
