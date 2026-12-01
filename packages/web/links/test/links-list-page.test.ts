import { DOMWrapper, enableAutoUnmount, type VueWrapper } from "@vue/test-utils";
import * as LinkEvent from "@stash/contracts-domain/link-event";
import * as LinkPatches from "@stash/web-api-client/link-patches";
import * as ApiTesting from "@stash/web-api-client/testing";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as SearchAtoms from "@stash/web-search/search-atoms";
import * as LinksAtoms from "../src/links-atoms.ts";
import * as Fixtures from "./fixtures.ts";
import { mountAt, settle } from "./mount-page.ts";

enableAutoUnmount(afterEach);

// Dialogs teleport to <body>, outside the wrapper.
const body = (wrapper: VueWrapper) => new DOMWrapper(wrapper.element.ownerDocument.body);

const devices = [
  {
    id: "device-1",
    name: "Laptop",
    kind: "zen",
    mode: "control",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

/**
 * A stub `GET /links` that records each feed query and answers with `pages[cursor ?? "first"]`.
 * The subtitle's requests (with `limit`) get the first page too, but aren't recorded.
 */
const listing = (pages: Record<string, ReturnType<typeof Fixtures.page>>) => {
  const queries: Array<Record<string, string>> = [];
  const routes: ApiTesting.Routes = {
    "GET /links": (request) => {
      const query = Fixtures.query(request);
      if (query.limit === undefined) queries.push(query);
      return (pages[query.cursor ?? "first"] ?? Fixtures.page([])).clone();
    },
    "GET /devices": () => ApiTesting.json(devices),
  };
  return { queries, routes };
};

const titles = (wrapper: VueWrapper) =>
  wrapper.findAll("[data-slot=link-row] a[href^='/links/']").map((a) => a.text());

const radio = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll("[role=radio]").find((segment) => segment.text() === label);

describe("inbox page", () => {
  it("shows the rows of the feed, grouped by day", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("a", { sourceDeviceId: "device-1" }),
        Fixtures.link("b"),
        Fixtures.link("c", { createdAt: "2025-12-30T12:00:00.000Z" }),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);

    expect(titles(wrapper)).toEqual([
      "Example article a",
      "Example article b",
      "Example article c",
    ]);
    const days = wrapper.findAll("[data-slot=link-day]");
    expect(days).toHaveLength(2);
    expect(days[0]?.find("[data-slot=group-header-count]").text()).toBe("2");
    const row = wrapper.find("[data-slot=link-row]");
    expect(row.text()).toContain("example.com");
    expect(row.text()).toContain("A summary of article a.");
    expect(row.text()).toContain("#economics");
    expect(row.find("[data-slot=link-device]").text()).toBe("Laptop");
    expect(api.queries).toEqual([{ sort: "recent", done: "false" }]);
  });

  it("shows a link as a media row: preview, unread dot, host, author, age and device", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("a", {
          type: "video",
          imageUrl: "https://example.com/previews/a.jpg",
          author: "Synthetic Channel",
          sourceDeviceId: "device-1",
          tags: ["one", "two", "three", "four", "five"],
        }),
        Fixtures.link("b", { status: "seen", summary: null }),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);
    const [video, plain] = wrapper.findAll("[data-slot=link-row]");

    const image = video!.find("[data-slot=media-thumb] img");
    expect(image.attributes("src")).toBe("https://example.com/previews/a.jpg");
    expect(image.attributes("referrerpolicy")).toBe("no-referrer");
    expect(image.attributes("loading")).toBe("lazy");
    expect(video!.find("[data-slot=media-thumb-video]").exists()).toBe(true);
    expect(video!.find("[data-slot=media-row-unread]").exists()).toBe(true);
    expect(
      video!
        .find("[data-slot=media-row-meta]")
        .findAll(":scope > *")
        .map((item) => item.text()),
    ).toEqual(["example.com", "Synthetic Channel", expect.stringMatching(/^\d+(mo|y)$/), "Laptop"]);
    // At most three tags, then how many more.
    expect(video!.findAll("[data-filter=tag]").map((tag) => tag.text())).toEqual([
      "#one",
      "#two",
      "#three",
    ]);
    expect(video!.find("[data-slot=more-tags]").text()).toBe("+2");

    // No image: the generated cover, with the site's favicon and host. Seen: no dot. No summary, no author: no line for them.
    expect(plain!.find("[data-slot=media-thumb]").attributes("data-empty")).toBe("");
    expect(plain!.find("[data-slot=media-cover-icon]").attributes("src")).toBe(
      "https://www.example.com/favicon.ico",
    );
    expect(plain!.find("[data-slot=media-cover-host]").text()).toBe("example.com");
    expect(plain!.find("[data-slot=media-row-unread]").exists()).toBe(false);
    expect(plain!.find("[data-slot=link-author]").exists()).toBe(false);
    expect(plain!.find("[data-slot=link-summary]").exists()).toBe(false);

    // A preview that fails to load gives way to the cover, and a failed favicon to the initial.
    await image.trigger("error");
    expect(video!.find("[data-slot=media-thumb]").attributes("data-cover")).toBe("");
    await video!.find("[data-slot=media-cover-icon]").trigger("error");
    expect(video!.find("[data-slot=media-thumb] img").exists()).toBe(false);
    expect(video!.find("[data-slot=media-cover-initial]").text()).toBe("e");
  });

  it("shows the title without the site's name, and who published a link with no summary", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("a", {
          title: "Example - owner/repo: a tiny queue · Example",
          summary: null,
          author: "Synthetic Channel",
          tags: [],
        }),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);
    const row = wrapper.find("[data-slot=link-row]");

    const title = row.find("[data-slot=media-row-title]");
    expect(title.text()).toBe("owner/repo: a tiny queue");
    // The whole title, as stored, is a hover away.
    expect(title.attributes("title")).toBe("Example - owner/repo: a tiny queue · Example");
    expect(row.find("[data-slot=link-summary]").text()).toBe("Synthetic Channel");
    // No tags: the line is there, empty, so the row is as tall as the others.
    expect(row.find("[data-slot=tag-line]").exists()).toBe(true);
    expect(row.find("[data-slot=tag-chip]").exists()).toBe(false);
  });

  it("shows a post on X by its author and its own words, on two lines", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.postLink("p"),
        Fixtures.postLink(
          "photos",
          { media: [Fixtures.photo(1), Fixtures.photo(2)] },
          { imageUrl: "https://pbs.twimg.com/media/Synthetic1.jpg?name=small" },
        ),
        Fixtures.postLink(
          "video",
          { media: [Fixtures.video] },
          { imageUrl: Fixtures.video.posterUrl },
        ),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);
    const [text, photos, video] = wrapper.findAll("[data-slot=link-row]");

    // The author leads, on the row's first line: picture, name, verified mark, @handle, then the age.
    expect(text!.attributes("data-meta-first")).toBe("");
    const meta = text!.find("[data-slot=media-row-meta]");
    expect(meta.findAll(":scope > *").map((item) => item.text())).toEqual([
      "Example Writer@example_writer",
      expect.stringMatching(/^\d+(mo|y)$/),
    ]);
    const picture = meta.find("[data-slot=avatar] img");
    expect(picture.attributes("src")).toContain("synthetic_normal.jpg");
    expect(picture.attributes("referrerpolicy")).toBe("no-referrer");
    expect(picture.attributes("loading")).toBe("lazy");
    expect(meta.find("[data-slot=post-verified]").exists()).toBe(true);
    // The post's own words are the row's target, on two lines; there is no summary line.
    const words = text!.find("[data-slot=media-row-title]");
    expect(words.text()).toBe(
      "An example post about tiny parsers, see example.com/parsers by @example_reader #parsing",
    );
    expect(words.attributes("data-lines")).toBe("2");
    expect(words.attributes("href")).toBe("/links/p");
    expect(text!.find("[data-slot=media-row-summary]").exists()).toBe(false);
    expect(text!.find("[data-slot=tag-line]").exists()).toBe(true);
    // No media: the author's picture, large, on the generated cover.
    expect(text!.find("[data-slot=media-thumb]").attributes("data-cover")).toBe("");
    expect(text!.find("[data-slot=media-cover-avatar] img").attributes("src")).toContain(
      "synthetic_200x200.jpg",
    );

    // Media: the first photo or the video's poster is the preview, a video with its mark.
    expect(
      photos!.find("[data-slot=media-thumb] [data-slot=media-fit-image]").attributes("src"),
    ).toBe("https://pbs.twimg.com/media/Synthetic1.jpg?name=small");
    expect(photos!.find("[data-slot=media-thumb-video]").exists()).toBe(false);
    expect(
      video!.find("[data-slot=media-thumb] [data-slot=media-fit-image]").attributes("src"),
    ).toBe(Fixtures.video.posterUrl);
    expect(video!.find("[data-slot=media-thumb-video]").exists()).toBe(true);
  });

  it("shows a post's portrait video whole in the row's preview, from the size the post carries", async () => {
    const tall = { ...Fixtures.video, width: 1080, height: 1920 };
    const api = listing({
      first: Fixtures.page([
        Fixtures.postLink("tall", { media: [tall] }, { imageUrl: tall.posterUrl }),
        Fixtures.postLink(
          "wide",
          { media: [Fixtures.video] },
          { imageUrl: Fixtures.video.posterUrl },
        ),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);
    const [portrait, wide] = wrapper.findAll("[data-slot=link-row]");

    // Known before the poster loads: letterboxed over its blurred copy, not cropped to a chest.
    const fit = portrait!.find("[data-slot=media-fit]");
    expect(fit.attributes("data-fit")).toBe("contain");
    expect(fit.find("[data-slot=media-fit-backdrop]").attributes("src")).toBe(tall.posterUrl);
    expect(fit.find("[data-slot=media-fit-frame]").attributes("style")).toContain(
      "aspect-ratio: 0.5625",
    );
    expect(wide!.find("[data-slot=media-fit]").attributes("data-fit")).toBe("cover");
  });

  it("says so when a post is unavailable, and keeps the row", async () => {
    const gone = { state: "unavailable", id: "1", url: "https://x.com/example_writer/status/1" };
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("gone", { url: gone.url, title: null, summary: null, post: gone }),
        Fixtures.link("named", {
          url: gone.url,
          title: "A saved title",
          summary: null,
          post: gone,
        }),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);
    const [bare, named] = wrapper.findAll("[data-slot=link-row]");

    expect(bare!.attributes("data-meta-first")).toBeUndefined();
    expect(bare!.find("[data-slot=media-row-title]").text()).toBe("Post unavailable");
    expect(bare!.find("[data-slot=link-host]").text()).toBe("x.com");
    expect(named!.find("[data-slot=media-row-title]").text()).toBe("A saved title");
    expect(named!.find("[data-slot=link-summary]").text()).toBe("Post unavailable");
  });

  it("says summarizing… until enrichment ran", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a", { enrichedAt: null })]) });
    const { wrapper } = await mountAt("/links", api.routes);

    expect(wrapper.find("[data-slot=link-row]").text()).toContain("summarizing…");
    expect(wrapper.find("[data-slot=link-row]").text()).not.toContain("A summary of article a.");
    // Phones have no summary line: the meta line says it there.
    const meta = wrapper.find("[data-slot=media-row-meta] [data-slot=link-summarizing-meta]");
    expect(meta.text()).toBe("summarizing…");
    expect(meta.classes()).toContain("sm:hidden");
  });

  it("leaves summarizing… out of the meta line once enrichment ran", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    const { wrapper } = await mountAt("/links", api.routes);

    expect(wrapper.find("[data-slot=link-summarizing-meta]").exists()).toBe(false);
  });

  it("shows a YouTube video's own thumbnail on a row whose link has no image", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("v", { url: "https://www.youtube.com/watch?v=synthetic01", type: "video" }),
        Fixtures.link("a"),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);

    const [video, article] = wrapper.findAll("[data-slot=media-thumb]");
    expect(video!.find("img").attributes("src")).toBe(
      "https://i.ytimg.com/vi/synthetic01/hqdefault.jpg",
    );
    expect(article!.attributes("data-cover")).toBe("");
  });

  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

  it("counts the links saved in the last 30 days in the subtitle, with no chart", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("a", { createdAt: daysAgo(0) }),
        Fixtures.link("b", { createdAt: daysAgo(1), status: "seen" }),
        Fixtures.link("c", { createdAt: daysAgo(2), status: "seen" }),
        Fixtures.link("d", { createdAt: "2020-01-01T00:00:00.000Z" }),
      ]),
    });
    const { wrapper } = await mountAt("/links", api.routes);

    expect(wrapper.find("h1").text()).toBe("Inbox");
    expect(wrapper.find("[data-slot=page-header-subtitle]").text()).toBe(
      "1 unread · 3 saved in 30 days",
    );
    expect(wrapper.find("svg[role=img]").exists()).toBe(false);
  });

  it("shows the onboarding card and no chart when nothing is saved", async () => {
    const api = listing({ first: Fixtures.page([]) });
    const { wrapper } = await mountAt("/links", api.routes);

    const card = wrapper.find("[data-slot=start-saving]");
    expect(card.find("h2").text()).toBe("Start saving");
    const rows = card.findAll("li");
    expect(rows.map((row) => row.find("span").text())).toEqual([
      "Zen extension",
      "iPhone",
      "Claude",
    ]);
    // Each way to start has one action.
    expect(rows.map((row) => row.findAll("a").length)).toEqual([1, 1, 1]);
    expect(rows[0]?.find("a").attributes("href")).toBe("/settings/devices?guide=extension");
    expect(rows[1]?.find("a").attributes("href")).toBe("/settings/devices?guide=iphone");
    expect(rows[2]?.find("a").attributes("href")).toBe("/settings/devices?guide=claude");

    expect(wrapper.find("svg[role=img]").exists()).toBe(false);
    // The frame of the page is the one it had while loading: the filters stay, and the counts'
    // line keeps its place, empty.
    expect(wrapper.find("[role=radiogroup]").exists()).toBe(true);
    expect(wrapper.find("[data-slot=page-header-subtitle]").text()).toBe("");
    expect(wrapper.find("[data-slot=empty-state]").exists()).toBe(false);
  });

  it("doesn't take a returning user for a new one when a feed is empty", async () => {
    const old = Fixtures.link("a", { createdAt: "2026-01-01T00:00:00.000Z", status: "seen" });
    // Nothing is new, and nothing is from the last 30 days.
    const routes: ApiTesting.Routes = {
      "GET /devices": () => ApiTesting.json(devices),
      "GET /links": (request) =>
        Fixtures.page(Fixtures.query(request).status === "new" ? [] : [old]),
    };
    const { wrapper } = await mountAt("/links", routes);
    expect(titles(wrapper)).toEqual(["Example article a"]);

    await radio(wrapper, "New")?.trigger("click");
    await settle();

    expect(wrapper.find("[data-slot=start-saving]").exists()).toBe(false);
    expect(wrapper.find("[data-slot=empty-state]").text()).toContain("All caught up");
    // The feed switch stays, so there is a way back.
    expect(wrapper.findAll("[role=radio]")).toHaveLength(4);
  });

  it("doesn't take everything done for a first run", async () => {
    const done = Fixtures.link("a", { createdAt: "2026-01-01T00:00:00.000Z", status: "done" });
    // The Inbox (`done=false`) is empty, but a link is saved.
    const routes: ApiTesting.Routes = {
      "GET /devices": () => ApiTesting.json(devices),
      "GET /links": (request) =>
        Fixtures.page(Fixtures.query(request).done === "false" ? [] : [done]),
    };
    const { wrapper } = await mountAt("/links", routes);

    expect(wrapper.find("[data-slot=start-saving]").exists()).toBe(false);
    expect(wrapper.find("[data-slot=empty-state]").text()).toContain("All done");
    expect(wrapper.findAll("[role=radio]")).toHaveLength(4);
  });

  it("has no primary key of its own, and filters at one control height", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    const { wrapper } = await mountAt("/links?tag=economics", api.routes);

    expect(wrapper.findAll(".tactile-primary")).toHaveLength(0);
    const filters = wrapper.findAll("[aria-label=Feed], [aria-label=Filters] button");
    expect(filters.length).toBe(3);
    expect(filters.every((el) => el.classes("h-control-sm"))).toBe(true);
  });

  it("loads the filters from the URL query", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    await mountAt("/links?feed=new&tag=economics&type=video", api.routes);

    expect(api.queries).toEqual([
      { sort: "recent", status: "new", tag: "economics", type: "video" },
    ]);
  });

  it("writes the feed to the URL query when a feed segment is chosen", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    const { wrapper, router } = await mountAt("/links", api.routes);

    expect(wrapper.findAll("[role=radio]").map((segment) => segment.text())).toEqual([
      "Inbox",
      "New",
      "Seen",
      "Done",
    ]);
    await radio(wrapper, "New")?.trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({ feed: "new" });
    expect(api.queries.at(-1)).toEqual({ sort: "recent", status: "new" });

    await radio(wrapper, "Done")?.trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({ feed: "done" });
    expect(api.queries.at(-1)).toEqual({ sort: "recent", status: "done" });

    await radio(wrapper, "Inbox")?.trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({});
  });

  it("opens an address saved before #193 on the feed that replaced it", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    await mountAt("/links?feed=unseen", api.routes);
    expect(api.queries).toEqual([{ sort: "recent", status: "new" }]);
  });

  it("keeps done links out of the Inbox and shows them under Done", async () => {
    const api = listing({
      first: Fixtures.page([Fixtures.link("a"), Fixtures.link("b", { status: "done" })]),
    });
    const inbox = await mountAt("/links", api.routes);
    expect(titles(inbox.wrapper)).toEqual(["Example article a"]);

    const done = await mountAt("/links?feed=done", api.routes);
    expect(titles(done.wrapper)).toEqual(["Example article b"]);
  });

  it("sets and clears the type filter from its menu", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    const { wrapper, router } = await mountAt("/links", api.routes);

    const menu = () => wrapper.find("[data-slot=filter-menu]");
    const pick = async (label: string) => {
      await menu().trigger("keydown", { key: "Enter" });
      await settle();
      const items = body(wrapper).findAll("[role=menuitemradio]");
      await items.find((item) => item.text() === label)?.trigger("click");
      await settle();
    };
    expect(menu().text()).toBe("Type: Any");

    await pick("Video");
    expect(router.currentRoute.value.query).toEqual({ type: "video" });
    expect(api.queries.at(-1)).toEqual({ sort: "recent", done: "false", type: "video" });
    expect(menu().text()).toBe("Type: Video");

    await pick("Any");
    expect(router.currentRoute.value.query).toEqual({});
  });

  it("filters by a space from its menu, and shows each row's space as a chip", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("a", { space: { name: "Learning", color: "green" } }),
        Fixtures.link("b", { space: null }),
      ]),
    });
    const routes: ApiTesting.Routes = {
      ...api.routes,
      "GET /spaces": () =>
        ApiTesting.json({
          spaces: [
            { name: "Learning", color: "green", linkCount: 1 },
            { name: "Work", linkCount: 3 },
          ],
        }),
    };
    const { wrapper, router } = await mountAt("/links", routes);

    const [first, second] = wrapper.findAll("[data-slot=link-row]");
    expect(first!.find("[data-slot=space-chip]").text()).toBe("Learning");
    expect(first!.find("[data-slot=space-dot]").attributes("style")).toContain("--space-green");
    expect(second!.find("[data-slot=space-chip]").exists()).toBe(false);

    const menu = () => wrapper.findAll("[data-slot=filter-menu]")[1]!;
    expect(menu().text()).toBe("Space: Any");
    await menu().trigger("keydown", { key: "Enter" });
    await settle();
    const items = body(wrapper).findAll("[role=menuitemradio]");
    expect(items.map((item) => item.text())).toEqual(["Any", "Learning", "Work"]);
    await items.find((item) => item.text() === "Work")?.trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({ space: "Work" });
    expect(api.queries.at(-1)).toEqual({ sort: "recent", done: "false", space: "Work" });

    // A space clicked on a row narrows the list to it, in the case the menu has it.
    await router.replace("/links");
    await settle();
    await wrapper.find("[data-filter=space]").trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({ space: "Learning" });
    expect(menu().text()).toBe("Space: Learning");
  });

  it("has no Space menu for a user without spaces", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    const routes: ApiTesting.Routes = {
      ...api.routes,
      "GET /spaces": () => ApiTesting.json({ spaces: [] }),
    };
    const { wrapper } = await mountAt("/links", routes);
    expect(wrapper.findAll("[data-slot=filter-menu]").map((menu) => menu.text())).toEqual([
      "Type: Any",
    ]);
  });

  it("filters by a tag clicked on a row, and clears it from the chip", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a")]) });
    const { wrapper, router } = await mountAt("/links?feed=new", api.routes);

    await wrapper.find("[data-filter=tag]").trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({ feed: "new", tag: "economics" });
    expect(api.queries.at(-1)).toEqual({ sort: "recent", status: "new", tag: "economics" });

    await wrapper.find("[data-clear=tag]").trigger("click");
    await settle();
    expect(router.currentRoute.value.query).toEqual({ feed: "new" });
  });

  it("loads the next page with the cursor until the last one", async () => {
    const api = listing({
      first: Fixtures.page([Fixtures.link("a")], "page-2"),
      "page-2": Fixtures.page([Fixtures.link("b")]),
    });
    const { wrapper } = await mountAt("/links", api.routes);

    await wrapper.find("[data-action=load-more]").trigger("click");
    await settle();
    expect(titles(wrapper)).toEqual(["Example article a", "Example article b"]);
    expect(api.queries.at(-1)).toEqual({ sort: "recent", done: "false", cursor: "page-2" });

    // The last page had no cursor: one more pull ends the feed without a request.
    await wrapper.find("[data-action=load-more]").trigger("click");
    await settle();
    expect(wrapper.find("[data-action=load-more]").exists()).toBe(false);
    expect(api.queries).toHaveLength(2);
  });

  it("shows an empty state when nothing matches", async () => {
    const api = listing({ first: Fixtures.page([]) });
    const { wrapper } = await mountAt("/links?type=video", api.routes);

    expect(wrapper.find("[data-slot=empty-state]").text()).toContain(
      "No links match these filters.",
    );
  });
});

