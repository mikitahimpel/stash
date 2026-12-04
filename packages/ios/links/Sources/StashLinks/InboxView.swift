import StashAPI
import SwiftUI

/// The Inbox: the links that are not done, newest first, with the New and Done feeds one menu
/// away. Pull to refresh; the next page loads as the last row comes on screen.
public struct InboxView: View {
    let model: LinksModel

    public init(model: LinksModel) {
        self.model = model
    }

    public var body: some View {
        NavigationStack {
            List {
                if let failure = model.failure, !model.feed.links.isEmpty {
                    FailureLine(failure: failure)
                }
                ForEach(model.feed.links, id: \.id) { link in
                    LinkListRow(link: link, model: model)
                        .onAppear { loadMoreIfLast(link) }
                }
                if model.feed.hasMore {
                    nextPageRow
                        .frame(maxWidth: .infinity)
                        .listRowSeparator(.hidden)
                }
            }
            .listStyle(.plain)
            .animation(.default, value: model.feed.links.map(\.id))
            .overlay { emptyState }
            .refreshable { await model.reload() }
            .navigationTitle(model.feed.kind.title)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    feedMenu
                }
            }
            .task {
                if !model.feed.isLoaded {
                    await model.reload()
                }
            }
        }
    }

    /// Where the next page comes in: a spinner that asks for it when it comes on screen, or
    /// Try again after that failed.
    @ViewBuilder private var nextPageRow: some View {
        if model.loadMoreFailed {
            Button("Try again") {
                Task { await model.loadMore() }
            }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("load-more-retry")
        } else {
            ProgressView()
                .onAppear {
                    Task { await model.loadMore() }
                }
        }
    }

    private var feedMenu: some View {
        Menu {
            Picker("Show", selection: feedSelection) {
                ForEach(FeedKind.allCases) { kind in
                    Label(kind.title, systemImage: kind.systemImage)
                        .tag(kind)
                }
            }
        } label: {
            Label("Show", systemImage: "line.3.horizontal.decrease")
        }
        .accessibilityIdentifier("feed-menu")
    }

    private var feedSelection: Binding<FeedKind> {
        Binding(
            get: { model.feed.kind },
            set: { kind in
                Task { await model.show(kind) }
            }
        )
    }

    @ViewBuilder private var emptyState: some View {
        if model.feed.links.isEmpty {
            if let failure = model.failure {
                ContentUnavailableView {
                    Label("Can't load links", systemImage: "wifi.exclamationmark")
                } description: {
                    Text(failure.message)
                } actions: {
                    Button("Try again") {
                        Task { await model.reload() }
                    }
                    .buttonStyle(.bordered)
                }
            } else if model.feed.isLoaded {
                ContentUnavailableView(
                    emptyTitle,
                    systemImage: model.feed.kind.systemImage,
                    description: Text(emptyDetail)
                )
            } else {
                ProgressView()
            }
        }
    }

    private var emptyTitle: String {
        switch model.feed.kind {
        case .inbox:
            "Inbox is empty"
        case .new:
            "Nothing new"
        case .done:
            "Nothing done yet"
        }
    }

    private var emptyDetail: String {
        switch model.feed.kind {
        case .inbox, .new:
            "Share a page to SeeLater from any app and it shows up here."
        case .done:
            "Swipe a link to the right to mark it done."
        }
    }

    private func loadMoreIfLast(_ link: StashAPI.Link) {
        guard link.id == model.feed.links.last?.id else {
            return
        }
        Task { await model.loadMore() }
    }
}

/// One quiet line over a list that still shows what it had: the last request failed.
struct FailureLine: View {
    let failure: LinksFailure

    var body: some View {
        Label(failure.message, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(.secondary)
            .listRowSeparator(.hidden)
    }
}

#Preview("Inbox") {
    InboxView(model: LinksModel(service: SampleLinksService()))
}

#Preview("Inbox, empty") {
    InboxView(model: LinksModel(service: SampleLinksService(links: [])))
}
