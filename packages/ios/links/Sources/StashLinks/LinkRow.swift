import StashAPI
import StashUI
import SwiftUI

/// What a row of the Inbox or of search shows: the picture, the title, the summary, and a line
/// with a dot for a new link, the site and when it was saved.
struct LinkRow: View {
    /// The side of the thumbnail, in points.
    private static var thumbnailSide: CGFloat { 56 }
    /// The side of the dot that marks a new link, in points.
    private static var newDotSide: CGFloat { 7 }

    let link: StashAPI.Link

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            RemoteThumbnail(
                url: LinkDisplay.imageURL(link),
                systemImage: LinkDisplay.symbol(link.type),
                side: Self.thumbnailSide
            )
            VStack(alignment: .leading, spacing: 4) {
                Text(LinkDisplay.title(link))
                    .font(.headline)
                    .foregroundStyle(titleStyle)
                    .lineLimit(2)
                if let summary = link.summary, !summary.isEmpty {
                    Text(summary)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                meta
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    /// A done link reads quieter, as it does in the web app's Done feed.
    private var titleStyle: HierarchicalShapeStyle {
        link.status == .done ? .secondary : .primary
    }

    private var meta: some View {
        HStack(spacing: 6) {
            if link.status == .new {
                Circle()
                    .fill(.primary)
                    .frame(width: Self.newDotSide, height: Self.newDotSide)
                    .accessibilityLabel("New")
            }
            Text(LinkDisplay.host(link.url))
                .lineLimit(1)
            Text("·")
                .accessibilityHidden(true)
            Text(link.createdAt, format: .relative(presentation: .named))
                .lineLimit(1)
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
    }
}
