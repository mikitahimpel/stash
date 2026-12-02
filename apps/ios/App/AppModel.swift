import Foundation
import Observation
import StashAuth
import StashCapture
import StashPlatform

/// The app's state: the account, and how many saves still wait to upload.
@MainActor
@Observable
final class AppModel {
    let configuration: AppConfiguration
    let account: AccountModel
    @ObservationIgnored private let capture: CaptureWiring
    private(set) var waitingUploads = 0

    init(capture: CaptureWiring) {
        let configuration = capture.configuration
        let flow = SignInFlow(
            apiBaseURL: configuration.apiBaseURL,
            relyingPartyID: configuration.relyingPartyID,
            credentials: capture.credentials
        )
        self.configuration = configuration
        self.capture = capture
        self.account = AccountModel(
            flow: flow,
            store: capture.credentials,
            apiBaseURL: configuration.apiBaseURL
        )
    }

    static func make() -> Result<AppModel, any Error> {
        AppServices.wiring.map { AppModel(capture: $0) }
    }

    /// Checks the token, uploads what waits, and counts what is left.
    func refresh() async {
        await account.verify()
        await capture.uploader.flush()
        waitingUploads = capture.service.waitingCount()
    }
}
