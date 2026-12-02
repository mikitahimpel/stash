import Foundation
import StashAPI

/// A tab as a row of Open now.
public struct TabRow: Identifiable, Sendable, Hashable {
    /// Unique and stable while tabs come and go: the device, the url and which tab of that url it
    /// is (a page open twice has two rows).
    public let id: String
    public let deviceID: DeviceID
    public let tab: OpenTab
    /// The link this tab is saved as, `nil` when it is not in Stash.
    public let savedLinkID: LinkID?
    /// Its device stopped reporting: the tab may be closed there already, so Done is off.
    public let silent: Bool
    /// Done also closes the tab on its device (see `TabSection.closesOnDone`); elsewhere Done only
    /// saves it, and the tab stays open.
    public let closesOnDone: Bool

    public var isSaved: Bool {
        savedLinkID != nil
    }
}

/// A device and its open tabs.
public struct TabSection: Identifiable, Sendable, Hashable {
    public var id: DeviceID { device.id }
    public let device: Device
    public let rows: [TabRow]
    public let silent: Bool
    /// When the device last reported, `nil` when the api doesn't say.
    public let lastSeenAt: Date?
    /// Done also closes the tab on the device: a browser with the extension in control mode, the
    /// only kind that takes commands.
    public let closesOnDone: Bool
}

/// Every device's tabs as last reported, laid over by the live stream and by what this iPhone
/// just did. A tab marked done here stays hidden until its device reports a snapshot taken after
/// that, so the device's own report decides whether it is really gone.
public struct OpenTabsBoard: Sendable, Equatable {
    struct Hidden: Sendable, Equatable {
        let deviceID: DeviceID
        let url: Url
        let since: Date
    }

    public private(set) var devices: [DeviceTabs] = []
    public private(set) var isLoaded = false
    private(set) var hidden: [Hidden] = []

    public init() {}

    public mutating func replace(with all: AllTabs) {
        devices = all.devices
        isLoaded = true
        dropRevealed()
    }

    /// A device reported its whole new tab set. A set taken before the one already held (an event
    /// that was on its way while `GET /tabs` answered) is dropped, as on the web.
    public mutating func apply(_ update: TabsUpdated) {
        let index = devices.firstIndex { $0.device.id == update.device.id }
        if let index, let held = devices[index].snapshot, held.takenAt > update.snapshot.takenAt {
            return
        }
        let fresh = DeviceTabs(
            device: update.device,
            snapshot: update.snapshot,
            saved: update.saved,
            lastSeenAt: update.at,
            silent: false
        )
        if let index {
            devices[index] = fresh
        } else {
            devices.append(fresh)
        }
        dropRevealed()
    }

    /// A device changed (its name, its mode).
    public mutating func apply(_ update: DeviceUpdated) {
        guard let index = devices.firstIndex(where: { $0.device.id == update.device.id }) else {
            return
        }
        devices[index].device = update.device
    }

    /// Hides the tab at `url` on a device until the device reports after `since`.
    public mutating func hide(_ row: TabRow, since: Date) {
        hidden.append(Hidden(deviceID: row.deviceID, url: row.tab.url, since: since))
    }

    /// Shows a hidden tab again: marking it done failed.
    public mutating func reveal(_ row: TabRow) {
        hidden.removeAll { $0.deviceID == row.deviceID && $0.url == row.tab.url }
    }

    /// Marks the tab at `url` on a device as saved, until the device's next report says so itself.
    public mutating func markSaved(_ row: TabRow, as linkID: LinkID) {
        guard let index = devices.firstIndex(where: { $0.device.id == row.deviceID }) else {
            return
        }
        var saved = devices[index].saved ?? []
        saved.append(SavedTab(url: row.tab.url, linkId: linkID))
        devices[index].saved = saved
    }

    /// The devices that reported tabs, the ones still reporting first, each with its rows.
    public var sections: [TabSection] {
        let reporting = devices.filter { $0.snapshot != nil }
        let current = reporting.filter { $0.silent != true }
        let silent = reporting.filter { $0.silent == true }
        let ordered = current + silent
        return ordered.map(section)
    }

    private func section(_ entry: DeviceTabs) -> TabSection {
        let silent = entry.silent == true
        let closesOnDone = Self.closesOnDone(entry.device)
        let savedByURL = Dictionary(
            (entry.saved ?? []).map { ($0.url, $0.linkId) },
            uniquingKeysWith: { first, _ in first }
        )
        var seen: [Url: Int] = [:]
        var rows: [TabRow] = []
        for tab in entry.snapshot?.tabs ?? [] {
            let copy = seen[tab.url, default: 0]
            seen[tab.url] = copy + 1
            guard !isHidden(tab.url, on: entry.device.id) else {
                continue
            }
            rows.append(
                TabRow(
                    id: "\(entry.device.id.rawValue) \(copy) \(tab.url)",
                    deviceID: entry.device.id,
                    tab: tab,
                    savedLinkID: savedByURL[tab.url],
                    silent: silent,
                    closesOnDone: closesOnDone
                )
            )
        }
        return TabSection(
            device: entry.device,
            rows: rows,
            silent: silent,
            lastSeenAt: entry.lastSeenAt,
            closesOnDone: closesOnDone
        )
    }

    /// A browser with the extension in control mode, the only kind of device that takes commands.
    static func closesOnDone(_ device: Device) -> Bool {
        device.kind == .zen && device.mode == .control
    }

    private func isHidden(_ url: Url, on deviceID: DeviceID) -> Bool {
        hidden.contains { $0.deviceID == deviceID && $0.url == url }
    }

    /// Forgets the hidden tabs whose device has reported since they were hidden.
    private mutating func dropRevealed() {
        let reports = Dictionary(
            devices.compactMap { entry in entry.snapshot.map { (entry.device.id, $0.takenAt) } },
            uniquingKeysWith: { first, _ in first }
        )
        hidden.removeAll { entry in
            guard let takenAt = reports[entry.deviceID] else {
                return false
            }
            return takenAt > entry.since
        }
    }
}
