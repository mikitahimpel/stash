/**
 * The sync loop: whenever Safari writes its iCloud Tabs database (watched, debounced), read the
 * iCloud tabs and post the changed snapshots. A slow poll is the fallback for a missed or failed
 * watch. A failed run is logged and the loop keeps going; the next run retries.
 */
import * as CloudTabsReader from "@stash/mac-agent-cloud-tabs/cloud-tabs-reader";
import * as CloudTabsWatcher from "@stash/mac-agent-cloud-tabs/cloud-tabs-watcher";
import { Duration, Effect, Stream } from "effect";
import * as PostSnapshots from "./post-snapshots.ts";

/** One run: read every iCloud device and post what changed. Never fails; errors are logged. */
export const tick = Effect.gen(function* () {
  const devices = yield* CloudTabsReader.CloudTabsReader.use((reader) => reader.read);
  const result = yield* PostSnapshots.SnapshotPoster.use((poster) => poster.post(devices));
  yield* Effect.logInfo("Posted iCloud tabs").pipe(
    Effect.annotateLogs({
      devices: devices.length,
      registered: result.registered.length,
      posted: result.posted.length,
      skipped: result.skipped.length,
    }),
  );
  return result;
}).pipe(
  Effect.tapCause((cause) => Effect.logError("Posting iCloud tabs failed", cause)),
  Effect.option,
);

/** How long the database must be quiet after a write before the agent reads it. */
export const defaultDebounce: Duration.Input = "2 seconds";

/**
 * Runs {@link tick} now, then after every burst of `changes` (once they pause for `debounce`) and
 * once per `interval`, forever, one run at a time.
 */
export const loop = (
  interval: Duration.Input,
  changes: Stream.Stream<void> = Stream.empty,
  debounce: Duration.Input = defaultDebounce,
) =>
  Stream.mergeAll(
    [
      Stream.make(undefined),
      Stream.tick(interval).pipe(Stream.drop(1)),
      changes.pipe(Stream.debounce(debounce)),
    ],
    { concurrency: "unbounded" },
  ).pipe(
    Stream.runForEach(() => tick),
    Effect.andThen(Effect.never),
  );

/** {@link loop} on the database's own changes. */
export const watchLoop = (interval: Duration.Input) =>
  CloudTabsWatcher.CloudTabsWatcher.use((watcher) => loop(interval, watcher.changes));