describe("the header's field, with a link in it", () => {
  /**
   * The feed answers with what the api has, and `POST /links` adds to it. `GET /links?url=` looks
   * a link up among them, answering once `lookedUp` lets it (at once by default).
   */
  const saving = (
    options: {
      readonly respond?: Effect.Effect<void>;
      readonly lookedUp?: Effect.Effect<void>;
      readonly stored?: ReadonlyArray<ReturnType<typeof Fixtures.link>>;
    } = {},
  ) => {
    const saved: Array<ReturnType<typeof Fixtures.link>> = [...(options.stored ?? [])];
    const posts: Array<unknown> = [];
    const lookups: Array<string> = [];
    const searches: Array<string> = [];
    const routes: ApiTesting.Routes = {
      "GET /devices": () => ApiTesting.json(devices),
      "GET /links": (request) => {
        const url = Fixtures.query(request).url;
        if (url === undefined) return Fixtures.page(saved);
        lookups.push(url);
        return Effect.gen(function* () {
          if (options.lookedUp !== undefined) yield* options.lookedUp;
          return Fixtures.page(saved.filter((link) => link.url === url));
        });
      },
      "GET /search": (request) => {
        searches.push(Fixtures.query(request).q ?? "");
        return ApiTesting.json({ hits: [], mode: "hybrid" });
      },
      "POST /links": (request) =>
        Effect.gen(function* () {
          const payload = (yield* Fixtures.body(request)) as { url: string };
          posts.push(payload);
          if (options.respond !== undefined) yield* options.respond;
          const link = Fixtures.link("new", {
            url: payload.url,
            title: "A new link",
            createdAt: new Date().toISOString(),
          });
          saved.push(link);
          return ApiTesting.json({ ...link, created: true }, 201);
        }),
    };
    return { posts, lookups, searches, routes };
  };

  /** A latch for a stub: `wait` answers once `open` is called. */
  const latch = () => {
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { open, wait: Effect.promise(() => opened) };
  };

  const field = (wrapper: VueWrapper) =>
    wrapper.find<HTMLInputElement>("[data-slot=search-box] input");
  /** Types `text` and waits for the pause that sends it to the URL, and the lookup to answer. */
  const type = async (wrapper: VueWrapper, text: string) => {
    await field(wrapper).trigger("focus");
    await field(wrapper).setValue(text);
    await new Promise((resolve) => setTimeout(resolve, SearchAtoms.debounceMillis + 10));
    await settle();
  };
  const enter = async (wrapper: VueWrapper) => {
    await field(wrapper).trigger("keydown", { key: "Enter" });
    await settle();
  };
  const option = (wrapper: VueWrapper) => wrapper.find("[data-slot=search-box] [role=option]");

  it("is the one field: the Inbox has no save field and no primary key of its own", async () => {
    const { wrapper } = await mountAt("/links", saving().routes, { field: true });

    expect(wrapper.findAll("input[type=search]")).toHaveLength(1);
    expect(field(wrapper).attributes("role")).toBe("combobox");
    expect(field(wrapper).attributes("aria-label")).toBe("Search or save a link");
    expect(wrapper.find("[data-slot=page-header] input").exists()).toBe(false);
    expect(wrapper.findAll(".tactile-primary")).toHaveLength(0);
  });

  it("offers to save a link that isn't saved, and saves it with ↵", async () => {
    const api = saving();
    const { wrapper } = await mountAt("/links", api.routes, { field: true });

    await type(wrapper, "https://example.com/new");
    expect(api.lookups).toEqual(["https://example.com/new"]);
    expect(option(wrapper).attributes("aria-label")).toBe("Save link example.com/new");
    expect(option(wrapper).attributes("aria-selected")).toBe("true");
    expect(field(wrapper).attributes("aria-activedescendant")).toBe(
      option(wrapper).attributes("id"),
    );
    expect(field(wrapper).attributes("aria-expanded")).toBe("true");

    await enter(wrapper);
    await vi.waitFor(() => expect(titles(wrapper)).toEqual(["A new link"]));
    expect(api.posts).toEqual([{ url: "https://example.com/new" }]);
    expect(wrapper.find("[data-slot=pending-link]").exists()).toBe(false);
    expect(field(wrapper).element.value).toBe("");
    expect(wrapper.find("[data-slot=link-row][data-state=selected]").text()).toContain(
      "A new link",
    );
  });

  it("shows the pending row at once, before the api answers the save", async () => {
    const save = latch();
    const api = saving({ respond: save.wait });
    const { wrapper } = await mountAt("/links", api.routes, { field: true });

    await type(wrapper, "example.com/new");
    await enter(wrapper);
    expect(wrapper.find("[data-slot=pending-link]").text()).toContain("https://example.com/new");
    expect(wrapper.find("[data-slot=start-saving]").exists()).toBe(false);

    save.open();
    await vi.waitFor(() => expect(titles(wrapper)).toEqual(["A new link"]));
    expect(wrapper.find("[data-slot=pending-link]").exists()).toBe(false);
  });

  it("waits for the lookup when ↵ comes first, and saves once however often ↵ is pressed", async () => {
    const lookup = latch();
    const api = saving({ lookedUp: lookup.wait });
    const { wrapper } = await mountAt("/links", api.routes, { field: true });

    // ↵ at once: the URL goes out without waiting for the pause, and the lookup is still running.
    await field(wrapper).setValue("https://example.com/new");
    await enter(wrapper);
    await enter(wrapper);
    expect(api.lookups).toEqual(["https://example.com/new"]);
    expect(api.posts).toEqual([]);
    expect(option(wrapper).exists()).toBe(false);

    lookup.open();
    await vi.waitFor(() => expect(titles(wrapper)).toEqual(["A new link"]));
    await enter(wrapper);
    expect(api.posts).toEqual([{ url: "https://example.com/new" }]);
  });

  it("shows a saved link alone, with the day it was saved, and opens it with ↵", async () => {
    const stored = Fixtures.link("a", {
      url: "https://example.com/kept",
      createdAt: "2026-03-04T12:00:00.000Z",
    });
    const api = saving({ stored: [stored, Fixtures.link("b")] });
    const { wrapper, router } = await mountAt("/links", api.routes, { field: true });

    await type(wrapper, "https://example.com/kept");
    expect(titles(wrapper)).toEqual(["Example article a"]);
    expect(wrapper.find("[data-slot=saved-line]").text()).toBe("Saved Mar 4, 2026");
    expect(wrapper.find("[data-slot=search-bar]").exists()).toBe(false);
    expect(option(wrapper).attributes("aria-label")).toBe("Already saved: Example article a");
    expect(api.searches).toEqual([]);

    await enter(wrapper);
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe("/links/a"));
    expect(api.posts).toEqual([]);
  });

  it("searches for a link that isn't saved, as text", async () => {
    const api = saving();
    const { wrapper } = await mountAt("/links", api.routes, { field: true });

    await type(wrapper, "example.com/new");
    await vi.waitFor(() => expect(api.searches).toEqual(["example.com/new"]));
    expect(wrapper.find("[data-slot=search-bar]").exists()).toBe(true);
  });

  it.each(["rust async", "https://example.com/a https://example.com/b", "rust"])(
    "searches for %s, with nothing to save",
    async (text) => {
      const api = saving();
      const { wrapper } = await mountAt("/links", api.routes, { field: true });

      await type(wrapper, text);
      await enter(wrapper);
      expect(api.lookups).toEqual([]);
      expect(api.posts).toEqual([]);
      expect(api.searches).toEqual([text]);
      expect(option(wrapper).exists()).toBe(false);
    },
  );

  it("takes the row back and keeps the link in the field when saving fails", async () => {
    const { wrapper } = await mountAt(
      "/links",
      { ...saving().routes, "POST /links": () => new Response("oops", { status: 500 }) },
      { field: true },
    );

    await type(wrapper, "https://example.com/new");
    await enter(wrapper);
    await vi.waitFor(() =>
      expect(wrapper.find("[data-slot=search-box] [role=alert]").text()).toContain("Couldn't save"),
    );
    expect(wrapper.find("[data-slot=pending-link]").exists()).toBe(false);
    expect(field(wrapper).element.value).toBe("https://example.com/new");
  });

  it("drops a saved link the filtered feed won't show", async () => {
    const api = saving();
    const { wrapper, registry } = await mountAt("/links?type=video", api.routes, { field: true });

    await type(wrapper, "https://example.com/new");
    await enter(wrapper);
    expect(wrapper.find("[data-slot=pending-link]").exists()).toBe(false);
    await vi.waitFor(() => expect(registry.get(LinksAtoms.pending)).toEqual([]));
  });
});

