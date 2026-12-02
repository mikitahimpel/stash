import Foundation
import StashPlatform

/// What to do with a queued link once its upload ended.
public enum UploadDecision: Equatable, Sendable {
    /// Saved (or saved before: saving is idempotent per canonical URL). Drop the file.
    case done
    /// The api will never take it (`400`, not a link it accepts). Drop the file.
    case rejected
    /// Offline, rate limited, signed out, a server error: keep it for the next flush.
    case retry

    public static func decide(statusCode: Int?) -> UploadDecision {
        guard let statusCode else {
            return .retry
        }
        switch statusCode {
        case 200..<300:
            return .done
        case 400:
            return .rejected
        default:
            return .retry
        }
    }
}

/// Whether a flush handed the queue to the system.
public enum FlushResult: Equatable, Sendable {
    case started(Int)
    /// No device token yet: the links wait for sign-in.
    case waitingForSignIn
}

/// Uploads the queue with a background session and drops each file once the api took it.
///
/// A link uploaded by the share extension's session can be uploaded again by the app's (the app
/// does not see the other session's tasks). That is harmless: saving the same link again returns
/// the stored one.
public final class CaptureUploader: Sendable {
    public let queue: CaptureQueue
    let saveURL: URL
    let token: @Sendable () -> String?
    let transfer: BackgroundTransfer

    public init(
        queue: CaptureQueue,
        apiBaseURL: URL,
        appGroupID: String,
        sessionIdentifier: String,
        token: @escaping @Sendable () -> String?
    ) {
        self.queue = queue
        self.saveURL = apiBaseURL.appending(path: "links")
        self.token = token
        self.transfer = BackgroundTransfer(
            identifier: sessionIdentifier,
            appGroupID: appGroupID,
            onOutcome: { outcome in
                CaptureUploader.apply(outcome, to: queue)
            }
        )
    }

    public var sessionIdentifier: String {
        transfer.identifier
    }

    /// Starts an upload for every waiting link that this session is not uploading already.
    @discardableResult
    public func flush() async -> FlushResult {
        guard let token = token() else {
            return .waitingForSignIn
        }
        let running = await transfer.runningDescriptions()
        let waiting = queue.pending().filter { !running.contains($0.id.uuidString) }
        for item in waiting {
            let description = item.id.uuidString
            transfer.upload(request(token: token), fromFile: item.file, description: description)
        }
        return .started(waiting.count)
    }

    /// Gives the session the handler the system passed when it woke the app for its events.
    public func handleBackgroundEvents(completion: @escaping @MainActor @Sendable () -> Void) {
        transfer.setFinishedEventsHandler(completion)
    }

    func request(token: String) -> URLRequest {
        var request = URLRequest(url: saveURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return request
    }

    static func apply(_ outcome: TransferOutcome, to queue: CaptureQueue) {
        guard let description = outcome.taskDescription,
            let id = UUID(uuidString: description)
        else {
            return
        }
        switch UploadDecision.decide(statusCode: outcome.statusCode) {
        case .done, .rejected:
            queue.remove(id)
        case .retry:
            break
        }
    }
}
