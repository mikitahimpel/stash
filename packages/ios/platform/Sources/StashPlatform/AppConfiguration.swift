import Foundation

/// Where this build talks to and what it shares with its extensions. The values come from the
/// Info.plist that `apps/ios/project.yml` writes from build settings, so the app, the share
/// extension and the App Intent always agree.
public struct AppConfiguration: Sendable, Equatable {
    /// The Stash host, such as `stash.example.com`: the web app, the api under `/api` and the
    /// passkeys' relying party.
    public let host: String
    /// The App Group the app and its extensions share (the save queue lives there).
    public let appGroupID: String
    /// The Keychain access group with the device token, `<Team ID>.<bundle id>.shared`.
    public let keychainAccessGroup: String

    /// The Info.plist keys, as written by `project.yml`.
    public enum Key {
        public static let host = "StashHost"
        public static let appGroup = "StashAppGroup"
        public static let keychainGroup = "StashKeychainGroup"
    }

    public init(host: String, appGroupID: String, keychainAccessGroup: String) {
        self.host = host
        self.appGroupID = appGroupID
        self.keychainAccessGroup = keychainAccessGroup
    }

    /// Reads the configuration from an Info.plist dictionary.
    public init(info: [String: Any]) throws(AppConfigurationError) {
        let host = try Self.value(Key.host, in: info)
        guard URL(string: "https://\(host)")?.host() == host else {
            throw .invalid(Key.host, host)
        }
        self.host = host
        self.appGroupID = try Self.value(Key.appGroup, in: info)
        self.keychainAccessGroup = try Self.value(Key.keychainGroup, in: info)
    }

    /// The configuration of the running app or extension.
    public static func fromMainBundle() throws(AppConfigurationError) -> AppConfiguration {
        try AppConfiguration(info: Bundle.main.infoDictionary ?? [:])
    }

    /// The web app, `https://<host>`.
    public var webURL: URL {
        URL(string: "https://\(host)")!
    }

    /// The api, `https://<host>/api` (the web Worker serves it same-origin).
    public var apiBaseURL: URL {
        webURL.appending(path: "api")
    }

    /// The WebAuthn relying party id: the web app's host, so the app uses the site's passkeys.
    public var relyingPartyID: String {
        host
    }

    private static func value(_ key: String, in info: [String: Any]) throws(AppConfigurationError)
        -> String
    {
        guard let value = info[key] as? String else {
            throw .missing(key)
        }
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        // An unexpanded build setting means project.yml and the Info.plist drifted apart.
        guard !trimmed.isEmpty, !trimmed.contains("$(") else {
            throw .invalid(key, value)
        }
        return trimmed
    }
}

public enum AppConfigurationError: Error, Equatable, Sendable {
    case missing(String)
    case invalid(String, String)
}
