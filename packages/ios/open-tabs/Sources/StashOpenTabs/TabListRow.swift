import Foundation
import StashAPI
import StashUI
import SwiftUI

/// A tab in Open now: tap to open it on this iPhone, swipe or touch and hold for Done and Save.
struct TabListRow: View {
    /// The side of the favicon, in points.
    private static var iconSide: CGFloat { 28 }

    let row: TabRow
    let model: OpenTabsModel

    @Environment(\.openURL) private var openURL

    init(row: TabRow, model: OpenTabsModel) {
        self.row = row
        self.model = model
    }

    var body: some View {
        Button(action: open) {
            content
        }
        .tint(.primary)
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            if !row.silent {
                doneButton
                    .tint(.gray)
            }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            if !row.isSaved {
                saveButton
                    .tint(.gray)
            }
        }
        .contextMenu {
            Button(action: open) {
                Label("Open", systemImage: "safari")
            }
            if !row.isSaved {
                saveButton
            }
            if !row.silent {
                doneButton
            }
            if let url = URL(string: row.tab.url) {
                ShareLink(item: url) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
            }
        }
        .accessibilityIdentifier("tab-\(row.id)")
    }

    private var content: some View {
        HStack(spacing: 12) {
            RemoteThumbnail(
                url: row.tab.faviconUrl.flatMap { URL(string: $0) },
                systemImage: "globe",
                side: Self.iconSide
            )
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.body)
                    .lineLimit(2)
                Text(Self.host(row.tab.url))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            if row.isSaved {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(.secondary)
                    .accessibilityLabel("Saved")
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var doneButton: some View {
        Button {
            Task { await model.markDone(row) }
        } label: {
            Label(row.closesOnDone ? "Done and close" : "Done", systemImage: "checkmark")
        }
    }

    private var saveButton: some View {
        Button {
            Task { await model.save(row) }
        } label: {
            Label("Save", systemImage: "tray.and.arrow.down")
        }
    }

    private var title: String {
        let title = row.tab.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return title.isEmpty ? Self.host(row.tab.url) : title
    }

    /// The url's host without `www.`, or the whole url when it has none.
    static func host(_ url: String) -> String {
        guard let host = URL(string: url)?.host() else {
            return url
        }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    private func open() {
        guard let url = URL(string: row.tab.url) else {
            return
        }
        openURL(url)
    }
}
