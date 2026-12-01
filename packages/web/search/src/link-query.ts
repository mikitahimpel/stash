import * as Link from "@stash/contracts-domain/link";
import * as Schema from "effect/Schema";

// What the header's field holds: words to search for, or one link to look up and save. Text is a
// link only when it is one URL and nothing else, so several URLs, or a URL among words, search.

const isUrl = Schema.is(Link.Url);

/** A scheme at the start (`https:`). A colon before digits is a port (`localhost:3000`). */
const scheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i;

/** The last label of a site's name: letters only, two or more (`com`, `dev`). */
const topLevel = /\.[a-z]{2,}$/i;

/**
 * Whether a host typed without a scheme names a site: a dotted name that ends in letters
 * (`example.com`), or any host with a port (`localhost:3000`). One word alone (`rust`) and a
 * number (`3.5`) are searches.
 */
const looksLikeSite = (url: URL): boolean => topLevel.test(url.hostname) || url.port !== "";

/** The link in `text`, when it is exactly one URL, assuming `https://` when it has no scheme. */
export const url = (text: string): Link.Url | undefined => {
  const trimmed = text.trim();
  if (trimmed === "" || /\s/.test(trimmed)) return undefined;
  const hasScheme = scheme.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  if (!isUrl(candidate) || !URL.canParse(candidate)) return undefined;
  if (!hasScheme && !looksLikeSite(new URL(candidate))) return undefined;
  return candidate;
};

/** A link as the field names it before it is saved: the site and the path, `example.com/post`. */
export const label = (link: Link.Url): string => {
  const parsed = new URL(link);
  const host = parsed.hostname.replace(/^www\./, "");
  const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
  return `${host}${parsed.port === "" ? "" : `:${parsed.port}`}${path}`;
};
