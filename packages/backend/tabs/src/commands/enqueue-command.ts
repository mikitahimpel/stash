import * as Command from "@stash/contracts-domain/command";
import type * as Device from "@stash/contracts-domain/device";
import * as Errors from "@stash/contracts-domain/errors";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FindDevice from "../devices/find-device.ts";
import * as CommandsRepo from "./commands-repo.ts";

/**
 * Whether the device asks for commands at all: only a browser with the extension does. The Mac
 * agent (and the iPhone whose tabs it posts) only reports tabs, so a command to it would wait
 * forever, whatever its mode (migration 0029 left the old ones in `control`).
 */
export const pollsCommands = (device: Device.Device): boolean => device.kind === "zen";

/** Whether Stash may act in the device's browser: it polls commands and its mode allows it. */
export const takesCommands = (device: Device.Device): boolean =>
  pollsCommands(device) && device.mode === "control";

/** The answer for a command to a device that takes none, worded for the person who sent it. */
export const viewOnly = (device: Device.Device): Errors.Conflict =>
  new Errors.Conflict({
    message: pollsCommands(device)
      ? `${device.name} is view only, so Stash changes nothing in its browser. ` +
        "To let it, choose Control browser in Settings → Devices & connections."
      : `${device.name} only reports its tabs, so Stash can't change anything in it.`,
  });

/**
 * Queues a pending command for a device that takes commands, and answers `null`, queuing nothing,
 * for one that doesn't (view only, or a device that never polls). For callers that act on a device as a side effect (Done, auto-done).
 */
export const enqueueIfControlled = Effect.fn("enqueueIfControlled")(function* (
  device: Device.Device,
  payload: Command.CommandPayload,
) {
  if (!takesCommands(device)) return null;
  const repo = yield* CommandsRepo.CommandsRepo;
  const command: Command.Command = {
    id: Command.CommandId.make(crypto.randomUUID()),
    deviceId: device.id,
    payload,
    status: "pending",
    createdAt: yield* DateTime.now,
    completedAt: null,
  };
  yield* repo.insert(command);
  return command;
});

/**
 * Queues a pending command for the device, which picks it up on its next poll. `Conflict` when the
 * device takes no commands: nothing is queued.
 */
export const enqueueCommand = Effect.fn("enqueueCommand")(function* (
  deviceId: Device.DeviceId,
  payload: Command.CommandPayload,
) {
  const device = yield* FindDevice.findDevice(deviceId);
  const command = yield* enqueueIfControlled(device, payload);
  if (command === null) return yield* viewOnly(device);
  return command;
});
