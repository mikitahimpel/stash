import Foundation

#if os(iOS)
import UIKit
#endif

/// Facts about this device that the api needs.
public enum DeviceInfo {
    /// The name a new device gets in Settings → Devices. iOS gives apps the model (“iPhone”,
    /// “iPad”), not the name the owner chose, without a special entitlement.
    @MainActor
    public static var defaultName: String {
        #if os(iOS)
        UIDevice.current.model
        #else
        "Mac"
        #endif
    }
}
