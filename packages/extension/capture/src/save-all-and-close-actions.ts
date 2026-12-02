import type * as Live from "@stash/ext-platform/live";
import * as Effect from "effect/Effect";
import type * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as SaveAllAndClose from "./save-all-and-close.ts";

/**
 * What the "Save all & close" page can ask for: its props. A type, not an interface, because
 * `createApp` takes props only as a record, which an interface is not assignable to.
 */
export type Actions = {
  /** The plan for the target the command stored, `null` when there is none or it failed. */
  readonly load: () => Promise<SaveAllAndClose.Plan | null>;
  /** Saves and closes the stored target's tabs, `null` when there is none or it failed. */
  readonly confirm: () => Promise<SaveAllAndClose.Outcome | null>;
  /** Forgets the target and closes the popup window. */
  readonly close: () => Promise<void>;
};

/** The page's actions on `runtime`: the live platform in the page. */
export const make = (runtime: ManagedRuntime.ManagedRuntime<Live.Services, never>): Actions => ({
  load: () =>
    runtime.runPromise(
      SaveAllAndClose.pending.pipe(
        Effect.map(Option.getOrNull),
        Effect.orElseSucceed(() => null),
      ),
    ),
  confirm: () =>
    runtime.runPromise(
      SaveAllAndClose.confirm.pipe(
        Effect.map(Option.getOrNull),
        Effect.orElseSucceed(() => null),
      ),
    ),
  close: () => runtime.runPromise(SaveAllAndClose.dismiss.pipe(Effect.ignore)),
});
