import Foundation
import Testing
@testable import StashAPI

private let epoch = Date(timeIntervalSince1970: 0)

private func json(_ value: some Encodable) throws -> JSONValue {
    try JSONDecoder().decode(JSONValue.self, from: StashJSON.makeEncoder().encode(value))
}

@Test func requiredNullablePropertiesAreEncodedAsNull() throws {
    let tab = OpenTab(url: "https://example.com/a", title: nil, openedAt: nil, lastSeenAt: epoch)
    let expected: JSONValue = .object([
        "url": .string("https://example.com/a"),
        "title": .null,
        "openedAt": .null,
        "lastSeenAt": .string("1970-01-01T00:00:00.000Z"),
    ])
    #expect(try json(tab) == expected)
}

@Test func unionsDecodeByTheirTag() throws {
    let text = #"{"type":"stream.ready","at":"2026-01-02T03:04:05.000Z"}"#
    let event = try StashJSON.makeDecoder().decode(LinkEvent.self, from: Data(text.utf8))
    guard case .streamReady(let ready) = event else {
        Issue.record("Expected stream.ready, got \(event)")
        return
    }
    #expect(ready.at == Date(timeIntervalSince1970: 1_767_323_045))
}

@Test func unknownTagsFailToDecode() {
    let text = #"{"type":"link.unknown","at":"2026-01-02T03:04:05.000Z"}"#
    #expect(throws: DecodingError.self) {
        try StashJSON.makeDecoder().decode(LinkEvent.self, from: Data(text.utf8))
    }
}

@Test func requestURLsKeepTheBasePathAndEscapeParameters() throws {
    let client = StashClient(baseURL: URL(string: "https://example.com/api/")!) { nil }
    var request = StashRequest(method: "GET", path: "/links/\(StashRequest.pathSegment("a/b"))")
    request.addQuery("updatedSince", "2026-01-02T03:04:05.000+01:00")
    request.addQuery("tag", nil)
    let url = try #require(client.url(for: request))
    #expect(
        url.absoluteString
            == "https://example.com/api/links/a%2Fb?updatedSince=2026-01-02T03:04:05.000%2B01:00"
    )
}
