import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Spaces from "../src/browser-spaces.ts";
import * as Testing from "../src/testing.ts";

// The space of a tab (#195): a Zen workspace, else a tab group (a Zen folder), else its container
// (a Zen workspace's default container, #201), else none. Synthetic tabs only.

const learningGroup: Spaces.TabGroup = { id: 7, title: " Learning ", color: "green" };
const untitledGroup: Spaces.TabGroup = { id: 8, title: "", color: "blue" };
const oddColorGroup: Spaces.TabGroup = { id: 9, title: "Work", color: "teal" };
const workContainer: Spaces.Container = {
  id: "firefox-container-1",
  name: "Work",
  color: "turquoise",
};
const toolbarContainer: Spaces.Container = {
  id: "firefox-container-2",
  name: "Errands",
  color: "toolbar",
};

const spacesOf = (tabs: ReadonlyArray<ReturnType<typeof Testing.tab>>) =>
  Effect.flatMap(Spaces.SpaceOf, (spaceOf) => spaceOf.spaces(tabs));

describe("SpaceOf", () => {
  it.effect("names a tab of the Zen workspace on screen by the workspace", () => {
    const inZen = Testing.tab({ id: 1, groupId: 7 });
    const elsewhere = Testing.tab({ id: 2 });
    return Effect.gen(function* () {
      const byTab = yield* spacesOf([inZen, elsewhere]);
      // The workspace wins over a group the tab may also be in; workspaces have no color.
      expect(byTab.get(1)).toEqual({ name: "Learning (Zen)" });
      expect(byTab.has(2)).toBe(false);
    }).pipe(
      Effect.provide(
        Testing.make({
          workspace: { id: "ws-1", name: "Learning (Zen)" },
          workspaceTabIds: [1],
          tabGroups: [learningGroup],
        }),
      ),
    );
  });

  it.effect("names a tab in a Firefox tab group by the group's title and color", () =>
    Effect.gen(function* () {
      const spaceOf = yield* Spaces.SpaceOf;
      expect(yield* spaceOf.of(Testing.tab({ id: 1, groupId: 7 }))).toEqual(
        Option.some({ name: "Learning", color: "green" }),
      );
      // A color outside the palette is no color, the name stays.
      expect(yield* spaceOf.of(Testing.tab({ id: 3, groupId: 9 }))).toEqual(
        Option.some({ name: "Work" }),
      );
    }).pipe(
      Effect.provide(Testing.make({ tabGroups: [learningGroup, untitledGroup, oddColorGroup] })),
    ),
  );

  it.effect("has no space for a tab in neither, in an untitled group or in a group gone", () =>
    Effect.gen(function* () {
      const byTab = yield* spacesOf([
        Testing.tab({ id: 1 }),
        Testing.tab({ id: 2, groupId: 8 }),
        Testing.tab({ id: 3, groupId: 42 }),
      ]);
      expect(byTab.size).toBe(0);
    }).pipe(Effect.provide(Testing.make({ tabGroups: [untitledGroup] }))),
  );

  it.effect("names a tab in no folder by its container, as a Zen workspace's default one", () =>
    Effect.gen(function* () {
      const byTab = yield* spacesOf([
        Testing.tab({ id: 1, containerId: workContainer.id }),
        Testing.tab({ id: 2, containerId: workContainer.id, groupId: 7 }),
        Testing.tab({ id: 3, containerId: toolbarContainer.id }),
        Testing.tab({ id: 4, containerId: "firefox-container-42" }),
      ]);
      // Turquoise is the groups' cyan; the toolbar's color has no match.
      expect(byTab.get(1)).toEqual({ name: "Work", color: "cyan" });
      // A folder wins over the container.
      expect(byTab.get(2)).toEqual({ name: "Learning", color: "green" });
      expect(byTab.get(3)).toEqual({ name: "Errands" });
      // A container that is gone is no space.
      expect(byTab.has(4)).toBe(false);
    }).pipe(
      Effect.provide(
        Testing.make({
          tabGroups: [learningGroup],
          containers: [workContainer, toolbarContainer],
        }),
      ),
    ),
  );
});

describe("toSpace", () => {
  it("trims the name and drops one that is empty or too long", () => {
    expect(Spaces.toSpace("  Learning ", "red")).toEqual(
      Option.some({ name: "Learning", color: "red" }),
    );
    expect(Spaces.toSpace("   ", "red")).toEqual(Option.none());
    expect(Spaces.toSpace("x".repeat(201), null)).toEqual(Option.none());
  });
});

describe("OpenInSpace", () => {
  const open = (url: string, space: { name: string; color?: "green" } | null) =>
    Effect.flatMap(Spaces.OpenInSpace, (opener) => opener.open(url, space));
  const state = Effect.gen(function* () {
    const groups = yield* Testing.TestTabGroups;
    const tabs = yield* Testing.TestTabs;
    return {
      opened: yield* groups.opened,
      groups: yield* groups.groups,
      tabs: (yield* tabs.all).map((tab) => tab.url),
    };
  });

  it.effect("opens a link in the group of its space, matched ignoring case", () =>
    Effect.gen(function* () {
      yield* open("https://example.com/a", { name: "learning" });
      const after = yield* state;
      expect(after.opened).toEqual([{ url: "https://example.com/a", groupId: 7 }]);
      expect(after.groups).toHaveLength(1);
    }).pipe(Effect.provide(Testing.make({ tabGroups: [learningGroup] }))),
  );

  it.effect("creates the group, named and colored like the space, when there is none", () =>
    Effect.gen(function* () {
      yield* open("https://example.com/a", { name: "Reading", color: "green" });
      yield* open("https://example.com/b", { name: "reading" });
      const after = yield* state;
      expect(after.groups).toEqual([learningGroup, { id: 8, title: "Reading", color: "green" }]);
      expect(after.opened.map((it) => it.groupId)).toEqual([8, 8]);
    }).pipe(Effect.provide(Testing.make({ tabGroups: [learningGroup] }))),
  );

  it.effect("opens a plain tab for a link without a space", () =>
    Effect.gen(function* () {
      yield* open("https://example.com/a", null);
      const after = yield* state;
      expect(after.opened).toEqual([]);
      expect(after.tabs).toEqual(["https://example.com/a"]);
    }).pipe(Effect.provide(Testing.make({ tabGroups: [learningGroup] }))),
  );
});
