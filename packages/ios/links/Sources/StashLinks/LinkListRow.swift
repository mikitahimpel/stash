import StashAPI
import SwiftUI

/// A link in a list, with what can be done to it: tap to open it in the browser (which makes a
/// new link seen), swipe for Done and Delete, touch and hold for the same and Share.
struct LinkListRow: View {
    let link: StashAPI.Link
    let model: LinksModel

    @Environment(\.openURL) private var openURL

    init(link: StashAPI.Link, model: LinksModel) {
        self.link = link
        self.model = model
    }

    var body: some View {
        Button(action: open) {
            LinkRow(link: link)
        }
        .tint(.primary)
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            doneButton
                .tint(.gray)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            deleteButton
        }
        .contextMenu {
            Button(action: open) {
                Label("Open", systemImage: "safari")
            }
            doneButton
            if let url = LinkDisplay.url(link) {
                ShareLink(item: url) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
            }
            Divider()
            deleteButton
        }
        .accessibilityIdentifier("link-\(link.id.rawValue)")
    }

    private var doneButton: some View {
        let isDone = link.status == .done
        return Button {
            Task { await model.toggleDone(link) }
        } label: {
            Label(
                isDone ? "Not done" : "Done",
                systemImage: isDone ? "arrow.uturn.backward" : "checkmark"
            )
        }
    }

    private var deleteButton: some View {
        Button(role: .destructive) {
            Task { await model.delete(link) }
        } label: {
            Label("Delete", systemImage: "trash")
        }
    }

    private func open() {
        guard let url = LinkDisplay.url(link) else {
            return
        }
        openURL(url)
        Task { await model.markOpened(link) }
    }
}
