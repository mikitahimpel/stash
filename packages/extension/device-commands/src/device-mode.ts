import * as Device from "@stash/contracts-domain/device";
import * as Storage from "@stash/ext-platform/browser-storage";
import * as StashApiClient from "@stash/ext-platform/stash-api-client";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

// What Stash may do in this browser (`Device.mode`, #196). The api has the word: the options page
// and Settings change it there, and each command poll reads it back. The last answer is kept in
// storage, so the popup knows it without asking and the poller has it when the api is away.

/** Where the last known mode is kept. */
export const storageKey = "stash/device-mode";

/** The device token belongs to the web session, not to a device, so it has no mode. */
export class NotADeviceError extends Data.TaggedError("NotADeviceError")<{}> {}

const decodeMode = Schema.decodeUnknownOption(Device.DeviceMode);

/** The device id of the saved token, from `GET /auth/me`. */
export const currentDevice = Effect.gen(function* () {
  const client = yield* StashApiClient.StashApiClient;
  const principal = yield* client.auth.me();
  if (principal.kind !== "device") return yield* new NotADeviceError();
  return principal.deviceId;
});

/**
 * The mode this browser last heard. `view` when it never heard one (or storage fails): Stash
 * acts in a browser only once told it may.
 */
export const stored: Effect.Effect<Device.DeviceMode, never, Storage.Storage> = Effect.flatMap(
  Storage.Storage,
  (storage) => storage.get(storageKey),
).pipe(
  Effect.map((value) => Option.getOrElse(Option.flatMap(value, decodeMode), () => "view" as const)),
  Effect.orElseSucceed(() => "view" as const),
);

const keep = (mode: Device.DeviceMode) =>
  Effect.flatMap(Storage.Storage, (storage) => storage.set(storageKey, mode)).pipe(
    Effect.ignore({ log: "Warn", message: "keeping the device mode failed" }),
    Effect.as(mode),
  );

/**
 * Asks the api for the mode of `deviceId` (`GET /devices`) and keeps it. A device the list does
 * not have is treated as `view`.
 */
export const refresh = Effect.fnUntraced(function* (deviceId: Device.DeviceId) {
  const client = yield* StashApiClient.StashApiClient;
  const devices = yield* client.devices.list();
  const mode = devices.find((device) => device.id === deviceId)?.mode ?? "view";
  return yield* keep(mode);
});

/** Sets this browser's mode in Stash (`PATCH /devices/:id`) and keeps it. */
export const set = Effect.fnUntraced(function* (mode: Device.DeviceMode) {
  const deviceId = yield* currentDevice;
  const client = yield* StashApiClient.StashApiClient;
  const device = yield* client.devices.update({ params: { id: deviceId }, payload: { mode } });
  return yield* keep(device.mode);
});
