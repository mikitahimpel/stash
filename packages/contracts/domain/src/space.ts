import { Schema } from "effect";

/**
 * A space's name as the user wrote it in their browser. Decoding trims it, and the trimmed name
 * has 1–200 characters.
 */
export const SpaceName = Schema.Trim.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(200)),
  Schema.annotateEncoded({ identifier: "SpaceName" }),
);
export type SpaceName = typeof SpaceName.Type;

/**
 * The colors a space may have: the tab group colors, the same set in Firefox and in Chrome.
 * A browser color outside the set is no color.
 */
export const SpaceColor = Schema.Literals([
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
]).annotate({ identifier: "SpaceColor" });
export type SpaceColor = typeof SpaceColor.Type;

/**
 * A group of tabs the user named in their browser: a Zen workspace, a Firefox or Chrome tab
 * group, a Safari tab group. Unlike a window, it outlives a run of the browser. Two spaces are the
 * same space when their trimmed names are equal ignoring case (`toLowerCase`); the color only
 * decorates it.
 */
export const Space = Schema.Struct({
  name: SpaceName,
  color: Schema.optionalKey(SpaceColor),
}).annotate({ identifier: "Space" });
export type Space = typeof Space.Type;

/** A space of the user with how many of their links are in it. */
export const SpaceSummary = Schema.Struct({
  ...Space.fields,
  linkCount: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))),
}).annotate({ identifier: "SpaceSummary" });
export type SpaceSummary = typeof SpaceSummary.Type;
