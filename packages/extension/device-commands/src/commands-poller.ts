import * as Command from "@stash/contracts-domain/command";
import type * as Device from "@stash/contracts-domain/device";
import * as Alarms from "@stash/ext-platform/browser-alarms";
import type * as Storage from "@stash/ext-platform/browser-storage";
import type * as Tabs from "@stash/ext-platform/browser-tabs";
import * as StashApiClient from "@stash/ext-platform/stash-api-client";
import * as Effect from "effect/Effect";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as DeviceMode from "./device-mode.ts";
import * as ExecuteCommand from "./execute-command.ts";

/** The alarm that drives polling. */
export const alarmName = "stash/device-commands";

/** How often the extension asks for pending commands. Firefox allows no less than ~30 seconds. */
export const periodInMinutes = 1;

/** One command the device acked, and how. */
export interface Executed {
  readonly id: Command.CommandId;
  readonly status: ExecuteCommand.Outcome;
}

// The list is decoded one command at a time, so a command of a kind this build doesn't know yet
// (added on the server later) is acked `failed` instead of breaking the whole poll.
const decodeCommand = Schema.decodeUnknownOption(Command.Command);
const decodeId = Schema.decodeUnknownOption(Schema.Struct({ id: Command.CommandId }));

const pendingCommands = Effect.fnUntraced(function* (deviceId: Device.DeviceId) {
  const client = yield* StashApiClient.StashApiClient;
  const response = yield* client.devices.listCommands({
    params: { id: deviceId },
    query: { status: "pending" },
    responseMode: "response-only",
  });
  const body = yield* HttpClientResponse.filterStatusOk(response).pipe(
    Effect.flatMap((ok) => ok.json),
  );
  return Array.isArray(body) ? body : [];
});

const ack = (id: Command.CommandId, status: ExecuteCommand.Outcome) =>
  Effect.flatMap(StashApiClient.StashApiClient, (client) =>
    client.devices.ackCommand({ params: { id }, payload: { status } }),
  ).pipe(
    Effect.as(Option.some<Executed>({ id, status })),
    // `Conflict`: someone else acked it first. Every other failure leaves it pending for the
    // next poll.
    Effect.catch((error) =>
      Effect.as(Effect.logWarning("ack failed", id, error), Option.none<Executed>()),
    ),
  );

// A view-only browser refuses every command (#196): the api queues none for it, so one that
// arrives was queued before the mode changed. It is acked `failed` and nothing runs.
const refuse = (id: Command.CommandId) =>
  Effect.andThen(Effect.logInfo("view only: command refused", id), ack(id, "failed"));

const run = (mode: Device.DeviceMode) => (raw: unknown) =>
  Option.match(decodeCommand(raw), {
    onSome: (command) =>
      mode === "view"
        ? refuse(command.id)
        : Effect.flatMap(ExecuteCommand.execute(command.payload), (status) =>
            ack(command.id, status),
          ),
    onNone: () =>
      Option.match(decodeId(raw), {
        onSome: ({ id }) => ack(id, "failed"),
        onNone: () => Effect.succeedNone,
      }),
  });

/**
 * Reads this device's mode (keeping it for the popup), fetches its pending commands, runs each one
 * in order and acks it `done` or `failed`; a view-only device acks them all `failed` and runs none.
 * Returns the commands it acked. Does nothing until a config is saved on the options page.
 */
export const pollOnce: Effect.Effect<
  ReadonlyArray<Executed>,
  Effect.Error<typeof DeviceMode.currentDevice> | Effect.Error<ReturnType<typeof pendingCommands>>,
  StashApiClient.StashApiClient | Tabs.Tabs | Storage.Storage
> = Effect.gen(function* () {
  const deviceId = yield* DeviceMode.currentDevice;
  // The api may be away while the list still loads; the mode it gave last stands in.
  const mode = yield* DeviceMode.refresh(deviceId).pipe(Effect.catch(() => DeviceMode.stored));
  const commands = yield* pendingCommands(deviceId);
  const acked = yield* Effect.forEach(commands, run(mode));
  return acked.flatMap(Option.toArray);
}).pipe(
  Effect.catchIf(
    (error) => error._tag === "ConfigError" && error.reason === "Missing",
    () => Effect.succeed([]),
  ),
);

/**
 * Polls on start and on every `alarmName` alarm until the layer is released. The alarm is created
 * only when missing, so waking the background page doesn't push the next poll back.
 */
export const layer: Layer.Layer<
  never,
  never,
  Alarms.Alarms | StashApiClient.StashApiClient | Tabs.Tabs | Storage.Storage
> = Layer.effectDiscard(
  Effect.gen(function* () {
    const alarms = yield* Alarms.Alarms;
    // One poll at a time, so an alarm during the start-up poll can't run a command twice.
    const lock = yield* Semaphore.make(1);
    const poll = pollOnce.pipe(
      Effect.ignore({ log: "Warn", message: "polling commands failed" }),
      Semaphore.withPermit(lock),
    );
    yield* alarms.fired.pipe(
      Stream.filter((alarm) => alarm.name === alarmName),
      Stream.runForEach(() => poll),
      Effect.forkScoped,
    );
    const existing = yield* alarms.list.pipe(Effect.orElseSucceed(() => []));
    if (!existing.some((alarm) => alarm.name === alarmName)) {
      yield* alarms
        .create(alarmName, { periodInMinutes })
        .pipe(Effect.ignore({ log: "Warn", message: "creating the commands alarm failed" }));
    }
    yield* Effect.forkScoped(poll);
  }),
);
