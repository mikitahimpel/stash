import { describe, expect, it } from "@effect/vitest";
import * as Device from "@stash/contracts-domain/device";
import * as Tag from "@stash/contracts-domain/tag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as KeywordSearch from "../src/keyword-search.ts";
import * as SearchTestLayer from "./search-test-layer.ts";

const ids = (ranked: ReadonlyArray<{ readonly linkId: string }>) => ranked.map((r) => r.linkId);

describe("toFtsQuery", () => {
  it("quotes every word as an OR-ed prefix term", () => {
    expect(KeywordSearch.toFtsQuery("Supply  Demand")).toBe(`"supply"* OR "demand"*`);
  });

  it("turns FTS5 syntax into plain words", () => {
    expect(KeywordSearch.toFtsQuery(`econ" OR title:* NEAR(x`)).toBe(
      `"econ"* OR "or"* OR "title"* OR "near"* OR "x"*`,
    );
  });

  it("keeps Cyrillic and accented words", () => {
    expect(KeywordSearch.toFtsQuery("экономика café")).toBe(`"экономика"* OR "café"*`);
  });

  it("is empty when there are no words", () => {
    expect(KeywordSearch.toFtsQuery(" !?* ")).toBe("");
  });
});

describe("keywordSearch", () => {
  it.effect("ranks title matches above text-only matches", () =>
    Effect.gen(function* () {
      const ranked = yield* KeywordSearch.keywordSearch("economics", {}, 10);
      expect(ids(ranked)).toEqual(["link-econ-article", "link-cooking"]);
      expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
    }).pipe(Effect.provide(SearchTestLayer.layerRepo)),
  );

  it.effect("matches word prefixes and ranks links matching more words first", () =>
    Effect.gen(function* () {
      expect(ids(yield* KeywordSearch.keywordSearch("econ", {}, 10))).toEqual([
        "link-econ-article",
        "link-cooking",
      ]);
      expect(ids(yield* KeywordSearch.keywordSearch("supply demand", {}, 10))).toEqual([
        "link-econ-article",
        "link-unenriched",
      ]);
    }).pipe(Effect.provide(SearchTestLayer.layerRepo)),
  );

  it.effect("keeps the links saved from a device, and the ones saved since a moment", () =>
    Effect.gen(function* () {
      const laptop = Device.DeviceId.make("device-laptop");
      expect(
        ids(yield* KeywordSearch.keywordSearch("typescript", { deviceId: laptop }, 10)),
      ).toEqual(["link-repo"]);
      expect(
        ids(yield* KeywordSearch.keywordSearch("economics", { deviceId: laptop }, 10)),
      ).toEqual([]);
      // The fixtures are saved one a day from 2026-01-01; the cooking link on the 3rd.
      const since = (iso: string) => ({ since: DateTime.makeUnsafe(iso) });
      expect(
        ids(yield* KeywordSearch.keywordSearch("economics", since("2026-01-03T00:00:00.000Z"), 10)),
      ).toEqual(["link-cooking"]);
      expect(
        ids(yield* KeywordSearch.keywordSearch("economics", since("2026-01-03T00:00:00.001Z"), 10)),
      ).toEqual([]);
    }).pipe(Effect.provide(SearchTestLayer.layerRepo)),
  );

  it.effect("survives FTS5 syntax in the query and answers nothing for no words", () =>
    Effect.gen(function* () {
      expect(ids(yield* KeywordSearch.keywordSearch(`pasta" NEAR (`, {}, 10))).toEqual([
        "link-cooking",
      ]);
      expect(yield* KeywordSearch.keywordSearch("***", {}, 10)).toEqual([]);
      expect(yield* KeywordSearch.keywordSearch("nonexistentword", {}, 10)).toEqual([]);
    }).pipe(Effect.provide(SearchTestLayer.layerRepo)),
  );

  it.effect("applies type, status, tag and space filters and the limit", () =>
    Effect.gen(function* () {
      expect(ids(yield* KeywordSearch.keywordSearch("economics", { status: "new" }, 10))).toEqual([
        "link-econ-article",
      ]);
      expect(ids(yield* KeywordSearch.keywordSearch("economics", { status: "done" }, 10))).toEqual([
        "link-cooking",
      ]);
      expect(
        ids(
          yield* KeywordSearch.keywordSearch("economics", { tag: Tag.TagName.make("cooking") }, 10),
        ),
      ).toEqual(["link-cooking"]);
      expect(yield* KeywordSearch.keywordSearch("economics", { type: "video" }, 10)).toEqual([]);
      expect(
        ids(yield* KeywordSearch.keywordSearch("economics", { space: "learning" }, 10)),
      ).toEqual(["link-econ-article"]);
      expect(ids(yield* KeywordSearch.keywordSearch("economics", {}, 1))).toEqual([
        "link-econ-article",
      ]);
    }).pipe(Effect.provide(SearchTestLayer.layerRepo)),
  );
});
