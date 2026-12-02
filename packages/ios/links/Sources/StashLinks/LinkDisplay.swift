import Foundation
import StashAPI

/// How a link reads in a row: a title even when the page has none, the site, a symbol per type.
enum LinkDisplay {
    /// The title, or the site while enrichment has not found one.
    static func title(_ link: Link) -> String {
        let title = link.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return title.isEmpty ? host(link.url) : title
    }

    /// The url's host without `www.`, or the whole url when it has none.
    static func host(_ url: String) -> String {
        guard let host = URL(string: url)?.host() else {
            return url
        }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    static func symbol(_ type: LinkType?) -> String {
        switch type {
        case .article:
            "doc.text"
        case .video:
            "play.rectangle"
        case .tool:
            "wrench.and.screwdriver"
        case .repo:
            "chevron.left.forwardslash.chevron.right"
        case .other, nil:
            "link"
        }
    }

    static func url(_ link: Link) -> URL? {
        URL(string: link.url)
    }

    static func imageURL(_ link: Link) -> URL? {
        link.imageUrl.flatMap { URL(string: $0) }
    }
}
