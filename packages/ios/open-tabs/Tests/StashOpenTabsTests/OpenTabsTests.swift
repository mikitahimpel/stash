import Foundation
import StashAPI
import Testing
@testable import StashOpenTabs

let start = Date(timeIntervalSince1970: 1_800_000_000)

func device(_ id: String, kind: DeviceKind = .zen, mode: DeviceMode = .control) -> Device {
    Device(id: DeviceID(id), name: "Device \(id)", kind: kind, mode: mode, createdAt: start)
}

func entry(
    _ device: Device,
    urls: [String],
    takenAt: Date = start,
    saved: [SavedTab] = [],
    silent: Bool = false
) -> DeviceTabs {
    let tabs = urls.map { OpenTab(url: $0, title: "Title of \($0)", lastSeenAt: takenAt) }
    return DeviceTabs(
        device: device,
        snapshot: TabsSnapshot(deviceId: device.id, takenAt: takenAt, tabs: tabs),
        saved: saved,
        lastSeenAt: takenAt,
        silent: silent
    )
}

struct OpenTabsBoardTests {
    @Test func devicesThatStillReportComeFirstAndOnesWithoutTabsAreLeftOut() {
        var board = OpenTabsBoard()
        let quiet = entry(device("a"), urls: ["https://example.com/a"], silent: true)
        let busy = entry(device("b"), urls: ["https://example.com/b"])
        let never = DeviceTabs(device: device("c"), snapshot: nil)
        board.replace(with: AllTabs(devices: [quiet, busy, never]))

        #expect(board.sections.map(\.device.id.rawValue) == ["b", "a"])
        #expect(board.sections[1].silent)
        #expect(board.sections[1].rows.allSatisfy { $0.silent })
    }

    @Test func aPageOpenTwiceHasTwoRowsAndSavedTabsAreMarked() {
        var board = OpenTabsBoard()
        let url = "https://example.com/twice"
        board.replace(with: AllTabs(devices: [
            entry(
                device("a"),
                urls: [url, url],
                saved: [SavedTab(url: url, linkId: LinkID("link-1"))]
            ),
        ]))

        let rows = board.sections[0].rows
        #expect(rows.count == 2)
        #expect(Set(rows.map(\.id)).count == 2)
        #expect(rows.allSatisfy { $0.savedLinkID == LinkID("link-1") })
    }

    @Test func onlyABrowserInControlModeClosesTabsOnDone() {
        var board = OpenTabsBoard()
        board.replace(with: AllTabs(devices: [
            entry(device("zen"), urls: ["https://example.com/1"]),
            entry(device("view", mode: .view), urls: ["https://example.com/2"]),
            entry(device("mac", kind: .macAgent), urls: ["https://example.com/3"]),
        ]))

        #expect(board.sections.map(\.closesOnDone) == [true, false, false])
    }

    @Test func aReportReplacesTheDevicesTabs() {
        var board = OpenTabsBoard()
        let laptop = device("a")
        board.replace(with: AllTabs(devices: [entry(laptop, urls: ["https://example.com/old"])]))

        let snapshot = TabsSnapshot(
            deviceId: laptop.id,
            takenAt: start.addingTimeInterval(60),
            tabs: [OpenTab(url: "https://example.com/new", lastSeenAt: start)]
        )
        board.apply(TabsUpdated(at: start, device: laptop, snapshot: snapshot, saved: []))

        #expect(board.sections[0].rows.map(\.tab.url) == ["https://example.com/new"])
    }

    @Test func aTabMarkedDoneStaysHiddenUntilItsDeviceReportsAgain() {
        var board = OpenTabsBoard()
        let laptop = device("a")
        let url = "https://example.com/done"
        board.replace(with: AllTabs(devices: [entry(laptop, urls: [url])]))
        let row = board.sections[0].rows[0]

        board.hide(row, since: start.addingTimeInterval(10))
        #expect(board.sections[0].rows.isEmpty)

        // A report taken before Done still lists the tab: it stays hidden.
        board.apply(TabsUpdated(
            at: start,
            device: laptop,
            snapshot: TabsSnapshot(deviceId: laptop.id, takenAt: start.addingTimeInterval(5),
                                   tabs: [OpenTab(url: url, lastSeenAt: start)]),
            saved: []
        ))
        #expect(board.sections[0].rows.isEmpty)

        // A report taken after Done decides: the tab is still open there, so it shows again.
        board.apply(TabsUpdated(
            at: start,
            device: laptop,
            snapshot: TabsSnapshot(deviceId: laptop.id, takenAt: start.addingTimeInterval(20),
                                   tabs: [OpenTab(url: url, lastSeenAt: start)]),
            saved: []
        ))
        #expect(board.sections[0].rows.map(\.tab.url) == [url])
    }

