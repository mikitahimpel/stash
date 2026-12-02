import Foundation
import StashCapture

/// The app process's services, made once: a background session identifier may have only one
/// `URLSession` per process, and the App Intent runs in this process too.
@MainActor
enum AppServices {
    static let wiring: Result<CaptureWiring, any Error> = Result { try CaptureWiring.make() }

    private static var otherUploaders: [String: CaptureUploader] = [:]

    /// The uploader that owns the background session `identifier`, made on first use.
    static func uploader(for identifier: String) -> CaptureUploader? {
        guard case .success(let wiring) = wiring else {
            return nil
        }
        if identifier == wiring.uploader.sessionIdentifier {
            return wiring.uploader
        }
        if let existing = otherUploaders[identifier] {
            return existing
        }
        let uploader = wiring.uploader(sessionIdentifier: identifier)
        otherUploaders[identifier] = uploader
        return uploader
    }
}
