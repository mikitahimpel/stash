import * as Clipboard from "@effect/platform-browser/Clipboard";
import type * as LinksGroup from "@stash/contracts-api/links";
import * as Link from "@stash/contracts-domain/link";
import * as Space from "@stash/contracts-domain/space";
import * as Tag from "@stash/contracts-domain/tag";
import * as ApiAtoms from "@stash/web-api-client/api-atoms";
import { StashApiClient } from "@stash/web-api-client/stash-api-client";
import * as WebPlatform from "@stash/web-platform/live";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Reactivity from "effect/reactivity/Reactivity";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import type { ToastMessage } from "@stash/web-ui/toast-message";
import * as LinkDisplay from "./link-display.ts";
import * as LinkStatusActions from "./link-status-actions.ts";

/**
 * `inbox` lists the links that are not done (`new` and `seen`), `new`, `seen` and `done` the
 * links in that status. Each is newest first. A done link leaves the Inbox and stays in search
 * and in `done` (#193).
 */
export const Feed = Schema.Literals(["inbox", "new", "seen", "done"]);
export type Feed = typeof Feed.Type;

/** The feeds of the Inbox before #193, for addresses saved then: `unseen` is `new` now. */
const legacyFeeds: Readonly<Record<string, Feed>> = {
  unseen: "new",
  recent: "inbox",
  all: "inbox",
};

/**
 * What the list page shows. It lives in the URL query (`?feed=new&tag=go&type=video&space=Work`).
 * `space` is a space's name; the api matches it ignoring case.
 */
export interface Filters {
  readonly feed: Feed;
  readonly tag: Tag.TagName | undefined;
  readonly type: Link.LinkType | undefined;
  readonly space: Space.SpaceName | undefined;
}

export const defaultFilters: Filters = {
  feed: "inbox",
  tag: undefined,
  type: undefined,
  space: undefined,
};

/** The shape of vue-router's `route.query`. */
export type Query = Readonly<Record<string, string | null | ReadonlyArray<string | null>>>;

const first = (value: Query[string] | undefined): string | undefined => {
  const raw = typeof value === "string" || value == null ? value : value[0];
  return raw ?? undefined;
};

const decode =
  <A, I>(schema: Schema.Codec<A, I>) =>
  (value: string | undefined): A | undefined =>
    value === undefined
      ? undefined
      : Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value));

/** Reads the filters from a route query. Missing or invalid values fall back to the defaults. */
export const fromQuery = (query: Query): Filters => ({
  feed:
    decode(Feed)(first(query.feed)) ?? legacyFeeds[first(query.feed) ?? ""] ?? defaultFilters.feed,
  tag: decode(Tag.TagName)(first(query.tag)),
  type: decode(Link.LinkType)(first(query.type)),
  space: decode(Space.SpaceName)(first(query.space)),
});

/** The route query for `filters`. Defaults are left out, so the plain feed is just `/links`. */
export const toQuery = (filters: Filters): Record<string, string> => ({
  ...(filters.feed === defaultFilters.feed ? {} : { feed: filters.feed }),
  ...(filters.tag === undefined ? {} : { tag: filters.tag }),
  ...(filters.type === undefined ? {} : { type: filters.type }),
  ...(filters.space === undefined ? {} : { space: filters.space }),
});

/** The `GET /links` query for one page of `filters`. */
export const listQuery = (filters: Filters, cursor?: string): LinksGroup.ListLinksQuery => ({
  sort: "recent",
  ...(filters.feed === "inbox" ? { done: false } : { status: filters.feed }),
  ...(filters.tag === undefined ? {} : { tag: filters.tag }),
  ...(filters.type === undefined ? {} : { type: filters.type }),
  ...(filters.space === undefined ? {} : { space: filters.space }),
  ...(cursor === undefined ? {} : { cursor }),
});

/**
 * Whether `link` is in the feed of `filters` by its status. A link that changes status while the
 * page is open (marked done here or elsewhere, seen on another device) leaves it at once.
 */
export const shows = (filters: Filters, link: Link.Link): boolean =>
  filters.feed === "inbox" ? link.status !== "done" : link.status === filters.feed;

