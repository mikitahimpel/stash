import StashAuth
import StashPlatform
import SwiftUI

@main
struct StashApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var model = AppModel.make()

    var body: some Scene {
        WindowGroup {
            switch model {
            case .success(let model):
                RootView(model: model)
            case .failure(let error):
                ContentUnavailableView(
                    "Stash can't start",
                    systemImage: "exclamationmark.triangle",
                    description: Text(String(describing: error))
                )
            }
        }
    }
}

/// Sign-in until this iPhone has a device token, then the account screen.
struct RootView: View {
    let model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if model.account.isSignedIn {
                AccountView(
                    account: model.account,
                    waitingUploads: model.waitingUploads,
                    webURL: model.configuration.webURL
                )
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
