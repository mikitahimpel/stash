import * as Space from "@stash/contracts-domain/space";
import * as Schema from "effect/Schema";

/**
 * How a space is stored on a row: its name as saved, `space_key` for matching and a color.
 * Every backend table with a space reads and matches it through this module.
 */

/** The `space_key` of a name: two names are one space when they match ignoring case. */
export const key = (name: string): string => name.trim().toLowerCase();

const isSpaceName = Schema.is(Space.SpaceName);
const isSpaceColor = Schema.is(Space.SpaceColor);

/** The space of a row's name and color columns: none without a valid name, an odd color dropped. */
export const fromColumns = (name: string | null, color: string | null): Space.Space | null => {
  if (name === null || !isSpaceName(name)) return null;
  return isSpaceColor(color) ? { name, color } : { name };
};
