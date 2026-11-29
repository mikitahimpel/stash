import * as Space from "@stash/contracts-domain/space";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { Tab } from "./browser-tabs.ts";
import { tryCall } from "./browser-error.ts";
import * as Workspaces from "./browser-workspaces.ts";

/** A tab group as the browser keeps it. `title` is empty or absent for a group without a name. */
export interface TabGroup {
  readonly id: number;
  readonly title: string | null;
  readonly color: string | null;
}

/**
 * The browser's tab groups: `browser.tabGroups` in Firefox 138+ (and Zen builds on it). A browser
 * without the API has no groups, so every lookup answers none. A Chrome build provides its own
 * layer over `chrome.tabGroups`, which has the same shape.
 */
export class TabGroups extends Context.Service<
  TabGroups,
  {
    /** The groups with these ids that still exist. A group that is gone is left out. */
    readonly get: (ids: ReadonlyArray<number>) => Effect.Effect<ReadonlyArray<TabGroup>>;
  }
>()("@stash/ext-platform/TabGroups") {}

/**
 * The space a tab is in: what the user named in the browser to keep tabs apart. Features ask this
 * and never look at workspaces or groups themselves.
 */
export class SpaceOf extends Context.Service<
  SpaceOf,
  {
    /** The space of each tab, by tab id. A tab in no space is not in the map. */
    readonly spaces: (tabs: ReadonlyArray<Tab>) => Effect.Effect<ReadonlyMap<number, Space.Space>>;
    /** The space of one tab. */
    readonly of: (tab: Tab) => Effect.Effect<Option.Option<Space.Space>>;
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
  tab: Tab,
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

    const spaces = Effect.fnUntraced(function* (tabs: ReadonlyArray<Tab>) {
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

/** `browser.tabGroups`, when this browser has it. */
const browserTabGroups = (): typeof browser.tabGroups | undefined =>
  typeof browser === "object" && "tabGroups" in browser ? browser.tabGroups : undefined;

/** The live `TabGroups` over `browser.tabGroups`, feature-detected (needs `tabGroups`). */
export const layerTabGroups: Layer.Layer<TabGroups> = Layer.succeed(TabGroups)({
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
