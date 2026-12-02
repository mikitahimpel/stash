import Foundation

/// The live stream, `GET /events`: a WebSocket whose text messages are `LinkEvent` JSON. The spec
/// cannot describe a WebSocket, so this part of the client is written by hand.
public enum StashEvents {
    /// The keep-alive outside the events: send `ping`, the server answers `pong`.
    public static let ping = "ping"
    public static let pong = "pong"
    /// How often the stream sends `ping`, so a dead connection fails instead of hanging.
    static let pingInterval: Duration = .seconds(30)
}

extension StashClient {
    /// The events of the signed-in user, from `stream.ready` on, until the stream is cancelled or
    /// the connection fails (then it throws, and the caller reconnects and catches up with
    /// `links.list(updatedSince:)`). A message that does not decode, such as an event type newer
    /// than this client, is skipped.
    public func events() -> AsyncThrowingStream<LinkEvent, any Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    try await streamEvents(into: continuation)
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }

    private func streamEvents(
        into continuation: AsyncThrowingStream<LinkEvent, any Error>.Continuation
    ) async throws {
        let request = try await eventsRequest()
        let socket = session.webSocketTask(with: request)
        socket.resume()
        let heartbeat = Task {
            while !Task.isCancelled {
                try await Task.sleep(for: StashEvents.pingInterval)
                try await socket.send(.string(StashEvents.ping))
            }
        }
        defer {
            heartbeat.cancel()
            socket.cancel(with: .goingAway, reason: nil)
        }
        // `receive()` does not end on task cancellation; closing the socket makes it throw.
        try await withTaskCancellationHandler {
            try await receiveEvents(from: socket, into: continuation)
        } onCancel: {
            socket.cancel(with: .goingAway, reason: nil)
        }
    }

    private func receiveEvents(
        from socket: URLSessionWebSocketTask,
        into continuation: AsyncThrowingStream<LinkEvent, any Error>.Continuation
    ) async throws {
        let decoder = StashJSON.makeDecoder()
        while !Task.isCancelled {
            let message = try await socket.receive()
            guard case .string(let text) = message, text != StashEvents.pong else {
                continue
            }
            if let event = try? decoder.decode(LinkEvent.self, from: Data(text.utf8)) {
                continuation.yield(event)
            }
        }
    }

    /// `GET /events` on the ws(s) scheme, with the bearer token.
    private func eventsRequest() async throws -> URLRequest {
        let request = StashRequest(method: "GET", path: "/events")
        guard
            let url = url(for: request),
            var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else {
            throw StashFailure.invalidURL(request.path)
        }
        components.scheme = components.scheme == "http" ? "ws" : "wss"
        guard let socketURL = components.url else {
            throw StashFailure.invalidURL(request.path)
        }
        return await makeURLRequest(request, url: socketURL)
    }
}
