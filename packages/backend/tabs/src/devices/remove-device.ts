import * as Security from "@stash/contracts-api/security";
import type * as Device from "@stash/contracts-domain/device";
import * as Errors from "@stash/contracts-domain/errors";
import * as Effect from "effect/Effect";
import * as DevicesRepo from "./devices-repo.ts";

/**
 * Removes one of the signed-in user's devices (Settings → Devices, #224), with its tokens, open
 * tabs and commands; its saved links stay. A device token may not remove a device, not even its
 * own: it would cut off the browser it runs in without its user asking.
 */
export const removeDevice = Effect.fn("removeDevice")(function* (id: Device.DeviceId) {
  const principal = yield* Security.CurrentPrincipal;
  if (principal.kind !== "user") {
    return yield* new Errors.Forbidden({ message: "Only the signed-in user may remove a device" });
  }
  const removed = yield* DevicesRepo.DevicesRepo.use((repo) => repo.remove(id));
  if (!removed) return yield* new Errors.NotFound({ resource: "device", id });
});
