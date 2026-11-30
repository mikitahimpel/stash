import * as Space from "@stash/contracts-domain/space";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { type BrowserError, tryCall } from "./browser-error.ts";
import * as Tabs from "./browser-tabs.ts";
import * as Workspaces from "./browser-workspaces.ts";

/** A tab group as the browser keeps it. `title` is empty or absent for a group without a name. */
export interface TabGroup {
  readonly id: number;
  readonly title: string | null;
  readonly color: string | null;
}

/** Where `TabGroups.openIn` puts a new tab: a group that exists, or a new one for a space. */
export type GroupTarget =
  | { readonly _tag: "Existing"; readonly groupId: number }
  | { readonly _tag: "New"; readonly space: Space.Space };

/**
 * The browser's tab groups: `browser.tabGroups` in Firefox 138+ (and Zen builds on it). A browser
 * without the API has no groups, so every lookup answers none. A Chrome build provides its own
 * layer over `chrome.tabGroups` and `chrome.tabs.group`, which have the same shape.
 */
export class TabGroups extends Context.Service<
  TabGroups,
  {
    /** The groups with these ids that still exist. A group that is gone is left out. */
    readonly get: (ids: ReadonlyArray<number>) => Effect.Effect<ReadonlyArray<TabGroup>>;
    /** Whether this browser can group tabs. Without it, `findByName` finds none. */
    readonly available: boolean;
    /**
     * The group of the current window named `name`, ignoring case (two names are one space when
     * they match so), or none.
     */
    readonly findByName: (name: string) => Effect.Effect<Option.Option<TabGroup>>;
    /** Opens `url` in a new active tab inside the target group, creating it when it is new. */
    readonly openIn: (url: string, target: GroupTarget) => Effect.Effect<void, BrowserError>;
  }
>()("@stash/ext-platform/TabGroups") {}

/**
 * Opens a saved link in its space (#196): the tab group of that name, created when the window has
 * none, and a plain new tab when the link has no space or the browser has no groups. Zen exposes
 * no WebExtension API for its workspaces yet (see `Workspaces`), so a workspace is reached as its
 * tab group until it does; then only this layer changes.
 */
export class OpenInSpace extends Context.Service<
  OpenInSpace,
  {
    readonly open: (url: string, space: Space.Space | null) => Effect.Effect<void, BrowserError>;
  }
>()("@stash/ext-platform/OpenInSpace") {}

/**
 * The space a tab is in: what the user named in the browser to keep tabs apart. Features ask this
 * and never look at workspaces or groups themselves.
 */
export class SpaceOf extends Context.Service<
  SpaceOf,
  {
    /** The space of each tab, by tab id. A tab in no space is not in the map. */
    readonly spaces: (
      tabs: ReadonlyArray<Tabs.Tab>,
    ) => Effect.Effect<ReadonlyMap<number, Space.Space>>;
    /** The space of one tab. */
    readonly of: (tab: Tabs.Tab) => Effect.Effect<Option.Option<Space.Space>>;
  }
>()("@stash/ext-platform/SpaceOf") {}

/** The Zen workspace on screen with the tabs in it, when the browser can tell. */
export interface ShownWorkspace {
  readonly name: string;
  readonly tabIds: ReadonlySet<number>;
}

const decodeName = Schema.decodeUnknownOption(Space.SpaceName);
const isColor = Schema.is(Space.SpaceColor);

/** A space from a name and a color the browser gave: none for an empty or overlong name. */
export const toSpace = (name: string | null, color: string | null): Option.Option<Space.Space> =>
  Option.map(decodeName(name ?? ""), (spaceName) =>
    isColor(color) ? { name: spaceName, color } : { name: spaceName },
  );

/**
 * The space of `tab`: the Zen workspace it is in, else its tab group (Firefox, Chrome), else
 * none. A workspace has no color; a group without a title is no space.
 */
export const resolve = (
  tab: Tabs.Tab,
  workspace: Option.Option<ShownWorkspace>,
  groups: ReadonlyMap<number, TabGroup>,
): Option.Option<Space.Space> => {
  const inWorkspace = Option.filter(workspace, (shown) => shown.tabIds.has(tab.id));
  if (Option.isSome(inWorkspace)) return toSpace(inWorkspace.value.name, null);
  const group = tab.groupId === null ? undefined : groups.get(tab.groupId);
  return group === undefined ? Option.none() : toSpace(group.title, group.color);
};

