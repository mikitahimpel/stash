import StashUI
import SwiftUI

/// What the share sheet shows while it saves and after.
public enum SharePhase: Equatable, Sendable {
    case saving
    case saved(CaptureReceipt)
    case failed(String)
}

/// The share extension's sheet: one status and a Done button.
public struct ShareView: View {
    let phase: SharePhase
    let done: () -> Void

    public init(phase: SharePhase, done: @escaping () -> Void) {
        self.phase = phase
        self.done = done
    }

    public var body: some View {
        NavigationStack {
            VStack {
                Spacer()
                content
                    .padding(.horizontal, 24)
                Spacer()
            }
            .navigationTitle("SeeLater")
            .navigationBarTitleDisplayModeInline()
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", action: done)
                        .accessibilityIdentifier("share-done")
                }
            }
        }
        .tint(.primary)
    }

    @ViewBuilder private var content: some View {
        switch phase {
        case .saving:
            ProgressView("Saving…")
        case .saved(.uploading):
            StatusMessage(
                systemImage: "checkmark.circle",
                title: "Saved to SeeLater",
                detail: "It uploads in the background, also if you're offline now."
            )
        case .saved(.waitingForSignIn):
            StatusMessage(
                systemImage: "person.crop.circle.badge.exclamationmark",
                title: "Kept for later",
                detail: "Open SeeLater and sign in. The link uploads then."
            )
        case .failed(let message):
            StatusMessage(
                systemImage: "exclamationmark.circle",
                title: "Not saved",
                detail: message
            )
        }
    }
}

extension View {
    /// The inline title on iOS; macOS (where the package's tests build) has no such mode.
    @ViewBuilder
    func navigationBarTitleDisplayModeInline() -> some View {
        #if os(iOS)
        navigationBarTitleDisplayMode(.inline)
        #else
        self
        #endif
    }
}
