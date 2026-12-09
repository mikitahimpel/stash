import StashPlatform
import StashUI
import SwiftUI

/// The first screen: what the app does, then one button that signs in with the passkey made on
/// the web.
public struct SignInView: View {
    @Environment(\.authorizationController) private var authorizationController
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let account: AccountModel
    let deviceName: String
    let webURL: URL

    /// Drives the entrance: the mark, the headline and each feature row rise in turn.
    @State private var appeared = false

    public init(account: AccountModel, deviceName: String, webURL: URL) {
        self.account = account
        self.deviceName = deviceName
        self.webURL = webURL
    }

    public var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    hero
                    features
                }
                .padding(.horizontal, 28)
                .padding(.top, 56)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            actions
        }
        .onAppear(perform: playEntrance)
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 20) {
            AppMark(size: 88)
                .shadow(color: .black.opacity(0.18), radius: 16, y: 8)
                .entrance(appeared, step: 0, reduceMotion: reduceMotion)
            VStack(alignment: .leading, spacing: 10) {
                Text("Save it now.\nSee it later.")
                    .font(.system(.largeTitle, weight: .bold))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("sign-in-headline")
                Text("Links and tabs from every device, in one calm place.")
                    .font(.title3)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .entrance(appeared, step: 1, reduceMotion: reduceMotion)
        }
    }

    private var features: some View {
        VStack(alignment: .leading, spacing: 22) {
            ForEach(Array(Self.featureList.enumerated()), id: \.offset) { index, feature in
                FeatureRow(feature: feature)
                    .entrance(appeared, step: index + 2, reduceMotion: reduceMotion)
            }
        }
    }

    private var actions: some View {
        VStack(spacing: 12) {
            if let error = account.lastError {
                Text(error.message)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("sign-in-error")
            }
            Button(action: signIn) {
                Label(
                    account.isSigningIn ? "Signing in…" : "Sign in with passkey",
                    systemImage: "person.badge.key"
                )
            }
            .buttonStyle(.solid)
            .disabled(account.isSigningIn)
            .accessibilityIdentifier("sign-in")
            Link(destination: webURL.appending(path: "settings/account")) {
                Text("No passkey yet? Make one on the web")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.glass)
            .controlSize(.large)
        }
        .tint(.primary)
        .padding(.horizontal, 24)
        .padding(.top, 12)
        .padding(.bottom, 16)
    }

    private func playEntrance() {
        guard !appeared else { return }
        appeared = true
    }

    private func signIn() {
        let authenticator = SystemPasskeyAuthenticator(controller: authorizationController)
        Task {
            await account.signIn(deviceName: deviceName, using: authenticator)
        }
    }

    private static let featureList: [Feature] = [
        Feature(
            symbol: "square.and.arrow.up",
            title: "Save from any app",
            detail: "Share a page from Safari or any app. It uploads in the background."
        ),
        Feature(
            symbol: "macbook.and.iphone",
            title: "Open now, everywhere",
            detail: "The tabs open on your Mac and iPhone, in one list."
        ),
        Feature(
            symbol: "text.magnifyingglass",
            title: "Find it again",
            detail: "Every link gets a summary, and search reads them all."
        ),
    ]
}

private struct Feature {
    let symbol: String
    let title: String
    let detail: String
}

private struct FeatureRow: View {
    let feature: Feature

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            Image(systemName: feature.symbol)
                .font(.title3)
                .foregroundStyle(.primary)
                .frame(width: 44, height: 44)
                .background(.quaternary, in: .rect(cornerRadius: 12, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(feature.title)
                    .font(.headline)
                Text(feature.detail)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

private extension View {
    /// Rises and fades in after the steps before it. With Reduce Motion it only fades.
    func entrance(_ appeared: Bool, step: Int, reduceMotion: Bool) -> some View {
        let stagger = 0.07
        let rise: CGFloat = reduceMotion ? 0 : 14
        return self
            .opacity(appeared ? 1 : 0)
            .offset(y: appeared ? 0 : rise)
            .animation(
                .spring(duration: 0.6, bounce: 0.15).delay(Double(step) * stagger),
                value: appeared
            )
    }
}
