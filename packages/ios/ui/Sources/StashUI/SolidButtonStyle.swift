import SwiftUI

/// The one solid button on a screen: a capsule in the text colour with the label in the
/// background colour, so it reads in light and dark. `.glassProminent` tinted `.primary` draws
/// its label in white on a white fill in dark mode.
public struct SolidButtonStyle: ButtonStyle {
    /// How far the button shrinks while pressed.
    private static let pressedScale: CGFloat = 0.97
    /// The height of a large system button, so it matches the glass button beside it.
    private static let height: CGFloat = 52

    @Environment(\.isEnabled) private var isEnabled

    public init() {}

    public func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(.background)
            .frame(maxWidth: .infinity, minHeight: Self.height)
            .background(.primary, in: .capsule)
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed ? Self.pressedScale : 1)
            .animation(.spring(duration: 0.25, bounce: 0.2), value: configuration.isPressed)
            .contentShape(.capsule)
    }
}

public extension ButtonStyle where Self == SolidButtonStyle {
    static var solid: SolidButtonStyle { SolidButtonStyle() }
}
