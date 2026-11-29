import type * as LinksGroup from "@stash/contracts-api/links";
import * as Effect from "effect/Effect";
import * as LinksRepo from "../links-repo.ts";

/** The user's spaces that hold links, with how many each holds (`GET /spaces`). */
export const listSpaces = Effect.fn("listSpaces")(function* () {
  const repo = yield* LinksRepo.LinksRepo;
  return { spaces: yield* repo.spaces } satisfies LinksGroup.Spaces;
});
