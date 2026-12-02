import StashUI
import SwiftUI

/// What a signed-in iPhone shows until the native Inbox exists: that sharing works, how to turn on
/// the Safari extension that reports the phone's tabs, what still waits to upload, and the way to
/// the web app and to sign out.
public struct AccountView: View {
    let account: AccountModel
    let waitingUploads: Int
    let webURL: URL

    @State private var confirmsSignOut = false

    public init(account: AccountModel, waitingUploads: Int, webURL: URL) {
        self.account = account
        self.waitingUploads = waitingUploads
        self.webURL = webURL
    }

    public var body: some View {
        VStack(spacing: 24) {
            Spacer()
            StashMark(subtitle: "This iPhone is connected.")
            StatusMessage(
                systemImage: "square.and.arrow.up",
                title: "Share to Stash",
                detail: "Tap Share in any app and pick Stash. Saves upload in the background, "
                    + "also after you go offline."
            )
            StatusMessage(
                systemImage: "safari",
                title: "Your Safari tabs",
                detail: "Turn on Stash in Settings → Apps → Safari → Extensions and allow it on "
                    + "all websites. Open now in Stash then lists this iPhone's tabs."
            )
            if waitingUploads > 0 {
                StatusMessage(
                    systemImage: "clock.arrow.circlepath",
                    title: waitingTitle,
                    detail: "They upload as soon as Stash can be reached."
                )
            }
            Spacer()
        }
        .padding(.horizontal, 24)
        .safeAreaInset(edge: .bottom) {
            FloatingGlassBar {
                Link(destination: webURL) {
                    Label("Open Stash", systemImage: "safari")
                }
                .buttonStyle(.glass)
                Button(role: .destructive) {
                    confirmsSignOut = true
                } label: {
                    Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right")
                }
                .buttonStyle(.glass)
                .accessibilityIdentifier("sign-out")
            }
        }
        .tint(.primary)
        .confirmationDialog(
            "Sign out of Stash on this iPhone?",
            isPresented: $confirmsSignOut,
            titleVisibility: .visible
        ) {
            Button("Sign out", role: .destructive) {
                Task { await account.signOut() }
            }
        } message: {
            Text("Sharing to Stash and reporting Safari tabs stop until you sign in again.")
        }
    }

    private var waitingTitle: String {
        waitingUploads == 1 ? "1 save waiting" : "\(waitingUploads) saves waiting"
    }
}