/**
 * Whether the feed of `filters` lists `link`: what `GET /links` answers for `listQuery`. A link
 * the live stream brings is put into the feeds that list it.
 */
export const lists = (filters: Filters, link: Link.Link): boolean =>
  shows(filters, link) &&
  (filters.tag === undefined || link.tags.includes(filters.tag)) &&
  (filters.type === undefined || link.type === filters.type) &&
  (filters.space === undefined || inSpace(link, filters.space));

/** Whether `link` is in the space named `name`: the same name, ignoring case. */
export const inSpace = (link: Link.Link, name: string): boolean =>
  link.space?.name.toLowerCase() === name.trim().toLowerCase();

// Families memoize by argument, and objects compare by reference, so the feed is keyed by the
// serialized filters.
const feedByKey = Atom.family((key: string) => {
  const filters = JSON.parse(key) as Filters;
  return ApiAtoms.pages(
    ["links"],
    (client, cursor) => client.links.list({ query: listQuery(filters, cursor) }),
    { accepts: (link) => lists(filters, link) },
  );
});

/**
 * The links that match `filters`, one page at a time (infinite scroll): reading loads the first
 * page and each write appends the next. It starts over whenever a links mutation succeeds. A link
 * saved elsewhere meanwhile (another device, the extension, MCP) appears at its place by itself.
 */
export const feed = (filters: Filters) =>
  feedByKey(
    JSON.stringify({
      feed: filters.feed,
      tag: filters.tag,
      type: filters.type,
      space: filters.space,
    }),
  );

/** The user's spaces with how many links each holds, for the Space filter. */
export const spaces = ApiAtoms.query(["links"], (client) => client.links.spaces());

/** One link, for the details page. */
export const details = Atom.family((id: Link.LinkId) =>
  ApiAtoms.query(["links"], (client) => client.links.get({ params: { id } })),
);

/** Moves a link to another status. */
export const setStatus = ApiAtoms.mutation(
  ["links"],
  (client, { id, status }: { readonly id: Link.LinkId; readonly status: Link.LinkStatus }) =>
    client.links.update({ params: { id }, payload: { status } }),
);

/**
 * Marks a `new` link `seen`, because the user opened it: its page, its Open, its address from a
 * row. Any other link is left as it is: nothing is sent and no query reloads. Opening a link from
 * the extension popup or MCP's `get_link` does not come through here, so it does not count.
 */
export const markOpened = StashApiClient.runtime.fn<Link.Link>()((link) => {
  const status = LinkStatusActions.opened(link);
  if (status === undefined) return Effect.succeed(link);
  return StashApiClient.use((client) =>
    client.links.update({ params: { id: link.id }, payload: { status } }),
  ).pipe(Reactivity.mutation(["links"]));
});

/** The toasts of the links pages: Done's, with its Undo. Kept while the app is open. */
export const toasts: Atom.Writable<ReadonlyArray<ToastMessage>> = Atom.make<
  ReadonlyArray<ToastMessage>
>([]).pipe(Atom.keepAlive);

// The link each Done toast takes back with Undo, by the toast's id, while the toast is shown.
const undoable = new Map<string, Link.LinkId>();
let toastCount = 0;

/** Closes a toast. Its Undo goes with it. */
export const dismissToast = (registry: AtomRegistry.AtomRegistry, id: string): void => {
  undoable.delete(id);
  registry.update(toasts, (all) => all.filter((toast) => toast.id !== id));
};

/**
 * The link whose Done the toast with this id takes back, if it is still shown. Read it when Undo
 * is pressed: the toaster closes the toast right after.
 */
export const undoTarget = (toastId: string): Link.LinkId | undefined => undoable.get(toastId);

/**
 * Done on a link (the button, E or D): a link that is not done becomes `done`, and a toast says so
 * with Undo; a done link comes back as `seen`. Answers the status it moved the link to.
 */
