import type * as Space from "@stash/contracts-domain/space";
import * as DeviceMode from "@stash/ext-device-commands/device-mode";
import * as Spaces from "@stash/ext-platform/browser-spaces";
import * as Tabs from "@stash/ext-platform/browser-tabs";
import * as Storage from "@stash/ext-platform/browser-storage";
import * as ExtensionPages from "@stash/ext-platform/extension-pages";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

// What the popup opens. Each action ends by closing the popup, also when the browser call failed:
// there is nothing more to do in it.

const thenClose = <R>(effect: Effect.Effect<void, unknown, R>) =>
  effect.pipe(
    Effect.ignore({ log: "Warn" }),
    Effect.andThen(Effect.flatMap(ExtensionPages.ExtensionPages, (pages) => pages.closeCurrent)),
  );

const isAt = (origin: string) => (tab: Tabs.Tab) =>
  tab.url !== null && (tab.url === origin || tab.url.startsWith(`${origin}/`));

/**
 * Opens the web app: switches to a Stash tab when one is open (the current window's first), and
 * opens a new tab otherwise.
 */
export const openStash = (webOrigin: string) =>
  thenClose(
    Effect.gen(function* () {
      const tabs = yield* Tabs.Tabs;
      const here = yield* tabs.query({ currentWindow: true });
      const open = here.find(isAt(webOrigin)) ?? (yield* tabs.query()).find(isAt(webOrigin));
      yield* open === undefined ? tabs.open(`${webOrigin}/`) : tabs.focus(open.id);
    }),
  );

/** The web app's search page for `query`. */
export const searchUrl = (webOrigin: string, query: string): string =>
  `${webOrigin}/search?q=${encodeURIComponent(query.trim())}`;

/** Opens the search for `query` in a new tab. A blank query just opens Stash. */
export const search = (webOrigin: string, query: string) =>
  query.trim() === ""
    ? openStash(webOrigin)
    : thenClose(Effect.flatMap(Tabs.Tabs, (tabs) => tabs.open(searchUrl(webOrigin, query))));

/**
 * Opens a saved link in a new tab. When this browser lets Stash control it (`Device.mode`, #196)
 * the tab goes into the link's space: its tab group, created when there is none.
 */
export const openLink = (url: string, space: Space.Space | null = null) =>
  thenClose(
    Effect.gen(function* () {
      const mode = yield* DeviceMode.stored;
      if (mode === "control") return yield* (yield* Spaces.OpenInSpace).open(url, space);
      return yield* (yield* Tabs.Tabs).open(url);
    }),
  );

/**
 * The `browser.storage.local` key where the popup asks the options page to start pairing as it
 * opens (the time of the ask, epoch ms), so Connect in the popup is one click.
 */
export const connectRequestKey = "stash/popup/connect-request";

/**
 * How long an ask to pair stays good. The options page opens within a second; an ask it never
 * took (the page failed to open) must not start a pairing when the user opens it later.
 */
export const connectRequestMillis = 60_000;

/**
 * Starts pairing: asks the options page to pair (`connectRequestKey`) and opens it, where the
 * pairing flow runs. It can't run in the popup, which closes as soon as the approval tab opens.
 */
export const connect = thenClose(
  Effect.gen(function* () {
    const storage = yield* Storage.Storage;
    yield* storage.set(connectRequestKey, yield* Clock.currentTimeMillis);
    yield* (yield* ExtensionPages.ExtensionPages).openOptions;
  }),
);

/**
 * Whether the popup asked to pair less than `connectRequestMillis` ago. The ask is taken: a
 * second call answers `false`. Never fails.
 */
export const takeConnectRequest: Effect.Effect<boolean, never, Storage.Storage> = Effect.gen(
  function* () {
    const storage = yield* Storage.Storage;
    const asked = yield* storage.get(connectRequestKey);
    if (Option.isNone(asked)) return false;
    yield* storage.remove(connectRequestKey);
    const at = asked.value;
    const now = yield* Clock.currentTimeMillis;
    return typeof at === "number" && now - at >= 0 && now - at < connectRequestMillis;
  },
).pipe(Effect.orElseSucceed(() => false));
