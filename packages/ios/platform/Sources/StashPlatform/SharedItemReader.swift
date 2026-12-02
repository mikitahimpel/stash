#if os(iOS)
import Foundation
import UIKit
import UniformTypeIdentifiers

/// A link someone shared to the extension.
public struct SharedLink: Sendable, Equatable {
    public let url: URL
    public let title: String?

    public init(url: URL, title: String?) {
        self.url = url
        self.title = title
    }
}

/// Reads the first web link out of what the share sheet hands an extension: a URL attachment
/// (Safari and most apps), else the first link in shared text.
public enum SharedItemReader {
    @MainActor
    public static func firstLink(in items: [NSExtensionItem]) async -> SharedLink? {
        for item in items {
            let title = title(of: item)
            for provider in item.attachments ?? [] {
                if let url = await webURL(from: provider) {
                    return SharedLink(url: url, title: title == url.absoluteString ? nil : title)
                }
            }
        }
        return nil
    }

    private static func title(of item: NSExtensionItem) -> String? {
        let text = item.attributedTitle?.string ?? item.attributedContentText?.string
        let trimmed = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }

    @MainActor
    private static func webURL(from provider: NSItemProvider) async -> URL? {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            let url = await loadURL(provider)
            if let url, isWeb(url) {
                return url
            }
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            let text = await loadText(provider)
            return text.flatMap(firstWebURL(in:))
        }
        return nil
    }

    // On the main actor like their caller, so the non-Sendable provider never crosses an
    // isolation boundary. The completion closures are `@Sendable` so they are not inferred to be
    // main-actor isolated: NSItemProvider calls them on a background queue.
    @MainActor
    private static func loadURL(_ provider: NSItemProvider) async -> URL? {
        await withCheckedContinuation { continuation in
            _ = provider.loadObject(ofClass: URL.self) { @Sendable url, _ in
                continuation.resume(returning: url)
            }
        }
    }

    @MainActor
    private static func loadText(_ provider: NSItemProvider) async -> String? {
        await withCheckedContinuation { continuation in
            _ = provider.loadObject(ofClass: String.self) { @Sendable text, _ in
                continuation.resume(returning: text)
            }
        }
    }

    static func firstWebURL(in text: String) -> URL? {
        let types = NSTextCheckingResult.CheckingType.link.rawValue
        guard let detector = try? NSDataDetector(types: types) else {
            return nil
        }
        let range = NSRange(text.startIndex..., in: text)
        let matches = detector.matches(in: text, options: [], range: range)
        return matches.lazy.compactMap(\.url).first(where: isWeb)
    }

    static func isWeb(_ url: URL) -> Bool {
        url.scheme == "https" || url.scheme == "http"
    }
}
#endif
