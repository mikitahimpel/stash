import UIKit

/// Receives the system's wake-ups for finished background uploads, the app's own and the share
/// extension's, and hands them to the uploader of that session.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        handleEventsForBackgroundURLSession identifier: String,
        completionHandler: @escaping () -> Void
    ) {
        guard let uploader = AppServices.uploader(for: identifier) else {
            completionHandler()
            return
        }
        // UIKit hands over the handler on the main thread, and the uploader calls it there.
        nonisolated(unsafe) let complete = completionHandler
        uploader.handleBackgroundEvents {
            complete()
        }
    }
}
