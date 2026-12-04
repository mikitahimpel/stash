import SwiftUI

/// The app's name with a line under it, at the top of a screen.
public struct StashMark: View {
    let subtitle: String

    public init(subtitle: String) {
        self.subtitle = subtitle
    }

    public var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "tray.full")
                .font(.system(size: 44))
                .foregroundStyle(.primary)
                .accessibilityHidden(true)
            Text("SeeLater")
                .font(.largeTitle.bold())
            Text(subtitle)
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }
}
