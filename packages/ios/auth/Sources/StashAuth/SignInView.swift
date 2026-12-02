import StashPlatform
import StashUI
import SwiftUI

/// The first screen: one button that signs in with the passkey made on the web.
public struct SignInView: View {
    @Environment(\.authorizationController) private var authorizationController

    let account: AccountModel
    let deviceName: String
    let webURL: URL

    public init(account: AccountModel, deviceName: String, webURL: URL) {
        self.account = account
        self.deviceName = deviceName
        self.webURL = webURL
    }

    public var body: some View {
        VStack(spacing: 16) {
            Spacer()
            StashMark(subtitle: "Links from every device, in one place.")
            Spacer()
            if let error = account.lastError {
                Text(error.message)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("sign-in-error")
            }
            Button(action: signIn) {
                Label(
                    account.isSigningIn ? "Signing in…" : "Sign in with passkey",
                    systemImage: "person.badge.key"
                )
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .controlSize(.large)
            .disabled(account.isSigningIn)
            .accessibilityIdentifier("sign-in")
            Link(destination: webURL.appending(path: "settings/account")) {
                Text("No passkey yet? Make one on the web")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.glass)
            .controlSize(.large)
        }
        .tint(.primary)
        .padding(.horizontal, 24)
        .padding(.bottom, 16)
    }

    private func signIn() {
        let authenticator = SystemPasskeyAuthenticator(controller: authorizationController)
        Task {
            await account.signIn(deviceName: deviceName, using: authenticator)
        }
    }
}
