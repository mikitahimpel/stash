import Foundation
import StashPlatform

/// What the Safari Web Extension asks the app for, and the app's answer. The extension (the Safari
/// build of `apps/extension`) reports this iPhone's open tabs as its `ios` device, so it uses the
/// device token the app signed in with instead of pairing on its own. It asks on every request
/// (`browser.runtime.sendNativeMessage`), so signing out here stops it at once.
///
/// The shapes match `ExtensionConfig.layerHostApp` in `@stash/ext-platform`: a message
/// `{"type": "stash/config"}`, and an answer `{"state": "signed-in", "apiBaseUrl", "deviceToken"}`
/// or `{"state": "signed-out"}`. Anything else gets `{"state": "unknown-message"}`, which the
/// extension treats as an invalid config.
public enum WebExtensionConfig {
    public static let requestType = "stash/config"

    /// The answer to one message from the extension. `credentials` is `nil` when signed out.
    public static func answer(
        to message: Any?,
        credentials: DeviceCredentials?,
        configuration: AppConfiguration
    ) -> [String: String] {
        let type = (message as? [String: Any])?["type"] as? String
        guard type == requestType else {
            return ["state": "unknown-message"]
        }
        guard let credentials else {
            return signedOut
        }
        return [
            "state": "signed-in",
            "apiBaseUrl": configuration.apiBaseURL.absoluteString,
            "deviceToken": credentials.token,
        ]
    }

    /// The answer when the app has no token to give, also when its setup is broken.
    public static let signedOut = ["state": "signed-out"]
}
