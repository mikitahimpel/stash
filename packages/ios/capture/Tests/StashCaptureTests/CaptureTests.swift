import Foundation
import StashAPI
import StashPlatform
import Testing
@testable import StashCapture

struct CaptureLinkTests {
    @Test func makesTheSaveBodyOfAWebLink() throws {
        let input = try CaptureLink.input(
            url: URL(string: "https://example.com/article?id=1")!,
            title: "  An article \n",
            deviceID: DeviceID("device-1")
        )
        #expect(input.url == "https://example.com/article?id=1")
        #expect(input.title == "An article")
        #expect(input.deviceId == DeviceID("device-1"))
    }

    @Test func refusesALinkThatIsNotHTTP() {
        #expect(throws: CaptureError.notAWebLink) {
            let mail = URL(string: "mailto:someone@example.com")!
            return try CaptureLink.input(url: mail, title: nil, deviceID: nil)
        }
        #expect(throws: CaptureError.notAWebLink) {
            let file = URL(string: "file:///tmp/a.txt")!
            return try CaptureLink.input(url: file, title: nil, deviceID: nil)
        }
    }

    @Test func dropsAnEmptyTitleAndCutsALongOne() {
        #expect(CaptureLink.cleanTitle("   ") == nil)
        let long = String(repeating: "a", count: CaptureLink.maxTitleLength + 5)
        #expect(CaptureLink.cleanTitle(long)?.count == CaptureLink.maxTitleLength)
    }
}

struct CaptureQueueTests {
    func makeQueue() throws -> CaptureQueue {
        let directory = FileManager.default.temporaryDirectory
            .appending(path: "capture-\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return CaptureQueue(directory: directory)
    }

    @Test func keepsEachLinkAsItsRequestBodyUntilRemoved() throws {
        let queue = try makeQueue()
        let item = try queue.enqueue(SaveLinkInput(url: "https://example.com/a"))

        #expect(queue.pending().map(\.id) == [item.id])
        let body = try Data(contentsOf: item.file)
        let decoded = try StashJSON.makeDecoder().decode(SaveLinkInput.self, from: body)
        #expect(decoded.url == "https://example.com/a")

        queue.remove(item.id)
        #expect(queue.pending().isEmpty)
    }

    @Test func ignoresFilesThatAreNotQueueItems() throws {
        let queue = try makeQueue()
        try Data("x".utf8).write(to: queue.directory.appending(path: "notes.txt"))
        try Data("{}".utf8).write(to: queue.directory.appending(path: "not-a-uuid.json"))
        #expect(queue.pending().isEmpty)
    }

    @Test func removesAnItemOnlyOnceTheApiTookOrRejectedIt() throws {
        let queue = try makeQueue()
        let kept = try queue.enqueue(SaveLinkInput(url: "https://example.com/kept"))
        let saved = try queue.enqueue(SaveLinkInput(url: "https://example.com/saved"))

        let offline = TransferOutcome(
            taskDescription: kept.id.uuidString,
            statusCode: nil,
            errorDescription: "offline"
        )
        let created = TransferOutcome(
            taskDescription: saved.id.uuidString,
            statusCode: 201,
            errorDescription: nil
        )
        CaptureUploader.apply(offline, to: queue)
        CaptureUploader.apply(created, to: queue)

        #expect(queue.pending().map(\.id) == [kept.id])
    }
}

struct UploadDecisionTests {
    static let cases: [(Int?, UploadDecision)] = [
        (nil, .retry),
        (200, .done),
        (201, .done),
        (400, .rejected),
        (401, .retry),
        (429, .retry),
        (500, .retry),
    ]

    @Test(arguments: cases)
    func decides(statusCode: Int?, expected: UploadDecision) {
        #expect(UploadDecision.decide(statusCode: statusCode) == expected)
    }
}
