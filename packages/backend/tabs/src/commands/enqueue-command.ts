import * as Command from "@stash/contracts-domain/command";
import type * as Device from "@stash/contracts-domain/device";
import * as Errors from "@stash/contracts-domain/errors";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FindDevice from "../devices/find-device.ts";
import * as CommandsRepo from "./commands-repo.ts";

/** Whether Stash may act in the device's browser (`Device.mode`, #196). */
export const takesCommands = (device: Device.Device): boolean => device.mode === "control";

/** The answer for a command to a view-only device, worded for the person who sent it. */
export const viewOnly = (device: Device.Device): Errors.Conflict =>
  new Errors.Conflict({
    message:
      `${device.name} is view only, so Stash changes nothing in its browser. ` +
      "To let it, choose Control browser in Settings → Devices & connections.",
  });

/**
 * Queues a pending command for a device that takes commands, and answers `null`, queuing nothing,
 * for a view-only one. For callers that act on a device as a side effect (Done, auto-done).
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
 * device is view only: nothing is queued.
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
