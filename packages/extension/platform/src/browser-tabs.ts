import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { BrowserError, tryCall } from "./browser-error.ts";

/**
 * An open tab. Only the fields features need, so the Safari port can fill the same shape.
 *
 * `url` and `title` are `null` when the browser withholds them (privileged pages such as
 * `about:` URLs). `hidden` tabs exist but are not shown in the tab strip.
 */
export interface Tab {
  readonly id: number;
  readonly windowId: number;
  readonly url: string | null;
  readonly title: string | null;
  /** The page's icon, when the browser has one. It may be a `data:` URL. */
  readonly favIconUrl: string | null;
  readonly active: boolean;
  readonly pinned: boolean;
  readonly hidden: boolean;
  /** The tab is in a private window. */
  readonly incognito: boolean;
  /** When the tab was last active, in epoch milliseconds, if the browser reports it. */
  readonly lastAccessed: number | null;
  /** The tab group the tab is in, `null` when it is in none or the browser has no groups. */
  readonly groupId: number | null;
  /**
   * The container (contextual identity) the tab is in, `null` for the default and private cookie
   * stores and in a browser without containers.
   */
  readonly containerId: string | null;
}

/** Which tabs to return. Every field that is set must match. */
export interface TabsFilter {
  readonly windowId?: number;
  /** `true`: only tabs in the window that is focused (or was focused last). */
  readonly currentWindow?: boolean;
  readonly active?: boolean;
  readonly pinned?: boolean;
  readonly hidden?: boolean;
}

/**
 * The browser's tabs (`browser.tabs`).
 */
export class Tabs extends Context.Service<
  Tabs,
  {
    /** Every tab that matches `filter`, in window and tab-strip order. */
    readonly query: (filter?: TabsFilter) => Effect.Effect<ReadonlyArray<Tab>, BrowserError>;
    /** The active tab of the current window, if there is one. */
    readonly current: Effect.Effect<Option.Option<Tab>, BrowserError>;
    /** Closes the tabs. Closing a tab that no longer exists fails. */
    readonly remove: (ids: ReadonlyArray<number>) => Effect.Effect<void, BrowserError>;
    /** Opens `url` in a new, active tab of the current window. */
    readonly open: (url: string) => Effect.Effect<void, BrowserError>;
    /** Switches to the tab and brings its window to the front. */
    readonly focus: (id: number) => Effect.Effect<void, BrowserError>;
    /** Opens a blank tab (the browser's new tab page) at the end of the window. */
    readonly createBlank: (windowId: number) => Effect.Effect<Tab, BrowserError>;
    /**
     * Emits whenever the set of open tabs may have changed: a tab was opened, closed, moved,
     * attached to another window, activated, shown or hidden, its URL, title, icon or group
     * changed or it finished loading, a tab group or a container was renamed or removed, or a
     * window was closed. Bursts are not coalesced. Run it when the background page starts, like
     * `Alarms.fired`.
     */
    readonly changed: Stream.Stream<void>;
  }
>()("@stash/ext-platform/Tabs") {}

// Firefox names the cookie stores of containers `firefox-container-<n>`; the others
// (`firefox-default`, `firefox-private`) are no container.
const containerPrefix = "firefox-container-";

const containerOf = (cookieStoreId: string | undefined): string | null =>
  cookieStoreId?.startsWith(containerPrefix) === true ? cookieStoreId : null;

const fromBrowser = (tab: browser.tabs.Tab): Option.Option<Tab> =>
  tab.id === undefined || tab.id === browser.tabs.TAB_ID_NONE || tab.windowId === undefined
    ? Option.none()
    : Option.some({
        id: tab.id,
        windowId: tab.windowId,
        url: tab.url ?? null,
        title: tab.title ?? null,
        favIconUrl: tab.favIconUrl ?? null,
        active: tab.active,
        pinned: tab.pinned,
        hidden: tab.hidden ?? false,
        incognito: tab.incognito === true,
        lastAccessed: tab.lastAccessed ?? null,
        // Firefox marks "no group" with `TAB_GROUP_ID_NONE`, which is -1.
        groupId: tab.groupId === undefined || tab.groupId < 0 ? null : tab.groupId,
        containerId: containerOf(tab.cookieStoreId),
      });

const queryInfo = (filter: TabsFilter): browser.tabs._QueryQueryInfo => {
  const info: browser.tabs._QueryQueryInfo = {};
  if (filter.windowId !== undefined) info.windowId = filter.windowId;
  if (filter.currentWindow !== undefined) info.currentWindow = filter.currentWindow;
  if (filter.active !== undefined) info.active = filter.active;
  if (filter.pinned !== undefined) info.pinned = filter.pinned;
  if (filter.hidden !== undefined) info.hidden = filter.hidden;
  return info;
};

