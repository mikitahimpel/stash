import * as EnrichmentQueue from "@stash/backend-platform/enrichment-queue";
import type * as Security from "@stash/contracts-api/security";
import * as Link from "@stash/contracts-domain/link";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as LinksRepo from "../links-repo.ts";
import * as PublishLinkEvent from "../publish-link-event.ts";
import * as CanonicalizeUrl from "./canonicalize-url.ts";
import * as SaveRateLimiter from "./save-rate-limiter.ts";

/**
 * Stores the links without rate limiting and returns the stored link for each input, in order,
 * with whether this call created it (`created: false` for a link that was stored already). A
 * link whose canonical URL is already stored (or appears earlier in the same call) is not saved
 * again: the existing link is returned unchanged. Each newly stored link is enqueued for
 * enrichment and announced on the live stream (`link.updated`), so it appears in an Inbox that is
 * open on another device. A save with a space moves the link there, a stored one too (the last
 * save wins), and a stored link that moved is announced as changed. A save attributed to a
 * device (its token, or an input `deviceId` from a caller without one) also becomes that device's
 * latest save.
 */
export const storeLinks = Effect.fn("storeLinks")(function* (
  principal: Security.Principal,
  inputs: ReadonlyArray<Link.SaveLinkInput>,
) {
  const repo = yield* LinksRepo.LinksRepo;
  const queue = yield* EnrichmentQueue.EnrichmentQueue;
  const createdAt = yield* DateTime.now;
  const newLinks = inputs.map((input): LinksRepo.NewLink => ({
    id: Link.LinkId.make(crypto.randomUUID()),
    url: input.url,
    canonicalUrl: CanonicalizeUrl.canonicalize(input.url),
    title: input.title ?? null,
    tags: [...new Set(input.tags ?? [])],
    // A device token decides the device. Otherwise (the web `/save` page) the input may name it.
    sourceDeviceId: principal.kind === "device" ? principal.deviceId : (input.deviceId ?? null),
    createdAt,
    space: input.space ?? null,
  }));
  const before = yield* spacesBefore(newLinks);
  const stored = yield* repo.insertAll(newLinks);
  const inserted = stored.filter((link, i) => isCreated(link, newLinks[i]));
  yield* queue.sendBatch(inserted.map((link) => ({ linkId: link.id })));
  yield* PublishLinkEvent.saved(inserted);
  const moved = uniqueById(
    stored.filter((link, i) => !isCreated(link, newLinks[i]) && movedSpace(before, link)),
  );
  yield* Effect.forEach(moved, PublishLinkEvent.updated, { discard: true });
  return stored.map((link, i) => ({ link, created: isCreated(link, newLinks[i]) }));
});

/**
 * The stored space of each link a save with a space may move, by canonical URL. Saves without a
 * space move nothing, and cost no read.
 */
const spacesBefore = Effect.fnUntraced(function* (links: ReadonlyArray<LinksRepo.NewLink>) {
  const urls = links.flatMap((link) => (link.space == null ? [] : [link.canonicalUrl]));
  if (urls.length === 0) return new Map<string, Link.Link["space"]>();
  const repo = yield* LinksRepo.LinksRepo;
  const existing = yield* repo.findByCanonicalUrls([...new Set(urls)]);
  return new Map(existing.map((link) => [link.canonicalUrl ?? link.url, link.space]));
});

/** Whether a stored link that was there before the save now has another space. */
const movedSpace = (before: ReadonlyMap<string, Link.Link["space"]>, link: Link.Link): boolean => {
  const key = link.canonicalUrl ?? link.url;
  if (!before.has(key)) return false;
  const old = before.get(key) ?? null;
  const now = link.space ?? null;
  return old?.name !== now?.name || old?.color !== now?.color;
};

const uniqueById = (links: ReadonlyArray<Link.Link>): ReadonlyArray<Link.Link> => [
  ...new Map(links.map((link) => [link.id, link])).values(),
];

/** `storeLinks` without `created`: the stored link for each input, in order. */
export const saveLinks = (
  principal: Security.Principal,
  inputs: ReadonlyArray<Link.SaveLinkInput>,
) => Effect.map(storeLinks(principal, inputs), (saved) => saved.map(({ link }) => link));

/** Whether `stored` is the link this call inserted, not one stored before (same canonical URL). */
const isCreated = (stored: Link.Link, inserted: LinksRepo.NewLink | undefined): boolean =>
  stored.id === inserted?.id;

/** Saves a batch (an import, or "save all" of a window). The whole batch counts as one save. */
export const saveLinksBatch = Effect.fn("saveLinksBatch")(function* (
  principal: Security.Principal,
  inputs: ReadonlyArray<Link.SaveLinkInput>,
) {
  const limiter = yield* SaveRateLimiter.SaveRateLimiter;
  yield* limiter.consume;
  return yield* saveLinks(principal, inputs);
});