export const toggleDone = StashApiClient.runtime.fn<Link.Link>()((link, get) =>
  Effect.gen(function* () {
    const status = LinkStatusActions.toggled(link);
    yield* StashApiClient.use((client) =>
      client.links.update({ params: { id: link.id }, payload: { status } }),
    ).pipe(Reactivity.mutation(["links"]));
    if (status === "done") {
      const id = `links-${++toastCount}`;
      undoable.set(id, link.id);
      get.registry.update(toasts, (all) => [
        ...all,
        { id, title: "Marked done", description: LinkDisplay.title(link), action: "Undo" },
      ]);
    }
    return status;
  }),
);

/** Undo on a Done toast (see `undoTarget`): the link comes back as `seen`. */
export const undoDone = ApiAtoms.mutation(["links"], (client, id: Link.LinkId) =>
  Effect.asVoid(client.links.update({ params: { id }, payload: { status: "seen" } })),
);

/**
 * Saves a link for the `/save` page, with the title and source device its address names. The feed
 * reloads and picks it up.
 */
export const saveRequested = ApiAtoms.mutation(["links"], (client, input: Link.SaveLinkInput) =>
  client.links.save({ payload: input }),
);

/** Saves a link. The feed reloads and picks it up. */
export const saveLink = ApiAtoms.mutation(["links"], (client, url: Link.Url) =>
  client.links.save({ payload: { url } }),
);

const isUrl = Schema.is(Link.Url);

/** The URL in what was typed, assuming `https://` when it has no scheme. */
export const parseUrl = (text: string): Link.Url | undefined => {
  const trimmed = text.trim();
  // A colon before digits is a port (`localhost:3000`), not the end of a scheme.
  const url = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isUrl(url) && URL.canParse(url) ? url : undefined;
};

/** A link on its way into the feed. `saved` once the api has it. */
export interface PendingLink {
  readonly key: number;
  readonly url: Link.Url;
  readonly saved: boolean;
}

/** The optimistic rows: a link stays here from the save until the feed has reloaded around it. */
export const pending: Atom.Writable<ReadonlyArray<PendingLink>> = Atom.make<
  ReadonlyArray<PendingLink>
>([]).pipe(Atom.keepAlive);

let nextPendingKey = 0;

export const addPending = (registry: AtomRegistry.AtomRegistry, url: Link.Url): PendingLink => {
  const entry = { key: nextPendingKey++, url, saved: false };
  registry.update(pending, (all) => [entry, ...all]);
  return entry;
};

export const markSaved = (registry: AtomRegistry.AtomRegistry, key: number): void =>
  registry.update(pending, (all) =>
    all.map((entry) => (entry.key === key ? { ...entry, saved: true } : entry)),
  );

export const dropPending = (registry: AtomRegistry.AtomRegistry, key: number): void =>
  registry.update(pending, (all) => all.filter((entry) => entry.key !== key));

/** Drops the links the api has, once the feed has finished loading. */
export const settlePending = (registry: AtomRegistry.AtomRegistry): void => {
  if (registry.get(pending).some((entry) => entry.saved)) {
    registry.update(pending, (all) => all.filter((entry) => !entry.saved));
  }
};

/** Whether anything is saved at all, in any status and of any age: one link is enough to tell. */
export const anySaved = ApiAtoms.query(["links"], (client) =>
  client.links
    .list({ query: { sort: "recent", limit: 1 } })
    .pipe(Effect.map((page) => page.items.length > 0)),
);

/** The devices, for the source device of each link. */
export const devices = ApiAtoms.query(["devices"], (client) => client.devices.list());

/** Deletes a link. */
export const remove = ApiAtoms.mutation(["links"], (client, id: Link.LinkId) =>
  client.links.remove({ params: { id } }),
);

/**
 * The `Clipboard` that `copy` writes to. Defaults to the browser's, from `@stash/web-platform`.
 * Tests replace it per registry through `initialValues`.
 */
export const clipboard: Atom.Writable<Layer.Layer<Clipboard.Clipboard>> = Atom.make(
  WebPlatform.layerClipboard,
).pipe(Atom.keepAlive);

const clipboardRuntime = Atom.runtime((get) => get(clipboard));

/** Copies a link's URL from its page. */
export const copy = clipboardRuntime.fn((text: string) =>
  Effect.flatMap(Clipboard.Clipboard, (clipboard) => clipboard.writeString(text)),
);
