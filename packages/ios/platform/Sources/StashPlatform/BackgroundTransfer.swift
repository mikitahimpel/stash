import Foundation
import Synchronization

/// How one upload ended: its description, and the HTTP status if an answer came.
public struct TransferOutcome: Sendable, Equatable {
    public let taskDescription: String?
    public let statusCode: Int?
    public let errorDescription: String?

    public init(taskDescription: String?, statusCode: Int?, errorDescription: String?) {
        self.taskDescription = taskDescription
        self.statusCode = statusCode
        self.errorDescription = errorDescription
    }
}

/// Uploads files with a background `URLSession`: the system finishes them after the app or the
/// extension is gone, also once the phone is back online, and wakes the app to report.
///
/// One instance per session identifier and process: two sessions with the same identifier in one
/// process break the system's bookkeeping, so keep the instance for the life of the process.
public final class BackgroundTransfer: NSObject, URLSessionTaskDelegate, Sendable {
    public let identifier: String
    private let onOutcome: @Sendable (TransferOutcome) -> Void
    private let session = Mutex<URLSession?>(nil)
    private let finishedEvents = Mutex<(@MainActor @Sendable () -> Void)?>(nil)

    /// `appGroupID` is the container the files live in; an extension's background session needs
    /// it to hand its uploads to the system.
    public init(
        identifier: String,
        appGroupID: String,
        onOutcome: @escaping @Sendable (TransferOutcome) -> Void
    ) {
        self.identifier = identifier
        self.onOutcome = onOutcome
        super.init()
        let configuration = URLSessionConfiguration.background(withIdentifier: identifier)
        configuration.sharedContainerIdentifier = appGroupID
        configuration.sessionSendsLaunchEvents = true
        // A save should go out now, not when the system finds it convenient.
        configuration.isDiscretionary = false
        let created = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
        session.withLock { $0 = created }
    }

    /// Starts uploading `file` as the body of `request`. Background sessions only upload files.
    public func upload(_ request: URLRequest, fromFile file: URL, description: String) {
        guard let session = session.withLock({ $0 }) else {
            return
        }
        let task = session.uploadTask(with: request, fromFile: file)
        task.taskDescription = description
        task.resume()
    }

    /// The descriptions of the uploads this session still runs.
    public func runningDescriptions() async -> Set<String> {
        guard let session = session.withLock({ $0 }) else {
            return []
        }
        let tasks = await session.allTasks
        return Set(tasks.compactMap(\.taskDescription))
    }

    /// The handler the system gave the app when it woke it for this session's events. It is
    /// called once every event has been delivered.
    public func setFinishedEventsHandler(_ handler: @escaping @MainActor @Sendable () -> Void) {
        finishedEvents.withLock { $0 = handler }
    }

    public func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: (any Error)?
    ) {
        let response = task.response as? HTTPURLResponse
        let outcome = TransferOutcome(
            taskDescription: task.taskDescription,
            statusCode: response?.statusCode,
            errorDescription: error?.localizedDescription
        )
        onOutcome(outcome)
    }

    public func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        let handler = finishedEvents.withLock { stored in
            let taken = stored
            stored = nil
            return taken
        }
        guard let handler else {
            return
        }
        // The system's completion handler must run on the main thread.
        Task { @MainActor in
            handler()
        }
    }
}
