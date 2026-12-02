import Foundation
import Testing
import StashAPI

// The fixtures in `Generated/fixtures.json` are encoded by the TypeScript schemas of the
// contracts (`@stash/contracts-api/conformance-fixtures`), and `Generated/ConformanceRoundTrips.swift`
// maps each schema name to its Swift type. Both are written by `pnpm codegen`.

struct Fixture: Decodable {
    let schema: String
    let name: String
    let value: JSONValue
}

/// Decodes `data` as `Value` with the client's decoder, and encodes the value again.
func roundTrip<Value: Codable>(_ type: Value.Type, _ data: Data) throws -> Data {
    let value = try StashJSON.makeDecoder().decode(type, from: data)
    return try StashJSON.makeEncoder().encode(value)
}

private func loadFixtures() throws -> [Fixture] {
    let url = URL(filePath: #filePath)
        .deletingLastPathComponent()
        .appending(path: "Generated/fixtures.json")
    return try JSONDecoder().decode([Fixture].self, from: Data(contentsOf: url))
}

extension JSONValue {
    /// Swift cannot tell a missing optional key from `null`, so an optional nullable property
    /// (`Link.space`) comes back without its key. Compare without the `null`s.
    var droppingNulls: JSONValue {
        switch self {
        case .object(let fields):
            return .object(fields.filter { $0.value != .null }.mapValues(\.droppingNulls))
        case .array(let items):
            return .array(items.map(\.droppingNulls))
        default:
            return self
        }
    }
}

@Test func fixturesRoundTripThroughTheSwiftTypes() throws {
    let fixtures = try loadFixtures()
    #expect(!fixtures.isEmpty)
    for fixture in fixtures {
        let convert = try #require(
            conformanceRoundTrips[fixture.schema],
            "No Swift type for \(fixture.schema)"
        )
        let output = try convert(try JSONEncoder().encode(fixture.value))
        let decoded = try JSONDecoder().decode(JSONValue.self, from: output)
        #expect(decoded.droppingNulls == fixture.value.droppingNulls, "\(fixture.name)")
    }
}
