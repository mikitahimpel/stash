import Foundation

/// The JSON coding of the wire format: dates are ISO 8601 strings with milliseconds, as the
/// server writes them (`Timestamp` in the contracts).
public enum StashJSON {
    public static func makeDecoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let text = try container.decode(String.self)
            guard let date = StashDate.date(from: text) else {
                throw DecodingError.dataCorruptedError(
                    in: container,
                    debugDescription: "Expected an ISO 8601 date, got \(text)"
                )
            }
            return date
        }
        return decoder
    }

    public static func makeEncoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(StashDate.string(from: date))
        }
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return encoder
    }
}

/// `Timestamp` on the wire: `2026-01-02T03:04:05.000Z`.
public enum StashDate {
    private static let withFraction = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    private static let withoutFraction = Date.ISO8601FormatStyle()
    /// The format style truncates to milliseconds, and a parsed `.987` is stored as a Double just
    /// below it, so it would come back as `.986`. Half a millisecond more makes the cut a rounding.
    private static let halfMillisecond: TimeInterval = 0.0005

    public static func string(from date: Date) -> String {
        withFraction.format(date.addingTimeInterval(halfMillisecond))
    }

    /// Reads a date with or without fractional seconds.
    public static func date(from text: String) -> Date? {
        if let date = try? withFraction.parse(text) {
            return date
        }
        return try? withoutFraction.parse(text)
    }
}

/// Any JSON value: the type of a schema that is an object with no declared properties (the
/// WebAuthn ceremony JSON of `PasskeyOptions`, `PasskeyCredential.response`).
public enum JSONValue: Codable, Sendable, Hashable {
    case null
    case bool(Bool)
    case int(Int)
    case double(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Int.self) {
            self = .int(value)
        } else if let value = try? container.decode(Double.self) {
            self = .double(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else {
            self = .object(try container.decode([String: JSONValue].self))
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case .bool(let value):
            try container.encode(value)
        case .int(let value):
            try container.encode(value)
        case .double(let value):
            try container.encode(value)
        case .string(let value):
            try container.encode(value)
        case .array(let value):
            try container.encode(value)
        case .object(let value):
            try container.encode(value)
        }
    }
}
