import StashAPI
import SwiftUI

/// Search over every link, done ones too, by meaning and by words (`GET /search`). It runs a
/// moment after the person stops typing.
public struct SearchView: View {
    /// How long typing must pause before a search runs: fewer requests, no flicker.
    private static let typingPause: Duration = .milliseconds(300)

    @Bindable var model: LinksModel

    public init(model: LinksModel) {
        _model = Bindable(model)
    }

    public var body: some View {
        NavigationStack {
            List {
                if let failure = model.searchFailure, model.searchResults?.isEmpty == false {
                    FailureLine(failure: failure)
                }
                ForEach(model.searchResults ?? [], id: \.id) { link in
                    LinkListRow(link: link, model: model)
                }
            }
            .listStyle(.plain)
            .overlay { emptyState }
            .navigationTitle("Search")
            .searchable(text: $model.query, prompt: "Links, topics, sites")
            .task(id: model.query) {
                try? await Task.sleep(for: Self.typingPause)
                guard !Task.isCancelled else {
                    return
                }
                await model.search()
            }
        }
    }

    @ViewBuilder private var emptyState: some View {
        let query = model.query.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty {
            ContentUnavailableView(
                "Search your links",
                systemImage: "magnifyingglass",
                description: Text("Titles, summaries and what the pages are about.")
            )
        } else if let results = model.searchResults, results.isEmpty, !model.isSearching {
            ContentUnavailableView.search(text: query)
        } else if model.searchResults == nil, let failure = model.searchFailure {
            ContentUnavailableView(
                "Can't search",
                systemImage: "wifi.exclamationmark",
                description: Text(failure.message)
            )
        } else if model.searchResults == nil {
            ProgressView()
        }
    }
}

#Preview("Search") {
    SearchView(model: LinksModel(service: SampleLinksService()))
}
