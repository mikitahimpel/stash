import * as Command from "@stash/contracts-domain/command";
import * as Device from "@stash/contracts-domain/device";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import * as ErrorStatuses from "./error-statuses.ts";
import * as Security from "./security.ts";

export const RegisterDevice = Schema.Struct({
  name: Device.DeviceName,
  kind: Device.DeviceKind,
}).annotate({ identifier: "RegisterDevice" });
export type RegisterDevice = typeof RegisterDevice.Type;

/** The body of `PATCH /devices/:id`: what the device's user may change about it. */
export const UpdateDevice = Schema.Struct({
  mode: Device.DeviceMode,
}).annotate({ identifier: "UpdateDevice" });
export type UpdateDevice = typeof UpdateDevice.Type;

export const ListCommandsQuery = Schema.Struct({
  status: Schema.optionalKey(Command.CommandStatus),
}).annotate({ identifier: "ListCommandsQuery" });
export type ListCommandsQuery = typeof ListCommandsQuery.Type;

/** How a device reports a command's outcome. */
export const AckCommand = Schema.Struct({
  status: Schema.Literals(["done", "failed"]),
}).annotate({ identifier: "AckCommand" });
export type AckCommand = typeof AckCommand.Type;

const DeviceIdParams = { id: Device.DeviceId };

export class DevicesGroup extends HttpApiGroup.make("devices")
  .add(
    HttpApiEndpoint.get("list", "/devices", {
      success: Schema.Array(Device.Device),
    }),
    // What each device did last (token use, save, tabs snapshot), for the Connect page's status.
    HttpApiEndpoint.get("activity", "/devices/activity", {
      success: Schema.Array(Device.DeviceActivity),
    }),
    HttpApiEndpoint.post("register", "/devices", {
      payload: RegisterDevice,
      success: Device.Device.pipe(HttpApiSchema.status(201)),
    }),
    // Sets the device's mode (#196) and sends `device.updated` on the live stream. The signed-in
    // user may change any of their devices, a device token only its own (`Forbidden` otherwise).
    HttpApiEndpoint.patch("update", "/devices/:id", {
      params: DeviceIdParams,
      payload: UpdateDevice,
      success: Device.Device,
      error: [ErrorStatuses.NotFound, ErrorStatuses.Forbidden],
    }),
    // Removes the device with its tokens, open tabs and commands; its saved links stay. Only the
    // signed-in user may (`Forbidden` for an API token).
    HttpApiEndpoint.delete("remove", "/devices/:id", {
      params: DeviceIdParams,
      success: HttpApiSchema.NoContent,
      error: [ErrorStatuses.NotFound, ErrorStatuses.Forbidden],
    }),
    // `Conflict` when the device is view only (`Device.mode`): Stash changes nothing in it, and the
    // message says how to let it.
    HttpApiEndpoint.post("sendCommand", "/devices/:id/commands", {
      params: DeviceIdParams,
      payload: Command.CommandPayload,
      success: Command.Command.pipe(HttpApiSchema.status(201)),
      error: [ErrorStatuses.NotFound, ErrorStatuses.Conflict],
    }),
    // Devices poll this with `?status=pending`. `Forbidden` when a device token asks for another
    // device's commands.
    HttpApiEndpoint.get("listCommands", "/devices/:id/commands", {
      params: DeviceIdParams,
      query: ListCommandsQuery,
      success: Schema.Array(Command.Command),
      error: [ErrorStatuses.NotFound, ErrorStatuses.Forbidden],
    }),
    // `Conflict` when the command is no longer pending. `Forbidden` when a device token acks
    // another device's command.
    HttpApiEndpoint.post("ackCommand", "/commands/:id/ack", {
      params: { id: Command.CommandId },
      payload: AckCommand,
      success: Command.Command,
      error: [ErrorStatuses.NotFound, ErrorStatuses.Forbidden, ErrorStatuses.Conflict],
    }),
  )
  .middleware(Security.Authorization) {}
