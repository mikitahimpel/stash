import Foundation
import StashAPI
import StashAuth
import StashCapture
import StashPlatform

/// The services the app, the share extension and the App Intent share, built from the
/// Info.plist that project.yml writes. Compiled into the app and the extension alike.
struct CaptureWiring: Sendable {
    /// The App Group folder with the links waiting to upload.
    static let queueFolder = "capture-queue"

    let configuration: AppConfiguration
    let credentials: CredentialStore
    let queue: CaptureQueue
    let uploader: CaptureUploader
    let service: CaptureService

    /// The process's own background session: `<bundle id>.capture`, so the app and the share
    /// extension never share one identifier.
    static var ownSessionIdentifier: String {
        "\(Bundle.main.bundleIdentifier ?? "link.seelater.ios").capture"
    }

    static func make() throws -> CaptureWiring {
        let configuration = try AppConfiguration.fromMainBundle()
        let keychain = KeychainStore(accessGroup: configuration.keychainAccessGroup)
        let credentials = CredentialStore(secrets: keychain)
        let directory = try SharedContainer.directory(
            appGroupID: configuration.appGroupID,
            named: queueFolder
        )
        let queue = CaptureQueue(directory: directory)
        let uploader = makeUploader(
            configuration: configuration,
            credentials: credentials,
            queue: queue,
            sessionIdentifier: ownSessionIdentifier
        )
        let service = CaptureService(uploader: uploader, deviceID: { credentials.load()?.deviceID })
        return CaptureWiring(
            configuration: configuration,
            credentials: credentials,
            queue: queue,
            uploader: uploader,
            service: service
        )
    }

    /// An uploader for another session identifier: the app takes over the share extension's
    /// session when the system wakes it with that session's events.
    func uploader(sessionIdentifier: String) -> CaptureUploader {
        Self.makeUploader(
            configuration: configuration,
            credentials: credentials,
            queue: queue,
            sessionIdentifier: sessionIdentifier
        )
    }

    private static func makeUploader(
        configuration: AppConfiguration,
        credentials: CredentialStore,
        queue: CaptureQueue,
        sessionIdentifier: String
    ) -> CaptureUploader {
        CaptureUploader(
            queue: queue,
            apiBaseURL: configuration.apiBaseURL,
            appGroupID: configuration.appGroupID,
            sessionIdentifier: sessionIdentifier,
            token: { credentials.load()?.token }
        )
    }
}