describe("link actions", () => {
  const withMutations = (links = [Fixtures.link("a"), Fixtures.link("b")]) => {
    const patches: Array<{ id: string; payload: unknown }> = [];
    const removed: Array<string> = [];
    const api = listing({ first: Fixtures.page(links) });
    const routes: ApiTesting.Routes = {
      ...api.routes,
      "PATCH /links/:id": (request, { id = "" }) =>
        Effect.map(Fixtures.body(request), (payload) => {
          patches.push({ id, payload });
          return ApiTesting.json(Fixtures.link(id, payload as Record<string, unknown>));
        }),
      "DELETE /links/:id": (_, { id = "" }) => {
        removed.push(id);
        return new Response(null, { status: 204 });
      },
    };
    return { patches, removed, queries: api.queries, routes };
  };

  const selected = (wrapper: VueWrapper) =>
    wrapper.findAll("[data-slot=link-row]").findIndex((row) => row.attributes("data-state"));

  it("selects a row with ↑/↓ and reveals its action bar", async () => {
    const api = withMutations();
    const { wrapper, press } = await mountAt("/links", api.routes);
    expect(wrapper.find("[data-slot=media-row-actions]").exists()).toBe(false);

    expect(await press("ArrowDown")).toBe(true);
    expect(selected(wrapper)).toBe(0);
    await press("ArrowDown");
    expect(selected(wrapper)).toBe(1);
    await press("ArrowDown");
    expect(selected(wrapper)).toBe(1);
    await press("ArrowUp");
    expect(selected(wrapper)).toBe(0);
    expect(wrapper.findAll("[data-slot=media-row-actions]")).toHaveLength(1);
  });

  it.each(["e", "d"])("%s marks the selected row done, with Undo in a toast", async (key) => {
    const api = withMutations();
    const { press, wrapper } = await mountAt("/links", api.routes);

    await press("ArrowDown");
    await press("ArrowDown");
    expect(await press(key)).toBe(true);
    await settle();

    expect(api.patches).toEqual([{ id: "b", payload: { status: "done" } }]);
    expect(api.queries).toHaveLength(2);
    const toast = body(wrapper).find("[data-slot=toast]");
    expect(toast.text()).toContain("Marked done");
    await toast
      .findAll("button")
      .find((button) => button.text() === "Undo")
      ?.trigger("click");
    await settle();
    expect(api.patches.at(-1)).toEqual({ id: "b", payload: { status: "seen" } });
  });

  it("has no key for seen, and does nothing on E without a selected row", async () => {
    const api = withMutations();
    const { press } = await mountAt("/links", api.routes);

    await press("e");
    await press("ArrowDown");
    await press("s");
    expect(api.patches).toEqual([]);
  });

  it("marks a new link seen when its address is opened from the row, and only then", async () => {
    const api = withMutations([Fixtures.link("a"), Fixtures.link("b", { status: "seen" })]);
    const { wrapper } = await mountAt("/links", api.routes);

    const hosts = wrapper.findAll("[data-slot=link-host]");
    await hosts[1]!.trigger("click");
    await hosts[0]!.trigger("click");
    await settle();
    expect(api.patches).toEqual([{ id: "a", payload: { status: "seen" } }]);
  });

  it("opens the selected row with ↵", async () => {
    const api = withMutations();
    const { press, router } = await mountAt("/links", api.routes);

    await press("ArrowDown");
    await press("Enter");
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/links/a"));
  });

  it("the Done button of a clicked row sends PATCH and reloads the feed", async () => {
    const api = withMutations([Fixtures.link("a")]);
    const { wrapper } = await mountAt("/links", api.routes);

    await wrapper.find("[data-slot=link-row]").trigger("click");
    await wrapper.find("[data-action=done]").trigger("click");
    await settle();

    expect(api.patches).toEqual([{ id: "a", payload: { status: "done" } }]);
    expect(api.queries).toHaveLength(2);
  });

  it("offers Done and Delete, and Not done on a done link that brings it back as seen", async () => {
    const api = withMutations([Fixtures.link("a", { status: "done" })]);
    const { wrapper } = await mountAt("/links?feed=done", api.routes);

    await wrapper.find("[data-slot=link-row]").trigger("click");
    const actions = wrapper.findAll("[data-slot=media-row-actions] [data-action]");
    expect(actions.map((el) => el.attributes("data-action"))).toEqual(["done", "delete"]);
    expect(actions[0]!.text()).toContain("Not done");

    await actions[0]!.trigger("click");
    await settle();
    expect(api.patches).toEqual([{ id: "a", payload: { status: "seen" } }]);
  });

  it("deletes only after confirming", async () => {
    const api = withMutations([Fixtures.link("a")]);
    const { wrapper } = await mountAt("/links", api.routes);

    await wrapper.find("[data-slot=link-row]").trigger("click");
    await wrapper.find("[data-action=delete]").trigger("click");
    await settle();
    expect(api.removed).toEqual([]);

    await body(wrapper).find("[data-action=confirm-delete]").trigger("click");
    await settle();
    expect(api.removed).toEqual(["a"]);
    expect(api.queries).toHaveLength(2);
  });

  it("shows an error when the mutation fails", async () => {
    const api = withMutations([Fixtures.link("a")]);
    const { wrapper } = await mountAt("/links", {
      ...api.routes,
      "PATCH /links/:id": (_, { id = "" }) =>
        ApiTesting.json({ _tag: "NotFound", resource: "link", id }, 404),
    });

    await wrapper.find("[data-slot=link-row]").trigger("click");
    await wrapper.find("[data-action=done]").trigger("click");
    await settle();
    expect(wrapper.find("[role=alert]").text()).toContain("didn't work");
  });
});

