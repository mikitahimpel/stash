import type * as TabsGroup from "@stash/contracts-api/tabs";
import type * as ApiToken from "@stash/contracts-domain/api-token";
import type * as Device from "@stash/contracts-domain/device";
import type * as LinkEvent from "@stash/contracts-domain/link-event";
import * as DateTime from "effect/DateTime";

/** The two modes of a device (#196), as the segmented control in its row offers them. */
export const modeOptions: ReadonlyArray<{
  readonly value: Device.DeviceMode;
  readonly label: string;
}> = [
  { value: "view", label: "View only" },
  { value: "control", label: "Control browser" },
];

/**
 * Whether the device has a mode to choose: only a browser with the extension, which asks for its
 * commands. An iPhone's tabs come through the Mac agent, and the Mac agent only reports tabs and
 * never asks for a command, so Control browser would promise what neither can do.
 */
export const hasMode = (kind: Device.DeviceKind): boolean => kind === "zen";

/** What each mode lets Stash do, in one line under the device. */
export const modeHints: Readonly<Record<Device.DeviceMode, string>> = {
  view: "Shows its tabs. Stash changes nothing in it.",
  control: "Stash may close its tabs and open saved links in their spaces.",
};

/** One row of the Devices section. */
export interface DeviceRow {
  readonly device: Device.Device;
  /**
   * When the device was last in touch (its tabs, a save, its token): `null` if it never was,
   * `undefined` while that isn't known (the tabs haven't loaded).
   */
  readonly lastSeen: DateTime.Utc | null | undefined;
  /**
   * The device stopped reporting (#224): since when, as the api's `silent` says. `null` while it
   * reports or isn't known.
   */
  readonly silentSince: DateTime.Utc | null;
}

/** One row of the API tokens section. */
export interface TokenRow {
  readonly token: ApiToken.ApiTokenInfo;
  /**
   * What the token is for: its device's name, or a user token's own name (`Claude (MCP)`).
   * `undefined` if the device isn't listed.
   */
  readonly label: string | undefined;
}

export interface Rows {
  readonly devices: ReadonlyArray<DeviceRow>;
  readonly tokens: ReadonlyArray<TokenRow>;
}

const byActiveThenNewest = (a: ApiToken.ApiTokenInfo, b: ApiToken.ApiTokenInfo): number =>
  Number(a.revokedAt !== null) - Number(b.revokedAt !== null) ||
  DateTime.toEpochMillis(b.createdAt) - DateTime.toEpochMillis(a.createdAt);

/**
 * The devices with the modes the live stream reported since `answeredAt` (`device.updated`,
 * #196): a mode changed in the extension or another tab shows at once. A change from before the
 * answer is in it already. Without `answeredAt` every change counts.
 */
export const withLiveModes = (
  devices: ReadonlyArray<Device.Device>,
  patches: ReadonlyMap<Device.DeviceId, LinkEvent.DeviceUpdated>,
  answeredAt: DateTime.Utc | undefined,
): ReadonlyArray<Device.Device> =>
  devices.map((device) => {
    const patch = patches.get(device.id);
    if (patch === undefined) return device;
    if (answeredAt !== undefined && !DateTime.isGreaterThan(patch.at, answeredAt)) return device;
    return patch.device;
  });

/** A device's row from its entry in `GET /tabs`: when it was last in touch, and if it is silent. */
const deviceRow = (
  device: Device.Device,
  reports: ReadonlyArray<TabsGroup.DeviceTabs> | undefined,
): DeviceRow => {
  if (reports === undefined) return { device, lastSeen: undefined, silentSince: null };
  const report = reports.find((entry) => entry.device.id === device.id);
  const lastSeen = report?.lastSeenAt ?? report?.snapshot?.takenAt ?? null;
  return {
    device,
    lastSeen,
    silentSince: report?.silent === true ? lastSeen : null,
  };
};

/**
 * The rows of the settings page. Devices keep the api's order; tokens list active ones first,
 * newest first. `reports` (`GET /tabs`, with the live stream laid over it) gives each device's
 * last contact and whether it went silent, when it has loaded.
 */
export const make = (
  devices: ReadonlyArray<Device.Device>,
  tokens: ReadonlyArray<ApiToken.ApiTokenInfo>,
  reports: ReadonlyArray<TabsGroup.DeviceTabs> | undefined,
): Rows => {
  return {
    devices: devices.map((device) => deviceRow(device, reports)),
    tokens: tokens.toSorted(byActiveThenNewest).map((token) => ({
      token,
      label:
        token.deviceId === null
          ? (token.name ?? undefined)
          : devices.find((device) => device.id === token.deviceId)?.name,
    })),
  };
};

export const kindLabels: Readonly<Record<Device.DeviceKind, string>> = {
  zen: "Zen",
  ios: "iPhone",
  "mac-agent": "Mac agent",
};

/** `22 Nov`, in UTC like the api's times. */
export const shortDate = (date: DateTime.Utc): string =>
  DateTime.format(date, { locale: "en-GB", day: "numeric", month: "short" });

/** What a silent device's row says instead of when it was last seen. */
export const notReporting = (since: DateTime.Utc): string =>
  `Not reporting since ${shortDate(since)}`;

/** `2026-01-31`, in UTC. */
export const formatDate = (date: DateTime.Utc): string => DateTime.formatIsoDateUtc(date);

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** A short label for when a device was last seen: `just now`, `12m ago`, `5h ago`, `3d ago`. */
export const formatLastSeen = (lastSeen: DateTime.Utc | null | undefined, now: DateTime.Utc) => {
  if (lastSeen === undefined) return "—";
  if (lastSeen === null) return "never";
  const ms = Math.max(0, DateTime.toEpochMillis(now) - DateTime.toEpochMillis(lastSeen));
  return ms < minute
    ? "just now"
    : ms < hour
      ? `${Math.floor(ms / minute)}m ago`
      : ms < day
        ? `${Math.floor(ms / hour)}h ago`
        : `${Math.floor(ms / day)}d ago`;
};
