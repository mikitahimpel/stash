import Observation
import StashCapture
import StashPlatform
import SwiftUI
import UIKit

/// The share extension's entry point: reads the shared link, queues it and shows the result.
final class ShareViewController: UIViewController {
    /// Long enough to read “Saved to Stash”, short enough not to wait for Done.
    private static let closeDelay = Duration.seconds(1.2)

    private let state = ShareState()
    private var finished = false

    override func viewDidLoad() {
        super.viewDidLoad()
        let root = ShareRoot(state: state) { [weak self] in
            self?.finish()
        }
        let host = UIHostingController(rootView: root)
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { await save() }
    }

    private func save() async {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        guard let link = await SharedItemReader.firstLink(in: items) else {
            state.phase = .failed("There is no web link in what you shared.")
            return
        }
        do {
            let wiring = try ShareServices.wiring.get()
            let receipt = try await wiring.service.save(url: link.url, title: link.title)
            state.phase = .saved(receipt)
        } catch let error as CaptureError {
            state.phase = .failed(error.localizedDescription)
            return
        } catch {
            state.phase = .failed("This build of SeeLater is missing its setup.")
            return
        }
        try? await Task.sleep(for: Self.closeDelay)
        finish()
    }

    /// Closes the sheet once, whether Done or the timer comes first.
    private func finish() {
        guard !finished else {
            return
        }
        finished = true
        extensionContext?.completeRequest(returningItems: nil)
    }
}

/// The extension process's services, made once (one background session per identifier).
@MainActor
enum ShareServices {
    static let wiring: Result<CaptureWiring, any Error> = Result { try CaptureWiring.make() }
}

@MainActor
@Observable
final class ShareState {
    var phase: SharePhase = .saving
}

struct ShareRoot: View {
    let state: ShareState
    let done: () -> Void

    var body: some View {
        ShareView(phase: state.phase, done: done)
    }
}
