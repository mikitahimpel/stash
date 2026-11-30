import * as SaveLink from "@stash/backend-links/save-link";
import * as UpdateLink from "@stash/backend-links/update-link";
import type * as TabsApi from "@stash/contracts-api/tabs";
import type * as Security from "@stash/contracts-api/security";
import * as Effect from "effect/Effect";
import * as EnqueueCommand from "./commands/enqueue-command.ts";
import * as FindDevice from "./devices/find-device.ts";

// The link is saved through `@stash/backend-links`, which owns the `links` table: an archived tab
// is deduplicated by canonical URL, rate limited and enriched like any other saved link. Copying
// that SQL here would mean a second writer to `links` that could drift from the first.

/**
 * Saves an open tab as a `done` link and, when its device lets Stash control its browser
 * (`Device.mode`, #196), queues a `close-tab` command for it ("Done" on a tab in Open now, #193).
 * On a view-only device Done only saves and marks done, and the answer has no command. A link that was already saved and is still `new` becomes `done` too; one
 * the user has already seen keeps its status, as the cron's auto-done does.
 */
export const archiveTab = Effect.fn("archiveTab")(function* (
  principal: Security.Principal,
  input: TabsApi.ArchiveTab,
) {
  const device = yield* FindDevice.findDevice(input.deviceId);
  const { created: _, ...saved } = yield* SaveLink.saveLink(principal, {
    url: input.url,
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.space === undefined ? {} : { space: input.space }),
  });
  // Through the links feature, so an open Inbox sees the link leave (`GET /events`).
  const link =
    saved.status === "new" ? yield* UpdateLink.updateLink(saved.id, { status: "done" }) : saved;
  const command = yield* EnqueueCommand.enqueueIfControlled(device, {
    kind: "close-tab",
    url: input.url,
  });
  return { link, command } satisfies TabsApi.ArchivedTab;
});
