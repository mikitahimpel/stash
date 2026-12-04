import StashAuth
import StashPlatform
import SwiftUI

@main
struct StashApp: App {
    /// The launch argument that starts the app on invented links and tabs, signed in and with no
    /// server: for simulator screenshots and the UI tests (`-demo`).
    static let demoArgument = "-demo"

    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var model = AppModel.make()

    private var isDemo: Bool {
        ProcessInfo.processInfo.arguments.contains(Self.demoArgument)
    }

    var body: some Scene {
        WindowGroup {
            if isDemo {
                DemoRootView()
            } else {
                appRoot
            }
        }
    }

    @ViewBuilder private var appRoot: some View {
        switch model {
        case .success(let model):
            RootView(model: model)
        case .failure(let error):
            ContentUnavailableView(
                "SeeLater can't start",
                systemImage: "exclamationmark.triangle",
                description: Text(String(describing: error))
            )
        }
    }
}

/// The signed-in screens on the demo session. Its Account tab only says what this launch is.
struct DemoRootView: View {
    @State private var session = SignedInSession.demo()

    var body: some View {
        SignedInView(session: session) {
            ContentUnavailableView(
                "Demo",
                systemImage: "person.crop.circle",
                description: Text("Invented links and tabs. Launch without -demo to sign in.")
            )
        }
    }
}

/// Sign-in until this iPhone has a device token, then the Inbox, Open now, Account and search.
struct RootView: View {
    let model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if model.account.isSignedIn, let session = model.session {
                SignedInView(session: session) {
                    AccountView(
                        account: model.account,
                        waitingUploads: model.waitingUploads,
                        webURL: model.configuration.webURL
                    )
                }
            } else if model.account.isSignedIn {
                ProgressView()
            } else {
                SignInView(
                    account: model.account,
                    deviceName: DeviceInfo.defaultName,
                    webURL: model.configuration.webURL
                )
            }
        }
        .animation(.default, value: model.account.isSignedIn)
        .task(id: model.account.credentials?.tokenID) {
            await model.refresh()
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else {
                return
            }
            Task { await model.refresh() }
        }
    }
}
