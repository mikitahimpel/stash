import { describe, expect, it } from "@effect/vitest";
import * as Testing from "@stash/backend-platform/testing";
import * as Link from "@stash/contracts-domain/link";
import type * as Space from "@stash/contracts-domain/space";
import * as Effect from "effect/Effect";
import * as GetLink from "../src/details/get-link.ts";
import * as ListLinks from "../src/list/list-links.ts";
import * as SaveLink from "../src/save/save-link.ts";
import * as SaveLinksBatch from "../src/save/save-links-batch.ts";
import * as ListSpaces from "../src/spaces/list-spaces.ts";
import * as LinksTestLayer from "./links-test-layer.ts";

// Spaces (#195): a saved link keeps the browser space it came from. Synthetic data only.

const url = (value: string) => Link.Url.make(value);
const learning: Space.Space = { name: "Learning", color: "green" };
const work: Space.Space = { name: "Work" };
const asMember = Testing.as(Testing.member);
const published = Effect.flatMap(Testing.TestLinkEvents, (events) => events.published);

const save = (link: string, space?: Space.Space) =>
  SaveLink.saveLink(LinksTestLayer.device, {
    url: url(link),
    ...(space === undefined ? {} : { space }),
  });

const idsInSpace = (space: string) =>
  Effect.map(ListLinks.listLinks({ space }), (page) => page.items.map((link) => link.id));

describe("spaces of links", () => {
  it.effect("a save with a space keeps it, and one without has none", () =>
    Effect.gen(function* () {
      const saved = yield* save("https://example.com/problems/two-sum", learning);
      expect(saved.space).toEqual(learning);
      expect((yield* GetLink.getLink(saved.id)).space).toEqual(learning);
      const plain = yield* save("https://example.com/news");
      expect(plain.space).toBeNull();
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );

  it.effect("a later save of the URL from another space moves it there: the last save wins", () =>
    Effect.gen(function* () {
      const first = yield* save("https://example.com/problems/two-sum", learning);
      const again = yield* save("https://example.com/problems/two-sum?utm_source=feed", work);
      expect(again.created).toBe(false);
      expect(again.id).toBe(first.id);
      expect(again.space).toEqual(work);
      expect(yield* idsInSpace("Work")).toEqual([first.id]);
      expect(yield* idsInSpace("Learning")).toEqual([]);
      // The move is a change of a stored link, so open pages see it.
      const events = yield* published;
      expect(events.at(-1)).toMatchObject({ type: "link.updated", link: { space: work } });
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );

  it.effect("a save without a space leaves the stored one, and announces nothing", () =>
    Effect.gen(function* () {
      const first = yield* save("https://example.com/problems/two-sum", learning);
      const before = (yield* published).length;
      const again = yield* save("https://example.com/problems/two-sum");
      expect(again.space).toEqual(learning);
      expect(again.updatedAt).toEqual(first.updatedAt);
      expect((yield* published).length).toBe(before);
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );

  it.effect("a save from the same space again announces nothing", () =>
    Effect.gen(function* () {
      yield* save("https://example.com/problems/two-sum", learning);
      const before = (yield* published).length;
      yield* save("https://example.com/problems/two-sum", learning);
      expect((yield* published).length).toBe(before);
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );

  it.effect("in one batch, the last save of a URL wins", () =>
    Effect.gen(function* () {
      const [a, b] = yield* SaveLinksBatch.saveLinks(LinksTestLayer.device, [
        { url: url("https://example.com/problems/two-sum"), space: learning },
        { url: url("https://example.com/problems/two-sum"), space: work },
      ]);
      expect(a?.id).toBe(b?.id);
      expect((yield* GetLink.getLink(a!.id)).space).toEqual(work);
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );

  it.effect("the filter and the list of spaces ignore case, and name a space as saved last", () =>
    Effect.gen(function* () {
      const one = yield* save("https://example.com/problems/one", { name: "learning" });
      const two = yield* save("https://example.com/problems/two", learning);
      yield* save("https://example.com/report", work);
      yield* save("https://example.com/news");

      expect([...(yield* idsInSpace("LEARNING"))].sort()).toEqual([one.id, two.id].sort());
      const { spaces } = yield* ListSpaces.listSpaces();
      expect(spaces).toEqual([
        { name: "Learning", color: "green", linkCount: 2 },
        { name: "Work", linkCount: 1 },
      ]);
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );

  it.effect("a user's spaces and the links in them are theirs alone", () =>
    Effect.gen(function* () {
      yield* save("https://example.com/problems/two-sum", learning);
      const theirs = yield* SaveLink.saveLink(LinksTestLayer.user, {
        url: url("https://example.com/problems/two-sum"),
        space: work,
      }).pipe(asMember);

      // The member's save of the same URL is their own link: the owner's stays in Learning.
      expect(yield* idsInSpace("Work")).toEqual([]);
      expect((yield* ListSpaces.listSpaces()).spaces.map((space) => space.name)).toEqual([
        "Learning",
      ]);
      expect(yield* idsInSpace("Work").pipe(asMember)).toEqual([theirs.id]);
      expect(
        (yield* ListSpaces.listSpaces().pipe(asMember)).spaces.map((space) => space.name),
      ).toEqual(["Work"]);
    }).pipe(Effect.provide(LinksTestLayer.layer())),
  );
});
