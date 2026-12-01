import { describe, expect, it } from "@effect/vitest";
import type * as TabsGroup from "@stash/contracts-api/tabs";
import * as LinkEvent from "@stash/contracts-domain/link-event";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as TabPatches from "../src/tab-patches.ts";

const device = (id: string) => ({
  id,
  name: `Synthetic ${id}`,
  kind: "zen",
  mode: "control",
  createdAt: "2026-01-01T00:00:00.000Z",
});

const event = (deviceId: string, takenAt: string, urls: ReadonlyArray<string>, at = takenAt) =>
  Schema.decodeUnknownSync(LinkEvent.TabsUpdated)({
    type: "tabs.updated",
    at,
    device: device(deviceId),
    snapshot: {
      deviceId,
      takenAt,
      tabs: urls.map((url) => ({ url, title: null, openedAt: null, lastSeenAt: takenAt })),
    },
    saved: [],
  });

const answer = (takenAt: string | null): TabsGroup.AllTabs => {
  const a = event("device-a", takenAt ?? "2026-01-01T00:00:00.000Z", ["https://example.com/a"]);
  const b = event("device-b", "2026-01-01T00:00:00.000Z", ["https://example.com/b"]);
  return {
    devices: [
      { device: a.device, snapshot: takenAt === null ? null : a.snapshot, saved: [] },
      { device: b.device, snapshot: b.snapshot, saved: [] },
    ],
  };
};

const patches = (...events: ReadonlyArray<LinkEvent.TabsUpdated>): TabPatches.Patches =>
  new Map(events.map((e) => [e.device.id, e]));

describe("TabPatches.apply", () => {
  it("replaces a device's older snapshot and leaves the others as they are", () => {
    const all = answer("2026-01-01T00:00:00.000Z");
    const next = TabPatches.apply(
      all,
      patches(event("device-a", "2026-01-01T00:01:00.000Z", ["https://example.com/new"])),
    );
    expect(next.devices[0]?.snapshot?.tabs.map((tab) => tab.url)).toEqual([
      "https://example.com/new",
    ]);
    expect(next.devices[1]).toBe(all.devices[1]);
  });

  it("makes a silent device that reports again live (#224)", () => {
    const all = answer("2026-01-01T00:00:00.000Z");
    const silent: TabsGroup.AllTabs = {
      devices: all.devices.map((entry) => ({ ...entry, silent: true })),
    };
    const next = TabPatches.apply(
      silent,
      patches(event("device-a", "2026-01-09T00:00:00.000Z", ["https://example.com/new"])),
    );
    expect(next.devices.map((entry) => entry.silent)).toEqual([false, true]);
    expect(next.devices[0]?.lastSeenAt).toEqual(DateTime.makeUnsafe("2026-01-09T00:00:00.000Z"));
  });

  it("fills a device that had never reported", () => {
    const next = TabPatches.apply(
      answer(null),
      patches(event("device-a", "2026-01-01T00:01:00.000Z", ["https://example.com/new"])),
    );
    expect(next.devices[0]?.snapshot?.tabs).toHaveLength(1);
  });

  it("keeps an answer that is newer than the patch, as the same object", () => {
    const all = answer("2026-01-01T00:05:00.000Z");
    expect(TabPatches.apply(all, patches(event("device-a", "2026-01-01T00:01:00.000Z", [])))).toBe(
      all,
    );
  });

  it("adds a device the answer does not list yet, at the end", () => {
    const next = TabPatches.apply(
      answer("2026-01-01T00:00:00.000Z"),
      patches(event("device-c", "2026-01-01T00:01:00.000Z", ["https://example.com/c"])),
    );
    expect(next.devices.map((entry) => entry.device.id)).toEqual([
      "device-a",
      "device-b",
      "device-c",
    ]);
  });

  it("leaves out a device a fresh answer no longer lists, when its patch is older", () => {
    const all = {
      ...answer("2026-01-01T00:00:00.000Z"),
      at: DateTime.makeUnsafe("2026-01-01T00:05:00.000Z"),
    };
    // device-c reported, then was deleted; the answer after that does not list it.
    const gone = event("device-c", "2026-01-01T00:01:00.000Z", ["https://example.com/c"]);
    expect(TabPatches.apply(all, patches(gone))).toBe(all);
  });

  it("adds an unlisted device whose patch came after the answer", () => {
    const all = {
      ...answer("2026-01-01T00:00:00.000Z"),
      at: DateTime.makeUnsafe("2026-01-01T00:05:00.000Z"),
    };
    // Taken before the answer, sent after it: a device connected while the answer was on its way.
    const connected = event(
      "device-c",
      "2026-01-01T00:04:00.000Z",
      ["https://example.com/c"],
      "2026-01-01T00:05:01.000Z",
    );
    expect(
      TabPatches.apply(all, patches(connected)).devices.map((entry) => entry.device.id),
    ).toEqual(["device-a", "device-b", "device-c"]);
  });

  it("still lays a listed device's newer set over a fresh answer", () => {
    const all = {
      ...answer("2026-01-01T00:00:00.000Z"),
      at: DateTime.makeUnsafe("2026-01-01T00:05:00.000Z"),
    };
    const next = TabPatches.apply(
      all,
      patches(event("device-a", "2026-01-01T00:01:00.000Z", ["https://example.com/new"])),
    );
    expect(next.devices[0]?.snapshot?.tabs.map((tab) => tab.url)).toEqual([
      "https://example.com/new",
    ]);
  });
});

describe("TabPatches.apply with device changes (#196)", () => {
  const modeChange = (deviceId: string, mode: "view" | "control", at: string) =>
    Schema.decodeUnknownSync(LinkEvent.DeviceUpdated)({
      type: "device.updated",
      at,
      device: { ...device(deviceId), mode },
    });
  const devicePatches = (...events: ReadonlyArray<LinkEvent.DeviceUpdated>) =>
    new Map(events.map((e) => [e.device.id, e]));

  it("shows a device's new mode, and keeps its tabs", () => {
    const all = answer("2026-01-01T00:00:00.000Z");
    const next = TabPatches.apply(
      all,
      new Map(),
      devicePatches(modeChange("device-a", "view", "2026-01-02T00:00:00.000Z")),
    );
    expect(next.devices.map((entry) => entry.device.mode)).toEqual(["view", "control"]);
    expect(next.devices[0]?.snapshot).toBe(all.devices[0]?.snapshot);
  });

  it("keeps the mode of a later tab set over an older change", () => {
    const later = event("device-a", "2026-01-03T00:00:00.000Z", ["https://example.com/a2"]);
    const next = TabPatches.apply(
      answer("2026-01-01T00:00:00.000Z"),
      patches(later),
      devicePatches(modeChange("device-a", "view", "2026-01-02T00:00:00.000Z")),
    );
    expect(next.devices[0]?.device.mode).toBe("control");
  });

  it("ignores a change from before a fresh answer", () => {
    const all = { ...answer("2026-01-01T00:00:00.000Z"), at: DateTime.makeUnsafe("2026-01-05") };
    const next = TabPatches.apply(
      all,
      new Map(),
      devicePatches(modeChange("device-a", "view", "2026-01-02T00:00:00.000Z")),
    );
    expect(next).toBe(all);
  });
});
