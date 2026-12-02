import Foundation

/// The Stash HTTP API. The group clients (`client.links`, `client.tabs`, …) and the models are
/// generated from the contracts into `Generated/`; this type holds the connection and does the HTTP.
public struct StashClient: Sendable {
    /// Where the api answers: on the web app's origin it is under `/api` (`https://<host>/api`).
    public let baseURL: URL
    let session: URLSession
    /// The bearer token of this device, read before every request (it may change after sign-in).
    let token: @Sendable () async -> String?

    public init(
        baseURL: URL,
        session: URLSession = .shared,
        token: @escaping @Sendable () async -> String?
    ) {
        self.baseURL = baseURL
        self.session = session
        self.token = token
    }
}

/// What went wrong outside the errors an endpoint declares.
public enum StashFailure: Error, Sendable {
    /// No answer: offline, timed out, cancelled, TLS.
    case transport(any Error)
    /// An HTTP status the endpoint does not declare, with the body as it came.
    case status(Int, Data)
    /// A body that does not match the contract.
    case decoding(status: Int, any Error)
    case encoding(any Error)
    case invalidURL(String)
    case notHTTP
}

/// One request as the generated group clients build it. `path` is percent-encoded already.
public struct StashRequest: Sendable {
    public var method: String
    public var path: String
    public var query: [URLQueryItem] = []
    public var body: Data?

    public init(method: String, path: String) {
        self.method = method
        self.path = path
    }

    /// Adds `name=value`, or nothing for `nil` (an optional parameter that is not set).
    public mutating func addQuery(_ name: String, _ value: String?) {
        guard let value else { return }
        query.append(URLQueryItem(name: name, value: value))
    }

    private static let pathSegmentAllowed = CharacterSet.urlPathAllowed
        .subtracting(CharacterSet(charactersIn: "/"))

    /// A path parameter, percent-encoded so a `/` in an id stays inside its segment.
    public static func pathSegment(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: pathSegmentAllowed) ?? value
    }
}

public struct StashResponse: Sendable {
    public let status: Int
    public let body: Data
}

extension StashClient {
    /// Sends a request. A failure to get any HTTP answer is wrapped by `wrap` into the endpoint's
    /// error type; every status, error or not, comes back as a response.
    func send<Failure: Error>(
        _ request: StashRequest,
        orThrow wrap: (StashFailure) -> Failure
    ) async throws(Failure) -> StashResponse {
        let result = await perform(request)
        switch result {
        case .success(let response):
            return response
        case .failure(let failure):
            throw wrap(failure)
        }
    }

    func encode<Value: Encodable, Failure: Error>(
        _ value: Value,
        orThrow wrap: (StashFailure) -> Failure
    ) throws(Failure) -> Data {
        do {
            return try StashJSON.makeEncoder().encode(value)
        } catch {
            throw wrap(.encoding(error))
        }
    }

    func decode<Value: Decodable, Failure: Error>(
        _ type: Value.Type,
        from response: StashResponse,
        orThrow wrap: (StashFailure) -> Failure
    ) throws(Failure) -> Value {
        do {
            return try StashJSON.makeDecoder().decode(type, from: response.body)
        } catch {
            throw wrap(.decoding(status: response.status, error))
        }
    }

    func perform(_ request: StashRequest) async -> Result<StashResponse, StashFailure> {
        guard let url = url(for: request) else {
            return .failure(.invalidURL(request.path))
        }
        let urlRequest = await makeURLRequest(request, url: url)
        do {
            let (data, response) = try await session.data(for: urlRequest)
            guard let http = response as? HTTPURLResponse else {
                return .failure(.notHTTP)
            }
            return .success(StashResponse(status: http.statusCode, body: data))
        } catch {
            return .failure(.transport(error))
        }
    }

    func makeURLRequest(_ request: StashRequest, url: URL) async -> URLRequest {
        var urlRequest = URLRequest(url: url)
        urlRequest.httpMethod = request.method
        urlRequest.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body = request.body {
            urlRequest.httpBody = body
            urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let token = await token() {
            urlRequest.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return urlRequest
    }

    /// `baseURL` + the request's path and query. A path on `baseURL` is kept as a prefix.
    func url(for request: StashRequest) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        var basePath = components.percentEncodedPath
        if basePath.hasSuffix("/") {
            basePath.removeLast()
        }
        components.percentEncodedPath = basePath + request.path
        if !request.query.isEmpty {
            components.queryItems = request.query
            // URLComponents leaves `+` as is, and the server reads it as a space.
            let query = components.percentEncodedQuery ?? ""
            components.percentEncodedQuery = query.replacingOccurrences(of: "+", with: "%2B")
        }
        return components.url
    }
}