/** `SpaceOf` over the shown workspace and the tab groups. */
export const layer: Layer.Layer<SpaceOf, never, Workspaces.Workspaces | TabGroups> = Layer.effect(
  SpaceOf,
  Effect.gen(function* () {
    const workspaces = yield* Workspaces.Workspaces;
    const tabGroups = yield* TabGroups;

    const shownWorkspace = Effect.gen(function* () {
      const current = yield* workspaces.current;
      if (Option.isNone(current)) return Option.none<ShownWorkspace>();
      const tabIds = new Set(yield* workspaces.tabIds(current.value));
      return Option.some({ name: current.value.name, tabIds });
    });

    const spaces = Effect.fnUntraced(function* (tabs: ReadonlyArray<Tabs.Tab>) {
      const workspace = yield* shownWorkspace;
      const groupIds = [
        ...new Set(tabs.flatMap((tab) => (tab.groupId === null ? [] : [tab.groupId]))),
      ];
      const groups = new Map((yield* tabGroups.get(groupIds)).map((group) => [group.id, group]));
      const byTab = new Map<number, Space.Space>();
      for (const tab of tabs) {
        const space = resolve(tab, workspace, groups);
        if (Option.isSome(space)) byTab.set(tab.id, space.value);
      }
      return byTab;
    });

    return SpaceOf.of({
      spaces,
      of: (tab) => Effect.map(spaces([tab]), (byTab) => Option.fromUndefinedOr(byTab.get(tab.id))),
    });
  }),
);

/** `OpenInSpace` over `Tabs` and `TabGroups`. */
export const layerOpenInSpace: Layer.Layer<OpenInSpace, never, Tabs.Tabs | TabGroups> =
  Layer.effect(
    OpenInSpace,
    Effect.gen(function* () {
      const tabs = yield* Tabs.Tabs;
      const tabGroups = yield* TabGroups;
      const open = Effect.fnUntraced(function* (url: string, space: Space.Space | null) {
        if (space === null || !tabGroups.available) return yield* tabs.open(url);
        const existing = yield* tabGroups.findByName(space.name);
        const target: GroupTarget = Option.match(existing, {
          onSome: (group) => ({ _tag: "Existing", groupId: group.id }),
          onNone: () => ({ _tag: "New", space }),
        });
        yield* tabGroups.openIn(url, target);
      });
      return OpenInSpace.of({ open });
    }),
  );

/** `browser.tabGroups`, when this browser has it. */
const browserTabGroups = (): typeof browser.tabGroups | undefined =>
  typeof browser === "object" && "tabGroups" in browser ? browser.tabGroups : undefined;

/** `browser.tabs.group`, which puts tabs into a group, when this browser has it. */
const browserGroupTabs = (): typeof browser.tabs.group | undefined =>
  typeof browser === "object" && "group" in browser.tabs ? browser.tabs.group : undefined;

// A group's title may carry spaces a space's name was trimmed of.
const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The live `TabGroups` over `browser.tabGroups`, feature-detected (needs `tabGroups`). */
export const layerTabGroups: Layer.Layer<TabGroups> = Layer.succeed(TabGroups)({
  available: browserTabGroups() !== undefined && browserGroupTabs() !== undefined,
  findByName: (name) => {
    const api = browserTabGroups();
    if (api === undefined) return Effect.succeedNone;
    return tryCall("tabGroups.query", () =>
      api.query({ windowId: browser.windows.WINDOW_ID_CURRENT }),
    ).pipe(
      Effect.map((groups) => groups.find((group) => sameName(group.title ?? "", name))),
      Effect.map((group) =>
        group === undefined
          ? Option.none<TabGroup>()
          : Option.some({ id: group.id, title: group.title ?? null, color: group.color ?? null }),
      ),
      Effect.orElseSucceed(() => Option.none<TabGroup>()),
    );
  },
  openIn: (url, target) =>
    Effect.gen(function* () {
      const tabGroups = browserTabGroups();
      const group = browserGroupTabs();
      const tab = yield* tryCall("tabs.create", () => browser.tabs.create({ url, active: true }));
      if (tabGroups === undefined || group === undefined || tab.id === undefined) return;
      const tabId = tab.id;
      if (target._tag === "Existing") {
        yield* tryCall("tabs.group", () => group({ tabIds: tabId, groupId: target.groupId }));
        return;
      }
      const groupId = yield* tryCall("tabs.group", () => group({ tabIds: tabId }));
      const { name, color } = target.space;
      yield* tryCall("tabGroups.update", () =>
        tabGroups.update(groupId, color === undefined ? { title: name } : { title: name, color }),
      );
    }),
  get: (ids) => {
    const api = browserTabGroups();
    if (api === undefined || ids.length === 0) return Effect.succeed([]);
    // A group closed meanwhile rejects; it is no space.
    return Effect.forEach(ids, (id) =>
      tryCall("tabGroups.get", () => api.get(id)).pipe(
        Effect.map((group) => [
          { id: group.id, title: group.title ?? null, color: group.color ?? null },
        ]),
        Effect.orElseSucceed(() => []),
      ),
    ).pipe(Effect.map((found) => found.flat()));
  },
});
