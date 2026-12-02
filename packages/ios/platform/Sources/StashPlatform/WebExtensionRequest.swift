#if os(iOS)
import Foundation
import SafariServices

/// One native message from the Safari Web Extension to its app: what
/// `browser.runtime.sendNativeMessage` sent, and the way to answer it. Safari hands it to the
/// extension target's principal class (`NSExtensionRequestHandling`) as an `NSExtensionContext`.
public enum WebExtensionRequest {
    /// The message the extension sent, as Safari decoded it from JSON.
    public static func message(in context: NSExtensionContext) -> Any? {
        let item = context.inputItems.first as? NSExtensionItem
        return item?.userInfo?[SFExtensionMessageKey]
    }

    /// Answers the message; the extension's promise resolves with `answer`. Call it exactly once.
    public static func reply(_ answer: [String: String], to context: NSExtensionContext) {
        let response = NSExtensionItem()
        response.userInfo = [SFExtensionMessageKey: answer]
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}
#endif
