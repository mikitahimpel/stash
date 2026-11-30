import type * as Invite from "@stash/contracts-domain/invite";
import { StashApiClient } from "@stash/web-api-client/stash-api-client";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";

/**
 * Whether an invite link still works, asked before anyone signs in: `open` (until `expiresAt`),
 * or `closed` when it was used, revoked, has expired or never existed (the api does not say
 * which).
 */
export type InviteState =
  | { readonly state: "open"; readonly expiresAt: DateTime.Utc }
  | { readonly state: "closed" };

/** Asks the api about the invite `token`. One atom per token. */
export const invite = Atom.family((token: Invite.InviteToken) =>
  StashApiClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* StashApiClient;
      return yield* client.invites.check({ payload: { token } }).pipe(
        Effect.map((open): InviteState => ({ state: "open", expiresAt: open.expiresAt })),
        Effect.catchTag("NotFound", () => Effect.succeed<InviteState>({ state: "closed" })),
      );
    }),
  ),
);
