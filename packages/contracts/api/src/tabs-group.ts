import * as Command from "@stash/contracts-domain/command";
import * as Device from "@stash/contracts-domain/device";
import * as Link from "@stash/contracts-domain/link";
import * as Space from "@stash/contracts-domain/space";
import * as Tab from "@stash/contracts-domain/tab";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import * as ErrorStatuses from "./error-statuses.ts";
import * as Security from "./security.ts";
import * as Timestamp from "@stash/contracts-domain/timestamp";

/** The body of `PUT /devices/:id/tabs`. The device comes from the path. */
export const ReportTabs = Schema.Struct({
  takenAt: Timestamp.Timestamp,
  tabs: Schema.Array(Tab.OpenTab),
}).annotate({ identifier: "ReportTabs" });
export type ReportTabs = typeof ReportTabs.Type;

/**
 * A device with its latest snapshot, or `null` if it never reported one. `saved` names the tabs
 * whose page is a stored link (matched by canonical url); the api always sends it.
 *
 * `lastSeenAt` is when the device was last in touch (as `Device.DeviceActivity.lastSeenAt`), and
 * `silent` says it stopped reporting (#224): it reports its tabs and keeps in touch, but has not
 * for longer than the api allows, so its snapshot may be out of date. The api decides `silent`
 * and always sends both; a newer snapshot from the stream means the device is reporting again.
 */
export const DeviceTabs = Schema.Struct({
  device: Device.Device,
  snapshot: Schema.NullOr(Tab.TabsSnapshot),
  saved: Schema.optionalKey(Schema.Array(Tab.SavedTab)),
  lastSeenAt: Schema.optionalKey(Schema.NullOr(Timestamp.Timestamp)),
  silent: Schema.optionalKey(Schema.Boolean),
}).annotate({ identifier: "DeviceTabs" });
export type DeviceTabs = typeof DeviceTabs.Type;

/**
 * Every device of the user, oldest first. `at` is the server's time of the answer (the api always
 * sends it): a `tabs.updated` of a device the answer does not list is newer than it only if its
 * `at` is later, so a client can tell a device deleted since from one connected since.
 */
export const AllTabs = Schema.Struct({
  devices: Schema.Array(DeviceTabs),
  at: Schema.optionalKey(Timestamp.Timestamp),
}).annotate({ identifier: "AllTabs" });
export type AllTabs = typeof AllTabs.Type;

/**
 * Mark an open tab done: save it as a link that is `done` (a stored link still `new` becomes
 * `done`, one already `seen` keeps its status) and, when its device lets Stash control its browser
 * (`Device.mode`), queue a `close-tab` command for it. The path keeps its older name, `archive`
 * (#193).
 */
export const ArchiveTab = Schema.Struct({
  deviceId: Device.DeviceId,
  url: Link.Url,
  title: Schema.optionalKey(Link.LinkTitle),
  /** The tab's space, which the saved link moves to (as `SaveLinkInput.space`). */
  space: Schema.optionalKey(Space.Space),
}).annotate({ identifier: "ArchiveTab" });
export type ArchiveTab = typeof ArchiveTab.Type;

/** The done link, and the `close-tab` command, or `null` when the device is view only. */
export const ArchivedTab = Schema.Struct({
  link: Link.Link,
  command: Schema.NullOr(Command.Command),
}).annotate({ identifier: "ArchivedTab" });
export type ArchivedTab = typeof ArchivedTab.Type;

export class TabsGroup extends HttpApiGroup.make("tabs")
  .add(
    // Replaces the device's previous snapshot and sends `tabs.updated` on the live stream.
    // `Forbidden` when a device token reports for a device it may not write, `RateLimited` when
    // one device reports far more often than its debounced tab changes would.
    HttpApiEndpoint.put("report", "/devices/:id/tabs", {
      params: { id: Device.DeviceId },
      payload: ReportTabs,
      success: HttpApiSchema.NoContent,
      error: [ErrorStatuses.NotFound, ErrorStatuses.Forbidden, ErrorStatuses.RateLimited],
    }),
    HttpApiEndpoint.get("list", "/tabs", {
      success: AllTabs,
    }),
    HttpApiEndpoint.post("archive", "/tabs/archive", {
      payload: ArchiveTab,
      success: ArchivedTab.pipe(HttpApiSchema.status(201)),
      error: [ErrorStatuses.NotFound, ErrorStatuses.RateLimited],
    }),
  )
  .middleware(Security.Authorization) {}
