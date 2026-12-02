import * as SaveAllAndClose from "@stash/ext-capture/save-all-and-close";
import * as SaveCurrentTab from "@stash/ext-capture/save-current-tab";
import * as CommandsPoller from "@stash/ext-device-commands/commands-poller";
import * as ExtensionPages from "@stash/ext-platform/extension-pages";
import * as Tabs from "@stash/ext-platform/browser-tabs";
import * as Live from "@stash/ext-platform/live";
import * as TabSync from "@stash/ext-tab-sync/tab-sync";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { defineBackground } from "wxt/utils/define-background";

/** The page the `save-all-and-close` command opens to confirm (`entrypoints/save-all-and-close/`). */
export const saveAllConfirmPage = "/save-all-and-close.html";

/**
 * First run: a fresh install opens the options page, where the browser is connected to Stash. The
 * listener starts at once, so the browser sees it before the page's first `await`.
 */
export const firstRun: Layer.Layer<never, never, ExtensionPages.ExtensionPages> =
  Layer.effectDiscard(
    Effect.gen(function* () {
      const pages = yield* ExtensionPages.ExtensionPages;
      yield* Effect.forkScoped(
        Stream.runForEach(pages.installed, () => Effect.ignore(pages.openOptions, { log: "Warn" })),
        { startImmediately: true },
      );
    }),
  );

/**
 * Everything the background page runs. Each feature package (`@stash/ext-capture`,
 * `@stash/ext-tab-sync`, `@stash/ext-device-commands`) merges its layer in here.
 */
export const layer: Layer.Layer<never, never, Live.Services> = Layer.mergeAll(
  SaveCurrentTab.layer,
  SaveAllAndClose.layer({ confirmPage: saveAllConfirmPage }),
  CommandsPoller.layer,
  TabSync.layer(),
  firstRun,
);

/**
 * What the Safari build runs on iPhone: tab sync alone. The phone reports its own tabs as its
 * `ios` device, with the token the iPhone app signed in with (`Live.layerSafari`). It saves
 * nothing (the share sheet does), takes no commands (only a `zen` device asks for them) and has
 * no options page to open.
 */
export const safariLayer: Layer.Layer<never, never, Live.Services> = TabSync.layer();

/** `features` on top of the platform services, running until the background page unloads. */
export const main = (
  platform: Layer.Layer<Live.Services>,
  features: Layer.Layer<never, never, Live.Services> = layer,
): Effect.Effect<never> => Layer.launch(features.pipe(Layer.provide(platform)));

export default defineBackground({
  // Safari on iPhone refuses a persistent background page. It unloads the page when idle and
  // wakes it for the events it listens to.
  persistent: { safari: false },
  main: () => {
    if (import.meta.env.BROWSER === "safari") {
      Tabs.wakeOnTabChanges();
      Effect.runFork(main(Live.layerSafari, safariLayer));
      return;
    }
    Effect.runFork(main(Live.layer));
  },
});
