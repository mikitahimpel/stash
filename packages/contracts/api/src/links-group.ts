import * as Link from "@stash/contracts-domain/link";
import * as Space from "@stash/contracts-domain/space";
import * as Tag from "@stash/contracts-domain/tag";
import { Schema, SchemaTransformation } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import * as ErrorStatuses from "./error-statuses.ts";
import * as Security from "./security.ts";
import * as Timestamp from "@stash/contracts-domain/timestamp";

/** The most links one `POST /links/batch` call may carry. */
export const maxBatchSize = 500;

/** The most links one page of `GET /links` returns. */
export const maxPageSize = 100;

/**
 * The answer to `POST /links`: the stored link, and whether this save stored it (`created`) or the
 * URL was stored already, in which case the link is the existing one, unchanged. A client offers
 * Undo (deleting the link) only when `created` is true.
 */
export const SavedLink = Schema.Struct({
  ...Link.Link.fields,
  created: Schema.Boolean,
}).annotate({ identifier: "SavedLink" });
export type SavedLink = typeof SavedLink.Type;

export const SaveLinksBatch = Schema.Struct({
  links: Schema.Array(Link.SaveLinkInput).pipe(
    Schema.check(Schema.isBetweenLength(1, maxBatchSize)),
  ),
}).annotate({ identifier: "SaveLinksBatch" });
export type SaveLinksBatch = typeof SaveLinksBatch.Type;

export const SavedLinks = Schema.Struct({
  links: Schema.Array(Link.Link),
}).annotate({ identifier: "SavedLinks" });
export type SavedLinks = typeof SavedLinks.Type;

export const LinksSort = Schema.Literals(["recent"]).annotate({ identifier: "LinksSort" });
export type LinksSort = typeof LinksSort.Type;

// No identifier: it only appears in a query, where the HTTP layer encodes it as a numeric string,
// and the OpenAPI component would be a string named `PageSizeEncoded`.
export const PageSize = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ minimum: 1, maximum: maxPageSize })),
);

/**
 * Link ids in one query parameter, separated by commas (`ids=a,b,c`): at most a page of them.
 */
export const LinkIds = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Array(Link.LinkId).pipe(Schema.check(Schema.isBetweenLength(1, maxPageSize))),
    SchemaTransformation.transform<ReadonlyArray<string>, string>({
      decode: (text) => text.split(","),
      encode: (ids) => ids.join(","),
    }),
  ),
  Schema.annotateEncoded({ identifier: "LinkIds" }),
);

/**
 * Filters for `GET /links`. All are optional and combine with AND. `seen: false` means links still
 * in status `new`. `done: false` means the Inbox: links that are not `done` (`new` or `seen`), and
 * `done: true` the same as `status: "done"`. `status` also takes the old `archived`, as `done`.
 * `url` looks a link up by its URL: the page holds the one link stored for that page (the same
 * canonical URL, so tracking parameters and the like don't matter), or nothing. A client asks
 * this to learn whether a page is already saved, without saving it. `updatedSince` keeps the
 * links that changed at or after that moment (see `Link.updatedAt`): a client that follows the
 * live stream (`GET /events`) catches up with it after a gap. `ids` keeps the links with these
 * ids: a client without the stream asks for the links it is waiting on. Neither tells about
 * deleted links. `space` keeps the links in that space (the name, ignoring case). `cursor` is the
 * opaque `nextCursor` of the previous page.
 */
export const ListLinksQuery = Schema.Struct({
  status: Schema.optionalKey(Link.LinkStatusInput),
  type: Schema.optionalKey(Link.LinkType),
  tag: Schema.optionalKey(Tag.TagName),
  space: Schema.optionalKey(Space.SpaceName),
  seen: Schema.optionalKey(Schema.Boolean),
  done: Schema.optionalKey(Schema.Boolean),
  url: Schema.optionalKey(Link.Url),
  updatedSince: Schema.optionalKey(Timestamp.Timestamp),
  ids: Schema.optionalKey(LinkIds),
  cursor: Schema.optionalKey(Schema.String.pipe(Schema.check(Schema.isNonEmpty()))),
  limit: Schema.optionalKey(PageSize),
  sort: Schema.optionalKey(LinksSort),
}).annotate({ identifier: "ListLinksQuery" });
export type ListLinksQuery = typeof ListLinksQuery.Type;

/** One page of links. `nextCursor` is null on the last page. */
export const LinksPage = Schema.Struct({
  items: Schema.Array(Link.Link),
  nextCursor: Schema.NullOr(Schema.String),
}).annotate({ identifier: "LinksPage" });
export type LinksPage = typeof LinksPage.Type;

const LinkIdParams = { id: Link.LinkId };

/**
 * The user's spaces that hold links, the most links first (then by name). A count includes done
 * links, so it is how many links were saved there, not how many the Inbox shows. Each space has
 * the name and color as stored on its most recently changed link (`updatedAt`: a save, a status
 * or tag change, enrichment), which is the casing of the latest save in nearly every case.
 */
export const Spaces = Schema.Struct({
  spaces: Schema.Array(Space.SpaceSummary),
}).annotate({ identifier: "Spaces" });
export type Spaces = typeof Spaces.Type;

export class LinksGroup extends HttpApiGroup.make("links")
  .add(
    // Answers as soon as the link is stored. Enrichment runs later. `created` says whether this
    // save stored the link; a repeat save of a stored URL answers the existing one with `false`.
    HttpApiEndpoint.post("save", "/links", {
      payload: Link.SaveLinkInput,
      success: SavedLink.pipe(HttpApiSchema.status(201)),
      error: ErrorStatuses.RateLimited,
    }),
    HttpApiEndpoint.post("saveBatch", "/links/batch", {
      payload: SaveLinksBatch,
      success: SavedLinks.pipe(HttpApiSchema.status(201)),
      error: ErrorStatuses.RateLimited,
    }),
    HttpApiEndpoint.get("list", "/links", {
      query: ListLinksQuery,
      success: LinksPage,
    }),
    HttpApiEndpoint.get("spaces", "/spaces", {
      success: Spaces,
    }),
    HttpApiEndpoint.get("get", "/links/:id", {
      params: LinkIdParams,
      success: Link.Link,
      error: ErrorStatuses.NotFound,
    }),
    HttpApiEndpoint.patch("update", "/links/:id", {
      params: LinkIdParams,
      payload: Link.LinkPatch,
      success: Link.Link,
      error: ErrorStatuses.NotFound,
    }),
    HttpApiEndpoint.delete("remove", "/links/:id", {
      params: LinkIdParams,
      success: HttpApiSchema.NoContent,
      error: ErrorStatuses.NotFound,
    }),
  )
  .middleware(Security.Authorization) {}
