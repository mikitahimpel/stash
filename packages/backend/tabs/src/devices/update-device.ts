import type * as DevicesApi from "@stash/contracts-api/devices";
import * as Security from "@stash/contracts-api/security";
import type * as Device from "@stash/contracts-domain/device";
import * as Errors from "@stash/contracts-domain/errors";
import * as LinkEvents from "@stash/backend-platform/link-events";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as DeviceAccess from "../device-access.ts";
import * as DevicesRepo from "./devices-repo.ts";
import * as FindDevice from "./find-device.ts";

/**
 * Sends `device.updated`, so Open now and Settings elsewhere show what the device allows now.
 * Never fails: a stream that misses it only shows the old mode until the next answer.
 */
const publish = (device: Device.Device) =>
  Effect.gen(function* () {
    const user = yield* Security.CurrentUser;
    const events = yield* LinkEvents.LinkEvents;
    yield* events.publish(user.id, { type: "device.updated", at: yield* DateTime.now, device });
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(`device events: ${device.id} was not published`, cause),
    ),
  );

/**
 * Sets the device's mode (#196): `view` or `control`. The signed-in user may change any of their
 * devices, a device token only its own.
 */
export const updateDevice = Effect.fn("updateDevice")(function* (
  principal: Security.Principal,
  id: Device.DeviceId,
  input: DevicesApi.UpdateDevice,
) {
  yield* FindDevice.findDevice(id);
  yield* DeviceAccess.authorizeDeviceUpdate(principal, id);
  const repo = yield* DevicesRepo.DevicesRepo;
  const updated = yield* repo.setMode(id, input.mode);
  // Deleted between the read and the write: the same answer as for a device that never was.
  const device = yield* Effect.fromOption(updated).pipe(
    Effect.mapError(() => new Errors.NotFound({ resource: "device", id })),
  );
  yield* publish(device);
  return device;
});