// The `tabs.onUpdated` fields that change what a snapshot of the open tabs holds.
const relevantUpdate = (change: browser.tabs._OnUpdatedChangeInfo) =>
  change.url !== undefined ||
  change.title !== undefined ||
  change.hidden !== undefined ||
  change.pinned !== undefined ||
  change.favIconUrl !== undefined ||
  // Firefox 139+ reports a tab moving into or out of a group; the bundled types predate it.
  (change as { readonly groupId?: number }).groupId !== undefined ||
  change.status === "complete";

// Safari leaves some of these out (on iPhone there is no window to close), so a missing event is
// skipped rather than throwing on `addListener` and ending the stream.
const tabEvents = (): ReadonlyArray<WebExtEvent<() => void>> =>
  [
    browser.tabs.onCreated,
    browser.tabs.onRemoved,
    browser.tabs.onMoved,
    browser.tabs.onAttached,
    browser.tabs.onReplaced,
    browser.tabs.onActivated,
    browser.tabs.onUpdated,
    browser.windows?.onRemoved,
  ].filter((event) => event !== undefined) as ReadonlyArray<WebExtEvent<() => void>>;

/**
 * Registers do-nothing listeners for the tab events, synchronously. Safari on iPhone runs a
 * non-persistent background page and wakes it only for events that had a listener when the page
 * first ran; `changed` subscribes later, after the Effect runtime has started. Call this at the top
 * of the background entrypoint, before anything asynchronous. The page then wakes on a tab change,
 * and tab sync sends a snapshot as it starts.
 */
export const wakeOnTabChanges = (): void => {
  const noop = () => {};
  for (const event of tabEvents()) event.addListener(noop);
};

const changed = Stream.callback<void>((queue) => {
  const notify = () => Queue.offerUnsafe(queue, undefined);
  const onUpdated = (_id: number, change: browser.tabs._OnUpdatedChangeInfo) => {
    if (relevantUpdate(change)) notify();
  };
  const events = tabEvents().filter((event) => event !== browser.tabs.onUpdated);
  // A group renamed or recolored changes the space of its tabs. Older browsers have no groups.
  const groups = "tabGroups" in browser ? browser.tabGroups : undefined;
  const groupEvents = (
    groups === undefined ? [] : [groups.onUpdated, groups.onRemoved]
  ) as ReadonlyArray<WebExtEvent<() => void>>;
  // A container renamed changes the space of its tabs too. Without the API there are none.
  const containers = "contextualIdentities" in browser ? browser.contextualIdentities : undefined;
  const containerEvents = (
    containers === undefined ? [] : [containers.onUpdated, containers.onRemoved]
  ) as ReadonlyArray<WebExtEvent<() => void>>;
  const listened = [...events, ...groupEvents, ...containerEvents];
  return Effect.acquireRelease(
    Effect.sync(() => {
      for (const event of listened) event.addListener(notify);
      browser.tabs.onUpdated.addListener(onUpdated);
    }),
    () =>
      Effect.sync(() => {
        for (const event of listened) event.removeListener(notify);
        browser.tabs.onUpdated.removeListener(onUpdated);
      }),
  );
});

const query = (filter: TabsFilter = {}) =>
  Effect.map(
    tryCall("tabs.query", () => browser.tabs.query(queryInfo(filter))),
    (tabs) => tabs.flatMap((tab) => Option.toArray(fromBrowser(tab))),
  );

/**
 * The live service, backed by `browser.tabs`. Needs the `tabs` permission for `url` and `title`.
 */
export const layer: Layer.Layer<Tabs> = Layer.succeed(Tabs)({
  query,
  current: Effect.map(query({ active: true, currentWindow: true }), (tabs) =>
    Option.fromNullishOr(tabs[0]),
  ),
  remove: (ids) =>
    ids.length === 0 ? Effect.void : tryCall("tabs.remove", () => browser.tabs.remove([...ids])),
  open: (url) =>
    tryCall("tabs.create", () => browser.tabs.create({ url, active: true })).pipe(Effect.asVoid),
  focus: (id) =>
    tryCall("tabs.update", () => browser.tabs.update(id, { active: true })).pipe(
      Effect.flatMap((tab) =>
        tab.windowId === undefined
          ? Effect.void
          : tryCall("windows.update", () =>
              browser.windows.update(tab.windowId!, { focused: true }),
            ),
      ),
      Effect.asVoid,
    ),
  createBlank: (windowId) =>
    tryCall("tabs.create", () => browser.tabs.create({ windowId, active: false })).pipe(
      Effect.flatMap((tab) =>
        Option.match(fromBrowser(tab), {
          onNone: () => Effect.fail(new BrowserError({ api: "tabs.create", cause: "No tab id" })),
          onSome: Effect.succeed,
        }),
      ),
    ),
  changed,
});
