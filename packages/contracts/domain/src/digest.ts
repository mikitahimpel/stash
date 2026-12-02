import { Schema } from "effect";
import * as Link from "./link.ts";
import * as Tag from "./tag.ts";
import * as Timestamp from "./timestamp.ts";

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)));

/**
 * What happened to the period's links. `done` counts the links marked done, by hand or by the
 * cron (which archived them before #193). A digest stored before #193 also has `archived`, which
 * decoding ignores.
 */
export const DigestTotals = Schema.Struct({
  saved: Count,
  seen: Count,
  done: Count,
}).annotate({ identifier: "DigestTotals" });
export type DigestTotals = typeof DigestTotals.Type;

export const DigestTag = Schema.Struct({
  name: Tag.TagName,
  count: Count,
}).annotate({ identifier: "DigestTag" });
export type DigestTag = typeof DigestTag.Type;

export const DigestType = Schema.Struct({
  type: Link.LinkType,
  count: Count,
}).annotate({ identifier: "DigestType" });
export type DigestType = typeof DigestType.Type;

export const DigestHighlight = Schema.Struct({
  linkId: Link.LinkId,
  url: Link.Url,
  title: Schema.NullOr(Schema.String),
  summary: Schema.NullOr(Schema.String),
}).annotate({ identifier: "DigestHighlight" });
export type DigestHighlight = typeof DigestHighlight.Type;

/** A summary of what happened to links over one period (weekly by default). */
export const Digest = Schema.Struct({
  periodStart: Timestamp.Timestamp,
  periodEnd: Timestamp.Timestamp,
  generatedAt: Timestamp.Timestamp,
  totals: DigestTotals,
  topTags: Schema.Array(DigestTag),
  /** Links of the period by type, most first. Links not classified yet are left out. */
  topTypes: Schema.Array(DigestType),
  highlights: Schema.Array(DigestHighlight),
}).annotate({ identifier: "Digest" });
export type Digest = typeof Digest.Type;