describe("inbox page, live", () => {
  const event = (type: string, fields: Record<string, unknown>) =>
    Schema.decodeUnknownSync(LinkEvent.LinkEvent)({
      type,
      at: "2026-01-02T00:00:00.000Z",
      ...fields,
    });
  const fromPhone = Fixtures.link("phone", {
    title: "Saved on the phone",
    createdAt: "2026-01-01T09:00:00.000Z",
    sourceDeviceId: "device-1",
    summary: null,
    type: null,
    tags: [],
    enrichedAt: null,
  });

  it("shows a link saved on another device at its place, with no request", async () => {
    const api = listing({
      first: Fixtures.page([
        Fixtures.link("a", { createdAt: "2026-01-01T10:00:00.000Z" }),
        Fixtures.link("b", { createdAt: "2026-01-01T08:00:00.000Z" }),
      ]),
    });
    const { wrapper, registry } = await mountAt("/links", api.routes);
    await vi.waitFor(() => expect(titles(wrapper)).toHaveLength(2));
    await settle();
    const requests = api.queries.length;

    LinkPatches.record(registry, event("link.updated", { link: fromPhone }));
    await vi.waitFor(() =>
      expect(titles(wrapper)).toEqual([
        "Example article a",
        "Saved on the phone",
        "Example article b",
      ]),
    );
    expect(wrapper.find("[data-slot=link-summarizing]").exists()).toBe(true);
    expect(wrapper.find("[data-slot=group-header-count]").text()).toContain("3");

    // Enrichment finishes, then the link is deleted elsewhere: the same row, then none.
    LinkPatches.record(
      registry,
      event("link.updated", {
        link: {
          ...fromPhone,
          summary: "A summary from the stream.",
          enrichedAt: "2026-01-01T09:01:00.000Z",
          updatedAt: "2026-01-01T09:01:00.000Z",
        },
      }),
    );
    await vi.waitFor(() => expect(wrapper.text()).toContain("A summary from the stream."));
    LinkPatches.record(registry, event("link.deleted", { id: "phone" }));
    await vi.waitFor(() => expect(titles(wrapper)).toHaveLength(2));
    await settle();
    expect(api.queries.length).toBe(requests);
  });

  it("keeps a link out of a feed whose filters do not take it", async () => {
    const api = listing({ first: Fixtures.page([Fixtures.link("a", { tags: ["go"] })]) });
    const { wrapper, registry } = await mountAt("/links?tag=go", api.routes);
    await vi.waitFor(() => expect(titles(wrapper)).toHaveLength(1));
    LinkPatches.record(registry, event("link.updated", { link: fromPhone }));
    await settle();
    expect(titles(wrapper)).toEqual(["Example article a"]);
    // Enrichment tags it: now it belongs here.
    LinkPatches.record(
      registry,
      event("link.updated", {
        link: { ...fromPhone, tags: ["go"], updatedAt: "2026-01-01T09:01:00.000Z" },
      }),
    );
    await vi.waitFor(() => expect(titles(wrapper)).toHaveLength(2));
  });

  it("starts an empty Inbox with the first link saved elsewhere", async () => {
    const api = listing({});
    const { wrapper, registry } = await mountAt("/links", api.routes);
    await settle();
    expect(titles(wrapper)).toEqual([]);
    LinkPatches.record(registry, event("link.updated", { link: fromPhone }));
    await vi.waitFor(() => expect(titles(wrapper)).toEqual(["Saved on the phone"]));
  });
});
