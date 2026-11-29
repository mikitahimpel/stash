import { Check, Undo2 } from "@lucide/vue";
import type * as Link from "@stash/contracts-domain/link";
import type { Component } from "vue";

// A link is `new` until it is opened (its page, its Open, its address from a row), which makes it
// `seen` by itself: there is no button for that. The one action is Done (#193), which takes the
// link out of the Inbox; on a done link the same action brings it back as `seen`.

/** The status Done moves `link` to: `done`, or back to `seen` when it is done already. */
export const toggled = (link: Link.Link): Link.LinkStatus =>
  link.status === "done" ? "seen" : "done";

/** The status opening `link` moves it to: a `new` link becomes `seen`, any other stays. */
export const opened = (link: Link.Link): Link.LinkStatus | undefined =>
  link.status === "new" ? "seen" : undefined;

/** Done's keys: E, and D as an alias. */
export const doneKeys = ["E", "D"] as const;

/** The Done button of `link`: its label, icon and keys. */
export interface DoneAction {
  readonly label: string;
  readonly icon: Component;
}

export const done = (link: Link.Link): DoneAction =>
  link.status === "done" ? { label: "Not done", icon: Undo2 } : { label: "Done", icon: Check };

/** Done's keys for `aria-keyshortcuts`. */
export const keyshortcuts = doneKeys.join(" ");
