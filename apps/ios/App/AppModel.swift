import Foundation
import Observation
import StashAPI
import StashAuth
import StashCapture
import StashPlatform

/// The app's state: the account, the signed-in screens' session, and how many saves still wait
/// to upload.
@MainActor
@Observable
final class AppModel {
    let configuration: AppConfiguration
    let account: AccountModel
    @ObservationIgnored private let capture: CaptureWiring
    private(set) var waitingUploads = 0
    /// The Inbox, search and Open now of the signed-in account; `nil` while signed out.
    private(set) var session: SignedInSession?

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
        updateSession()
    }

    static func make() -> Result<AppModel, any Error> {
        AppServices.wiring.map { AppModel(capture: $0) }
    }

    /// Matches the session to the account, checks the token, uploads what waits, and counts what
    /// is left.
    func refresh() async {
        updateSession()
        await account.verify()
        updateSession()
        await capture.uploader.flush()
        waitingUploads = capture.service.waitingCount()
    }

    /// A new session for a new sign-in, none once signed out.
    private func updateSession() {
        let tokenID = account.credentials?.tokenID
        guard tokenID != session?.tokenID else {
            return
        }
        guard let tokenID else {
            session = nil
            return
        }
        let credentials = capture.credentials
        session = SignedInSession.live(
            tokenID: tokenID,
            apiBaseURL: configuration.apiBaseURL,
            token: { credentials.load()?.token },
            onUnauthorized: { [weak self] in
                await self?.signOutIfRevoked()
            }
        )
    }

    /// A screen got a 401: the token may be revoked. `verify` signs out if it is.
    private func signOutIfRevoked() async {
        await account.verify()
        updateSession()
    }
}
