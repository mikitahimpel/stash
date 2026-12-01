import * as AtomVue from "@effect/atom-vue";
import type * as Link from "@stash/contracts-domain/link";
import * as Exit from "effect/Exit";
import * as LinksAtoms from "../links-atoms.ts";

/**
 * The save of a link pasted in the header's field (the `save` of `@stash/web-search/search-box`).
 * Call it in a component's setup. The Inbox shows a pending row at once; it stays until the feed
 * has the link, which is then selected. Answers whether the api saved the link: on a failure the
 * pending row goes and the field says so.
 */
export const useSaveTypedLink = () => {
  const registry = AtomVue.injectRegistry();
  const save = AtomVue.useAtomSet(() => LinksAtoms.saveLink, { mode: "promiseExit" });
  return async (url: Link.Url): Promise<boolean> => {
    const entry = LinksAtoms.addPending(registry, url);
    const exit = await save(url);
    if (Exit.isFailure(exit)) {
      LinksAtoms.dropPending(registry, entry.key);
      return false;
    }
    LinksAtoms.markSaved(registry, entry.key);
    LinksAtoms.selectWhenListed(registry, exit.value.id);
    return true;
  };
};
