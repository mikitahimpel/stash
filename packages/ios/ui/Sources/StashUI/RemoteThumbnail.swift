import SwiftUI

/// A small square picture from the web (a link's preview image, a tab's favicon), with a symbol
/// on a quiet fill while it loads, when there is none, or when it fails.
public struct RemoteThumbnail: View {
    /// The corner radius of a thumbnail as a share of its side, close to an app icon's.
    private static var cornerShare: CGFloat { 0.22 }

    let url: URL?
    let systemImage: String
    let side: CGFloat

    public init(url: URL?, systemImage: String, side: CGFloat) {
        self.url = url
        self.systemImage = systemImage
        self.side = side
    }

    public var body: some View {
        AsyncImage(url: url) { phase in
            if let image = phase.image {
                image
                    .resizable()
                    .scaledToFill()
            } else {
                placeholder
            }
        }
        .frame(width: side, height: side)
        .clipShape(.rect(cornerRadius: side * Self.cornerShare, style: .continuous))
        .accessibilityHidden(true)
    }

    private var placeholder: some View {
        ZStack {
            Rectangle()
                .fill(.quaternary)
            Image(systemName: systemImage)
                .font(.system(size: side * 0.4))
                .foregroundStyle(.secondary)
        }
    }
}
