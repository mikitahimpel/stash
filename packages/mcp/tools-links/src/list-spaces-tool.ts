import * as Links from "@stash/contracts-api/links";
import type * as ApiClient from "@stash/mcp-platform/api-client";
import { Effect } from "effect";
import { Tool } from "effect/ai";

export const tool = Tool.make("list_spaces", {
  description:
    "List the user's browser spaces (Zen workspaces, tab groups) that hold saved links, with " +
    "how many links each holds, done ones included. Pass a name to list_links or search_links " +
    "as space.",
  parameters: Tool.EmptyParams,
  success: Links.Spaces,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

export const handle = (api: ApiClient.StashApiClient["Service"]) => () =>
  api.links.spaces().pipe(Effect.orDie);

export const text = ({ spaces }: typeof Links.Spaces.Encoded) =>
  spaces.length === 0
    ? "No spaces yet: links saved from a Zen workspace or a tab group get one."
    : [
        `${spaces.length} space${spaces.length === 1 ? "" : "s"}, most links first:`,
        ...spaces.map(
          (space) => `- ${space.name} (${space.linkCount} link${space.linkCount === 1 ? "" : "s"})`,
        ),
      ].join("\n");
