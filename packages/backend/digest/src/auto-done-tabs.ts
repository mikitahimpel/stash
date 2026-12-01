import * as SaveLinksBatch from "@stash/backend-links/save-links-batch";
import * as UpdateLink from "@stash/backend-links/update-link";
import * as StashConfig from "@stash/backend-platform/stash-config";
import * as CommandsRepo from "@stash/backend-tabs/commands-repo";
import * as DeviceSilence from "@stash/backend-tabs/device-silence";
import * as DevicesRepo from "@stash/backend-tabs/devices-repo";
import * as EnqueueCommand from "@stash/backend-tabs/enqueue-command";
import * as OpenTabsRepo from "@stash/backend-tabs/open-tabs-repo";
import type * as Tab from "@stash/contracts-domain/tab";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

// Links are saved through `@stash/backend-links` and commands queued through
// `@stash/backend-tabs`, which own those tables. Saving is not rate limited: the cron is not a
// client. A tab stays in `open_tabs` until its device reports a new snapshot, so a tab that already
// has a pending `close-tab` command is skipped instead of being marked done again.

/** When the tab was opened, or first seen if its device does not report that. */
const openedAt = (tab: Tab.OpenTab): DateTime.Utc => tab.openedAt ?? tab.lastSeenAt;

/**
 * Marks done the current user's tabs open on `zen` devices that let Stash control their browser
 * (`Device.mode`; a view-only device is left alone, #196) for longer than `archiveAfterDays`
 * (the name of the setting is older than #193, when this was "auto-archive"): each becomes a
 * `done` link (a link that was already saved and is still `new` becomes `done` too; one the user
 * has already seen keeps its status) and gets a `close-tab` command for its device. A silent
 * device (`DeviceSilence`, #224) is left alone too: its snapshot may be out of date, and every tab
 * in it only grows older. Returns how many tabs it closed.
 */
export const autoDoneTabs = Effect.fn("autoDoneTabs")(function* () {
  const config = yield* StashConfig.StashConfig;
  const openTabs = yield* OpenTabsRepo.OpenTabsRepo;
  const commands = yield* CommandsRepo.CommandsRepo;
  const now = yield* DateTime.now;
  const cutoff = DateTime.subtract(now, { days: config.archiveAfterDays });
  const contacts = yield* DevicesRepo.DevicesRepo.use((repo) => repo.activity);
  const lastSeenAt = new Map(contacts.map((contact) => [contact.deviceId, contact.lastSeenAt]));

  let closed = 0;
  for (const { device, snapshot } of yield* openTabs.listAll) {
    if (device.kind !== "zen" || !EnqueueCommand.takesCommands(device)) continue;
    if (snapshot === null) continue;
    const silent = DeviceSilence.isSilent({
      kind: device.kind,
      tabsTakenAt: snapshot.takenAt,
      lastSeenAt: lastSeenAt.get(device.id) ?? null,
      now,
    });
    if (silent) continue;
    const closing = new Set(
      (yield* commands.listByDevice(device.id, "pending")).flatMap((command) =>
        command.payload.kind === "close-tab" ? [command.payload.url] : [],
      ),
    );
    const stale = new Map<string, Tab.OpenTab>();
    for (const tab of snapshot.tabs) {
      if (DateTime.isLessThan(openedAt(tab), cutoff) && !closing.has(tab.url)) {
        if (!stale.has(tab.url)) stale.set(tab.url, tab);
      }
    }
    if (stale.size === 0) continue;

    const tabs = [...stale.values()];
    const saved = yield* SaveLinksBatch.saveLinks(
      { kind: "device", deviceId: device.id },
      tabs.map((tab) => ({
        url: tab.url,
        ...(tab.title === null ? {} : { title: tab.title }),
        ...(tab.space === undefined ? {} : { space: tab.space }),
      })),
    );
    for (const link of saved) {
      // Through the links feature, so an open page sees the link leave its feed (`GET /events`).
      // A link deleted since the save a moment ago has nothing left to mark.
      if (link.status === "new") {
        yield* UpdateLink.updateLink(link.id, { status: "done" }).pipe(
          Effect.catchTag("NotFound", () => Effect.void),
        );
      }
    }
    for (const tab of tabs) {
      yield* EnqueueCommand.enqueueIfControlled(device, { kind: "close-tab", url: tab.url });
    }
    closed += tabs.length;
  }
  yield* Effect.log(`auto-done: closed ${closed} tabs older than ${config.archiveAfterDays} days`);
  return closed;
});
