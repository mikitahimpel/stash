import Foundation
import StashAPI

/// A link waiting to upload: one file in the queue folder, which is the request body itself.
public struct CaptureItem: Identifiable, Sendable, Equatable {
    public let id: UUID
    public let file: URL
    public let queuedAt: Date
}

/// The links waiting to upload, one JSON file each in a folder of the App Group, so the app and
/// its extensions share them without locking: every writer creates its own file.
public struct CaptureQueue: Sendable {
    static let fileExtension = "json"

    public let directory: URL

    public init(directory: URL) {
        self.directory = directory
    }

    public func enqueue(_ input: SaveLinkInput) throws(CaptureError) -> CaptureItem {
        let id = UUID()
        let file = fileURL(for: id)
        do {
            let body = try StashJSON.makeEncoder().encode(input)
            // Readable after the first unlock, so a background upload works on a locked phone.
            let options: Data.WritingOptions = [
                .atomic,
                .completeFileProtectionUntilFirstUserAuthentication,
            ]
            try body.write(to: file, options: options)
        } catch {
            throw .storage(error.localizedDescription)
        }
        return CaptureItem(id: id, file: file, queuedAt: Date())
    }

    /// The waiting links, oldest first.
    public func pending() -> [CaptureItem] {
        let keys: [URLResourceKey] = [.creationDateKey]
        let files = (try? FileManager.default.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: keys
        )) ?? []
        let items = files.compactMap(item(at:))
        return items.sorted { $0.queuedAt < $1.queuedAt }
    }

    public func remove(_ id: UUID) {
        try? FileManager.default.removeItem(at: fileURL(for: id))
    }

    func fileURL(for id: UUID) -> URL {
        directory.appending(path: "\(id.uuidString).\(Self.fileExtension)")
    }

    private func item(at file: URL) -> CaptureItem? {
        guard file.pathExtension == Self.fileExtension,
            let id = UUID(uuidString: file.deletingPathExtension().lastPathComponent)
        else {
            return nil
        }
        let values = try? file.resourceValues(forKeys: [.creationDateKey])
        return CaptureItem(id: id, file: file, queuedAt: values?.creationDate ?? .distantPast)
    }
}
