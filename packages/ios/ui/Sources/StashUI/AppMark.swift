import SwiftUI

/// The app icon's artwork (the web app's mark), drawn with the home screen's corner shape.
public struct AppMark: View {
    /// The ratio of an iOS app icon's corner radius to its side.
    private static let cornerRatio: CGFloat = 0.2237

    let size: CGFloat

    public init(size: CGFloat) {
        self.size = size
    }

    public var body: some View {
        Image("AppMark", bundle: .module)
            .resizable()
            .interpolation(.high)
            .frame(width: size, height: size)
            .clipShape(.rect(cornerRadius: size * Self.cornerRatio, style: .continuous))
            .accessibilityHidden(true)
    }
}
