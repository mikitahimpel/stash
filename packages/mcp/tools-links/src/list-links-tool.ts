import * as Links from "@stash/contracts-api/links";
import * as Link from "@stash/contracts-domain/link";
import * as Space from "@stash/contracts-domain/space";
import * as Tag from "@stash/contracts-domain/tag";
import type * as ApiClient from "@stash/mcp-platform/api-client";
import { Effect, Schema } from "effect";
import { Tool } from "effect/ai";
import * as LinkText from "./link-text.ts";

export const tool = Tool.make("list_links", {
  description:
    "List saved links, newest first: all recent ones, the inbox (not done yet), or only those " +
    "not yet seen. Filter by tag, type, status or space.",
  parameters: Schema.Struct({
    view: Schema.optionalKey(
      Schema.Literals(["recent", "inbox", "unseen"]).annotate({
        description:
          "recent (default): every link; inbox: links not done (new or seen); unseen: links still in status new",
      }),
    ),
    tag: Schema.optionalKey(Tag.TagName),
    space: Schema.optionalKey(
      Space.SpaceName.annotate({
        description: "A browser space from list_spaces (a Zen workspace, a tab group), any case",
      }),
    ),
    type: Schema.optionalKey(Link.LinkType),
    status: Schema.optionalKey(Link.LinkStatusInput.annotate({ description: "new, seen or done" })),
    limit: Schema.optionalKey(Links.PageSize.annotate({ description: "Page size (default 20)" })),
    cursor: Schema.optionalKey(
      Schema.String.pipe(Schema.check(Schema.isNonEmpty())).annotate({
        description: "nextCursor of the previous page",
      }),
    ),
  }),
  success: Links.LinksPage,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const viewQuery = {
  recent: {},
  inbox: { done: false },
  unseen: { seen: false },
} as const;

export const handle =
  (api: ApiClient.StashApiClient["Service"]) =>
  ({ view, ...filters }: typeof tool.parametersSchema.Type) =>
    api.links
      .list({
        query: { ...filters, ...viewQuery[view ?? "recent"], sort: "recent" },
      })
      .pipe(Effect.orDie);

export const text = ({ items, nextCursor }: typeof Links.LinksPage.Encoded) => {
  const page = LinkText.list(
    `${items.length} link${items.length === 1 ? "" : "s"}, newest first:`,
    items,
    "No saved links match.",
  );
  return nextCursor === null
    ? page
    : `${page}\nMore links: call again with cursor "${nextCursor}".`;
};
