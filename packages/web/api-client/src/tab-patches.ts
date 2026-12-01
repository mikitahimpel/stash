import type * as TabsGroup from "@stash/contracts-api/tabs";
import type * as Device from "@stash/contracts-domain/device";
import type * as LinkEvent from "@stash/contracts-domain/link-event";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

// What the live stream said about open tabs: the newest tab set of each device that reported one
// (`tabs.updated`), laid over the cached `GET /tabs` answer when it is read. A device's set
// replaces its snapshot in place, so Open now shows a tab opened on another device without asking
// again. Of two sets of one device the one taken later wins, so a fresher answer of the api is
// never undone by an older event, and a device the answer no longer lists (deleted, or removed
// with its member) stays away unless its event came after the answer. A device whose mode changed
// (`device.updated`, #196) shows its new mode the same way, so Open now hides or shows its close
// actions at once. A device that reports is in touch again: a silent one (#224) stops being so.

/** The newest `tabs.updated` of each device, by device id. */
export type Patches = ReadonlyMap<Device.DeviceId, LinkEvent.TabsUpdated>;

/** The patches of a registry. */
export const state: Atom.Writable<Patches> = Atom.make<Patches>(new Map()).pipe(Atom.keepAlive);

/** The newest `device.updated` of each device, by device id. */
export type DevicePatches = ReadonlyMap<Device.DeviceId, LinkEvent.DeviceUpdated>;

/** The device patches of a registry. */
export const devices: Atom.Writable<DevicePatches> = Atom.make<DevicePatches>(new Map()).pipe(
  Atom.keepAlive,
);

/**
 * Counts the gaps of the stream: each time it opened again after it had been open, or the window
 * got the focus back, a reader of tabs asks again (the stream replays nothing).
 */
export const gaps: Atom.Writable<number> = Atom.make(0).pipe(Atom.keepAlive);

const takenAt = (snapshot: { readonly takenAt: DateTime.Utc } | null | undefined): number =>
  snapshot === null || snapshot === undefined
    ? -Infinity
    : DateTime.toEpochMillis(snapshot.takenAt);

/** Keeps the event unless a later set of its device is known already. */
export const record = (registry: AtomRegistry.AtomRegistry, event: LinkEvent.TabsUpdated): void => {
  const known = registry.get(state).get(event.device.id);
  if (known !== undefined && takenAt(known.snapshot) >= takenAt(event.snapshot)) return;
  registry.update(state, (patches) => new Map(patches).set(event.device.id, event));
};

/** Keeps a device's change unless a later one is known already. */
export const recordDevice = (
  registry: AtomRegistry.AtomRegistry,
  event: LinkEvent.DeviceUpdated,
): void => {
  const known = registry.get(devices).get(event.device.id);
  if (known !== undefined && DateTime.toEpochMillis(known.at) >= DateTime.toEpochMillis(event.at)) {
    return;
  }
  registry.update(devices, (patches) => new Map(patches).set(event.device.id, event));
};

/** Notes a gap of the stream: the tabs may have changed unseen. */
export const markGap = (registry: AtomRegistry.AtomRegistry): void =>
  registry.update(gaps, (count) => count + 1);

/**
 * Whether the patch of a device the answer does not list came after the answer: a device
 * connected since. One from before it is of a device that is gone. An answer without `at` keeps
 * every patch.
 */
const isAfter = (patch: { readonly at: DateTime.Utc }, all: TabsGroup.AllTabs): boolean =>
  all.at === undefined || DateTime.toEpochMillis(patch.at) > DateTime.toEpochMillis(all.at);

/**
 * The entry with its device as the newest of the stream said: a `device.updated` replaces the
 * device when it came after both the answer and the tab set the entry has from the stream.
 */
const withDevice = (
  entry: TabsGroup.DeviceTabs,
  setAt: DateTime.Utc | undefined,
  all: TabsGroup.AllTabs,
  devicePatches: DevicePatches,
): TabsGroup.DeviceTabs => {
  const patch = devicePatches.get(entry.device.id);
  if (patch === undefined || !isAfter(patch, all)) return entry;
  if (setAt !== undefined && DateTime.toEpochMillis(setAt) >= DateTime.toEpochMillis(patch.at)) {
    return entry;
  }
  return { ...entry, device: patch.device };
};

/**
 * A device's entry from its newest set: a device that just reported is in touch, so it is not
 * silent (`DeviceTabs.silent`, #224), whatever the answer said before.
 */
const fromPatch = (patch: LinkEvent.TabsUpdated): TabsGroup.DeviceTabs => ({
  device: patch.device,
  snapshot: patch.snapshot,
  saved: patch.saved,
  lastSeenAt: patch.at,
  silent: false,
});

/**
 * `all` with every device's newer set laid over it. A device the answer does not list is added at
 * the end, as the api lists devices oldest first, but only when its patch came after the answer
 * (one connected since); a patch from before it is of a device that is gone, and is left out.
 * Returns `all` itself when nothing changes, and the devices without a patch as they are.
 */
export const apply = (
  all: TabsGroup.AllTabs,
  patches: Patches,
  devicePatches: DevicePatches = new Map(),
): TabsGroup.AllTabs => {
  if (patches.size === 0 && devicePatches.size === 0) return all;
  let changed = false;
  const listed = new Set<string>();
  const laid = (entry: TabsGroup.DeviceTabs, setAt: DateTime.Utc | undefined) => {
    const next = withDevice(entry, setAt, all, devicePatches);
    if (next !== entry) changed = true;
    return next;
  };
  const entries = all.devices.map((entry) => {
    listed.add(entry.device.id);
    const patch = patches.get(entry.device.id);
    if (patch === undefined || takenAt(patch.snapshot) <= takenAt(entry.snapshot)) {
      return laid(entry, undefined);
    }
    changed = true;
    return laid(fromPatch(patch), patch.at);
  });
  for (const patch of patches.values()) {
    if (listed.has(patch.device.id) || !isAfter(patch, all)) continue;
    changed = true;
    entries.push(laid(fromPatch(patch), patch.at));
  }
  return changed ? { ...all, devices: entries } : all;
};
