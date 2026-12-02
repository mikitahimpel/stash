import Foundation

/// Folders in the App Group container, which the app and its extensions share.
public enum SharedContainer {
    /// The folder `name` in the App Group's container, created if missing.
    public static func directory(appGroupID: String, named name: String)
        throws(SharedContainerError) -> URL
    {
        let files = FileManager.default
        let root = files.containerURL(forSecurityApplicationGroupIdentifier: appGroupID)
        guard let root else {
            throw .unavailable(appGroupID)
        }
        let directory = root.appending(path: name, directoryHint: .isDirectory)
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            throw .cannotCreate(directory.path())
        }
        return directory
    }
}

public enum SharedContainerError: Error, Equatable, Sendable {
    /// The build is not signed with this App Group.
    case unavailable(String)
    case cannotCreate(String)
}
