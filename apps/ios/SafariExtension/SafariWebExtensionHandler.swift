import Foundation
import StashAuth
import StashPlatform

/// The Safari Web Extension's native side. The extension (the Safari build of `apps/extension`)
/// asks it for the api and this iPhone's device token, read from the shared Keychain where the
/// app keeps them, so the phone reports its own tabs without pairing.
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let message = WebExtensionRequest.message(in: context)
        WebExtensionRequest.reply(Self.answer(to: message), to: context)
    }

    private static func answer(to message: Any?) -> [String: String] {
        guard let configuration = try? AppConfiguration.fromMainBundle() else {
            return WebExtensionConfig.signedOut
        }
        let keychain = KeychainStore(accessGroup: configuration.keychainAccessGroup)
        let credentials = CredentialStore(secrets: keychain).load()
        return WebExtensionConfig.answer(
            to: message,
            credentials: credentials,
            configuration: configuration
        )
    }
}
