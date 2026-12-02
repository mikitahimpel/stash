import Foundation
import StashAPI

/// How a save went, as far as the phone can know: the upload itself runs in the background.
public enum CaptureReceipt: Equatable, Sendable {
    case uploading
    /// Queued; it uploads once the app is signed in.
    case waitingForSignIn
}

/// Saves a link: queue it, then hand the queue to the background session.
public struct CaptureService: Sendable {
    let uploader: CaptureUploader
    let deviceID: @Sendable () -> DeviceID?

    public init(uploader: CaptureUploader, deviceID: @escaping @Sendable () -> DeviceID?) {
        self.uploader = uploader
        self.deviceID = deviceID
    }

    public func save(url: URL, title: String?) async throws(CaptureError) -> CaptureReceipt {
        let input = try CaptureLink.input(url: url, title: title, deviceID: deviceID())
        _ = try uploader.queue.enqueue(input)
        let result = await uploader.flush()
        return result == .waitingForSignIn ? .waitingForSignIn : .uploading
    }

    /// How many links still wait in the queue.
    public func waitingCount() -> Int {
        uploader.queue.pending().count
    }
}
