// Synthetic devices, tabs and commands in their wire (JSON) form.

export const takenAt = "2026-01-10T12:00:00.000Z";

export const tab = (path: string, openedAt: string | null = "2026-01-10T11:00:00.000Z") => ({
  url: `https://example.com/${path}`,
  title: `Example ${path}` as string | null,
  openedAt,
  lastSeenAt: takenAt,
});

/** A tab in a window (or Zen space), last active at `lastActiveAt`. */
export const windowTab = (
  path: string,
  window: { readonly id: string; readonly name?: string },
  lastActiveAt?: string,
) => ({
  ...tab(path),
  window,
  ...(lastActiveAt === undefined ? {} : { lastActiveAt }),
});

export const device = (
  id: string,
  name = `Device ${id}`,
  mode: "view" | "control" = "control",
) => ({
  id,
  name,
  kind: "zen",
  mode,
  createdAt: "2026-01-01T00:00:00.000Z",
});

/** The entry of a device whose user keeps Stash out of its browser (`mode: "view"`, #196). */
export const viewOnly = <A extends { readonly device: ReturnType<typeof device> }>(
  entry: A,
): A => ({
  ...entry,
  device: { ...entry.device, mode: "view" },
});

/**
 * The entry of a device that stopped reporting (#224): the api calls it silent, last in touch at
 * `lastSeenAt`.
 */
export const silent = <A extends { readonly device: ReturnType<typeof device> }>(
  entry: A,
  lastSeenAt = "2025-11-22T09:00:00.000Z",
): A & { readonly silent: true; readonly lastSeenAt: string } => ({
  ...entry,
  silent: true,
  lastSeenAt,
});

export const deviceTabs = (
  id: string,
  tabs: ReadonlyArray<
    (ReturnType<typeof tab> | ReturnType<typeof windowTab>) & {
      readonly space?: { readonly name: string; readonly color?: string };
    }
  > | null,
  at = takenAt,
  saved: ReadonlyArray<{ url: string; linkId: string; imageUrl: string | null }> = [],
) => ({
  device: device(id),
  snapshot: tabs === null ? null : { deviceId: id, takenAt: at, tabs },
  saved,
});

/** A `tabs.updated` event of the live stream, as its JSON text. */
export const tabsUpdated = (entry: ReturnType<typeof deviceTabs>, at = takenAt) =>
  JSON.stringify({
    type: "tabs.updated",
    at,
    device: entry.device,
    snapshot: entry.snapshot,
    saved: entry.saved,
  });

export const allTabs = (...devices: ReadonlyArray<ReturnType<typeof deviceTabs>>) => ({
  devices,
});

export const command = (deviceId: string, url: string) => ({
  id: `command-${deviceId}`,
  deviceId,
  payload: { kind: "close-tab", url },
  status: "pending",
  createdAt: takenAt,
  completedAt: null,
});

/** A saved link in its wire form. */
export const link = (
  id: string,
  url: string,
  fields: { readonly title?: string | null; readonly imageUrl?: string | null } = {},
) => ({
  id,
  url,
  canonicalUrl: null,
  title: fields.title ?? null,
  status: "new",
  type: null,
  summary: null,
  language: null,
  tags: [],
  sourceDeviceId: null,
  createdAt: takenAt,
  imageUrl: fields.imageUrl ?? null,
  author: null,
  enrichedAt: null,
});

export const linksPage = (...items: ReadonlyArray<ReturnType<typeof link>>) => ({
  items,
  nextCursor: null,
});

export const markedDone = (deviceId: string, url: string, title: string | null) => ({
  link: { ...link("link-1", url, { title }), status: "done", sourceDeviceId: deviceId },
  command: command(deviceId, url),
});
