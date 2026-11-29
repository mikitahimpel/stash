/**
 * The mac-agent process: wires the Node layers and runs the sync loop of
 * `@stash/mac-agent-tab-sync/sync-loop` (watch Safari's iCloud Tabs database, post what changed).
 *
 * Env:
 * - `STASH_API_URL`: base URL of the Stash API.
 * - `STASH_DEVICE_TOKEN`: the API token of this agent's device, a `pass://` reference resolved by
 *   `pp run`. Never commit it.
 * - `STASH_POLL_INTERVAL`: time between runs without a database write, for example `15 minutes`
 *   (the default).
 * - `STASH_CLOUD_TABS_DB`, `STASH_STATE_FILE`: optional path overrides, see `cloud-tabs-reader.ts`
 *   (`@stash/mac-agent-cloud-tabs`) and `device-map.ts` (`@stash/mac-agent-tab-sync`).
 */
import { NodeFileSystem, NodeHttpClient, NodeRuntime } from "@effect/platform-node";
import { Config, Duration, Effect, Layer } from "effect";
import * as CloudTabsReader from "@stash/mac-agent-cloud-tabs/cloud-tabs-reader";
import * as CloudTabsWatcher from "@stash/mac-agent-cloud-tabs/cloud-tabs-watcher";
import * as DeviceMap from "@stash/mac-agent-tab-sync/device-map";
import * as PostSnapshots from "@stash/mac-agent-tab-sync/post-snapshots";
import * as SyncLoop from "@stash/mac-agent-tab-sync/sync-loop";

const ApiConfig = Config.all({
  baseUrl: Config.String("STASH_API_URL"),
  deviceToken: Config.Redacted("STASH_DEVICE_TOKEN"),
});

const PollInterval = Config.Duration("STASH_POLL_INTERVAL").pipe(
  Config.withDefault(Duration.minutes(15)),
);

const PosterLive = PostSnapshots.layer.pipe(
  Layer.provide(
    Layer.unwrap(Effect.map(ApiConfig, PostSnapshots.clientLayer)).pipe(
      Layer.provide(NodeHttpClient.layerUndici),
    ),
  ),
  Layer.provide(DeviceMap.layerConfig.pipe(Layer.provide(NodeFileSystem.layer))),
);

const program = Effect.gen(function* () {
  const interval = yield* PollInterval;
  yield* Effect.logInfo("mac-agent started").pipe(
    Effect.annotateLogs({ interval: Duration.format(interval) }),
  );
  return yield* SyncLoop.watchLoop(interval);
});

if (import.meta.main) {
  program.pipe(
    Effect.provide(
      Layer.mergeAll(
        PosterLive,
        CloudTabsReader.layerConfig,
        CloudTabsWatcher.layerConfig.pipe(Layer.provide(NodeFileSystem.layer)),
      ),
    ),
    NodeRuntime.runMain,
  );
}
