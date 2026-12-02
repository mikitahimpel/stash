import SwiftUI

/// A row of floating controls over the content, in Liquid Glass. Give its buttons
/// `.buttonStyle(.glass)`; the container lets neighbouring glass shapes blend as one.
public struct FloatingGlassBar<Content: View>: View {
    /// Spacing at which the glass of two controls starts to merge.
    private static var mergeSpacing: CGFloat { 12 }

    let content: Content

    public init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    public var body: some View {
        GlassEffectContainer(spacing: Self.mergeSpacing) {
            HStack(spacing: Self.mergeSpacing) {
                content
            }
            .controlSize(.large)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
}