    @Test func aReportTakenBeforeTheOneHeldIsDropped() {
        var board = OpenTabsBoard()
        let laptop = device("a")
        let fresh = entry(laptop, urls: ["https://example.com/fresh"], takenAt: start)
        board.replace(with: AllTabs(devices: [fresh]))

        let stale = TabsSnapshot(
            deviceId: laptop.id,
            takenAt: start.addingTimeInterval(-60),
            tabs: [OpenTab(url: "https://example.com/stale", lastSeenAt: start)]
        )
        board.apply(TabsUpdated(at: start, device: laptop, snapshot: stale, saved: []))

        #expect(board.sections[0].rows.map(\.tab.url) == ["https://example.com/fresh"])
    }

    @Test func aDeviceUpdateRenamesItsSection() {
        var board = OpenTabsBoard()
        let laptop = device("a")
        board.replace(with: AllTabs(devices: [entry(laptop, urls: ["https://example.com/1"])]))
        var renamed = laptop
        renamed.name = "Renamed"

        board.apply(DeviceUpdated(at: start, device: renamed))

        #expect(board.sections[0].device.name == "Renamed")
    }
}

@MainActor
struct OpenTabsModelTests {
    let tabs = AllTabs(devices: [
        entry(device("a"), urls: ["https://example.com/1", "https://example.com/2"]),
        entry(device("b"), urls: ["https://example.com/3"], silent: true),
    ])

    @Test func doneHidesTheTabAndTellsTheApi() async {
        let service = SampleOpenTabsService(tabs: tabs)
        let model = OpenTabsModel(service: service, now: { start })
        await model.reload()

        await model.markDone(model.board.sections[0].rows[0])

        #expect(model.board.sections[0].rows.map(\.tab.url) == ["https://example.com/2"])
        let done = await service.markedDone
        #expect(done.map(\.url) == ["https://example.com/1"])
        #expect(done.map(\.deviceId) == [DeviceID("a")])
    }

    @Test func doneOnADeviceStashCannotControlKeepsTheRowAndMarksItSaved() async {
        let viewOnly = AllTabs(devices: [
            entry(device("v", mode: .view), urls: ["https://example.com/1"]),
        ])
        let service = SampleOpenTabsService(tabs: viewOnly)
        let model = OpenTabsModel(service: service, now: { start })
        await model.reload()
        #expect(!model.board.sections[0].rows[0].closesOnDone)

        await model.markDone(model.board.sections[0].rows[0])

        let rows = model.board.sections[0].rows
        #expect(rows.map(\.tab.url) == ["https://example.com/1"])
        #expect(rows[0].savedLinkID == LinkID("link-done-1"))
        #expect(await service.markedDone.count == 1)
    }

    @Test func aFailedDoneShowsTheTabAgain() async {
        let service = SampleOpenTabsService(tabs: tabs)
        let model = OpenTabsModel(service: service, now: { start })
        await model.reload()
        await service.fail(with: .rateLimited)

        await model.markDone(model.board.sections[0].rows[0])

        #expect(model.board.sections[0].rows.count == 2)
        #expect(model.failure == .rateLimited)
    }

    @Test func doneIsOffOnADeviceThatStoppedReporting() async {
        let service = SampleOpenTabsService(tabs: tabs)
        let model = OpenTabsModel(service: service, now: { start })
        await model.reload()

        await model.markDone(model.board.sections[1].rows[0])

        #expect(await service.markedDone.isEmpty)
        #expect(model.board.sections[1].rows.count == 1)
    }

    @Test func saveMarksTheTabSavedAndLeavesItOpen() async {
        let service = SampleOpenTabsService(tabs: tabs)
        let model = OpenTabsModel(service: service, now: { start })
        await model.reload()

        await model.save(model.board.sections[1].rows[0])

        let row = model.board.sections[1].rows[0]
        #expect(row.isSaved)
        let saved = await service.saved
        #expect(saved.map(\.url) == ["https://example.com/3"])
        #expect(saved.map(\.deviceId) == [DeviceID("b")])
    }

    @Test func tabEventsReachTheBoard() async {
        let model = OpenTabsModel(service: SampleOpenTabsService(tabs: tabs), now: { start })
        await model.reload()
        let laptop = device("a")
        let snapshot = TabsSnapshot(deviceId: laptop.id, takenAt: start, tabs: [])

        let update = TabsUpdated(at: start, device: laptop, snapshot: snapshot, saved: [])
        model.apply(.tabsUpdated(update))

        #expect(model.board.sections[0].rows.isEmpty)
    }
}
