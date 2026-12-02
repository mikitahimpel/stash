import type * as Device from "@stash/contracts-domain/device";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";

/**
 * How often a live extension is in touch at the least. It asks for its commands every minute, in
 * either mode, and every use of its token is recorded (at most once a minute); its tab-sync
 * safety net fires every 5 minutes. The 5 minutes are the slowest of its repeating alarms.
 */
export const extensionHeartbeat = Duration.minutes(5);

/**
 * A device that reports its tabs and has not been in touch for longer than this is silent (#224).
 * Three heartbeats, so an event page that Firefox wakes late or a few minutes offline do not make
 * a live browser look silent.
 */
export const silentAfter = Duration.times(extensionHeartbeat, 3);

/**
 * Whether the device stopped reporting: it is a browser with the extension (`zen`, the only kind
 * with a heartbeat), it reported tabs once, and it was last in touch longer than `silentAfter`
 * ago. An iPhone's Safari extension runs only while iOS lets Safari run, and the Mac agent posts an
 * iCloud device's tabs only when they change, so neither can be told from a device that is just
 * quiet.
 */
export const isSilent = (input: {
  readonly kind: Device.DeviceKind;
  readonly tabsTakenAt: DateTime.Utc | null;
  readonly lastSeenAt: DateTime.Utc | null;
  readonly now: DateTime.Utc;
}): boolean => {
  if (input.kind !== "zen" || input.tabsTakenAt === null) return false;
  const lastSeenAt = input.lastSeenAt ?? input.tabsTakenAt;
  const silentSince = DateTime.addDuration(lastSeenAt, silentAfter);
  return DateTime.isGreaterThan(input.now, silentSince);
};
