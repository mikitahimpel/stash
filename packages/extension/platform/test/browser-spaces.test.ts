import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Spaces from "../src/browser-spaces.ts";
import * as Testing from "../src/testing.ts";

// The space of a tab (#195): a Zen workspace, else a tab group, else none. Synthetic tabs only.

const learningGroup: Spaces.TabGroup = { id: 7, title: " Learning ", color: "green" };
const untitledGroup: Spaces.TabGroup = { id: 8, title: "", color: "blue" };
const oddColorGroup: Spaces.TabGroup = { id: 9, title: "Work", color: "teal" };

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
