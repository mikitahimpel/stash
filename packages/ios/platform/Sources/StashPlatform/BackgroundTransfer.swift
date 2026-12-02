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
    private let finishedEvents = Mutex<FinishedEvents>(.pending)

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
    /// called once every event has been delivered, or at once if that already happened: the
    /// session may deliver its events before the app delegate gets to hand the handler over.
    public func setFinishedEventsHandler(_ handler: @escaping @MainActor @Sendable () -> Void) {
        let deliveredAlready = finishedEvents.withLock { state in
            if case .finished = state {
                state = .pending
                return true
            }
            state = .waiting(handler)
            return false
        }
        if deliveredAlready {
            Self.callOnMain(handler)
        }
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
        let handler = finishedEvents.withLock { state -> (@MainActor @Sendable () -> Void)? in
            if case .waiting(let handler) = state {
                state = .pending
                return handler
            }
            state = .finished
            return nil
        }
        if let handler {
            Self.callOnMain(handler)
        }
    }

    /// The system's completion handler must run on the main thread.
    private static func callOnMain(_ handler: @escaping @MainActor @Sendable () -> Void) {
        Task { @MainActor in
            handler()
        }
    }
}

/// Where the session is between a wake-up's handler and the end of its events.
private enum FinishedEvents: Sendable {
    /// Neither the handler nor the end of the events has come.
    case pending
    /// The handler came first and waits for the end of the events.
    case waiting(@MainActor @Sendable () -> Void)
    /// The events ended before any handler came; the next one is called at once.
    case finished
}
