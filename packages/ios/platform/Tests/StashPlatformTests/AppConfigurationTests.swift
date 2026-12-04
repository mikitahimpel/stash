import Foundation
import Testing
@testable import StashPlatform

struct AppConfigurationTests {
    let info: [String: Any] = [
        AppConfiguration.Key.host: "stash.example.com",
        AppConfiguration.Key.appGroup: "group.link.seelater.ios",
        AppConfiguration.Key.keychainGroup: "ABCDE12345.link.seelater.ios.shared",
    ]

    @Test func readsTheInfoPlistAndDerivesTheURLs() throws {
        let configuration = try AppConfiguration(info: info)
        #expect(configuration.webURL.absoluteString == "https://stash.example.com")
        #expect(configuration.apiBaseURL.absoluteString == "https://stash.example.com/api")
        #expect(configuration.relyingPartyID == "stash.example.com")
        #expect(configuration.appGroupID == "group.link.seelater.ios")
    }

    @Test func rejectsAMissingKey() {
        var missing = info
        missing.removeValue(forKey: AppConfiguration.Key.appGroup)
        #expect(throws: AppConfigurationError.missing(AppConfiguration.Key.appGroup)) {
            try AppConfiguration(info: missing)
        }
    }

    @Test func rejectsAnUnexpandedBuildSetting() {
        var unexpanded = info
        let raw = "$(AppIdentifierPrefix)link.seelater.ios.shared"
        unexpanded[AppConfiguration.Key.keychainGroup] = raw
        #expect(throws: AppConfigurationError.self) {
            try AppConfiguration(info: unexpanded)
        }
    }

    @Test func rejectsAHostWithAPathOrScheme() {
        var invalid = info
        invalid[AppConfiguration.Key.host] = "https://stash.example.com"
        #expect(throws: AppConfigurationError.self) {
            try AppConfiguration(info: invalid)
        }
    }
}

struct InMemorySecretStoreTests {
    @Test func writesReadsAndDeletes() throws {
        let store = InMemorySecretStore()
        try store.write(Data("secret".utf8), for: "token")
        #expect(try store.read("token") == Data("secret".utf8))
        try store.delete("token")
        #expect(try store.read("token") == nil)
    }
}
