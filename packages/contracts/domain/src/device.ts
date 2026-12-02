import { Schema } from "effect";
import * as Timestamp from "./timestamp.ts";

export const DeviceId = Schema.String.pipe(
  Schema.check(Schema.isNonEmpty()),
  Schema.brand("DeviceId"),
).annotate({ identifier: "DeviceId" });
export type DeviceId = typeof DeviceId.Type;

export const DeviceKind = Schema.Literals(["zen", "ios", "mac-agent"]).annotate({
  identifier: "DeviceKind",
});
export type DeviceKind = typeof DeviceKind.Type;

export const DeviceName = Schema.String.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(100), Schema.isTrimmed()),
).annotate({ identifier: "DeviceName" });

/**
 * What Stash may do in the device's browser (#196). `view`: the device reports its tabs and spaces,
 * and Stash changes nothing in it: the api queues no command for it, and the device refuses one
 * that arrives anyway. `control`: Stash closes its tabs (Close on device, Done) and opens a saved
 * link in its space. New devices start as `view`; devices from before #196 became `control`.
 */
export const DeviceMode = Schema.Literals(["view", "control"]).annotate({
  identifier: "DeviceMode",
});
export type DeviceMode = typeof DeviceMode.Type;

export const Device = Schema.Struct({
  id: DeviceId,
  name: DeviceName,
  kind: DeviceKind,
  mode: DeviceMode,
  createdAt: Timestamp.Timestamp,
}).annotate({ identifier: "Device" });
export type Device = typeof Device.Type;

/** The latest link a device saved: when, and which link (a repeat save points at the stored one). */
export const DeviceLastSave = Schema.Struct({
  at: Timestamp.Timestamp,
  linkId: Schema.String.pipe(Schema.check(Schema.isNonEmpty())),
  url: Schema.String,
  title: Schema.NullOr(Schema.String),
}).annotate({ identifier: "DeviceLastSave" });
export type DeviceLastSave = typeof DeviceLastSave.Type;

/**
 * What a device did last, for the Connect page's status. `lastSeenAt` is the latest of its token's
 * last use, its last save and its last tabs snapshot, or `null` if it never got in touch.
 */
export const DeviceActivity = Schema.Struct({
  deviceId: DeviceId,
  lastSeenAt: Schema.NullOr(Timestamp.Timestamp),
  lastSave: Schema.NullOr(DeviceLastSave),
}).annotate({ identifier: "DeviceActivity" });
export type DeviceActivity = typeof DeviceActivity.Type;
