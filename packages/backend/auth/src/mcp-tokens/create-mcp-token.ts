import * as Security from "@stash/contracts-api/security";
import * as ApiToken from "@stash/contracts-domain/api-token";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import * as SessionVerifier from "../authorization/session-verifier.ts";
import * as ApiTokenSecret from "../api-tokens/api-token-secret.ts";
import * as ApiTokensRepo from "../api-tokens/api-tokens-repo.ts";

/**
 * Mints a user token named `Claude (MCP)` for the user of a web session: the MCP sign-in on the
 * site's own host, after a passkey or Google sign-in in the web app. Claude then reads and writes
 * that user's stash and nobody else's. Each authorization gets its own token, listed and
 * revocable in the user's Settings. Only the hash is stored. `Unauthorized` for a session that
 * is unknown or expired.
 */
export const createMcpTokenForSession = Effect.fn("createMcpTokenForSession")(function* (
  session: Redacted.Redacted<string>,
) {
  const verifier = yield* SessionVerifier.SessionVerifier;
  const { user } = yield* verifier.verify(session);
  const created = yield* mintFor(user);
  return { ...created, userId: user.id };
});

const mintFor = Effect.fn("mintMcpToken")(function* (user: Security.CurrentUser["Service"]) {
  const repo = yield* ApiTokensRepo.ApiTokensRepo;
  const token = yield* ApiTokenSecret.generate;
  const info = yield* repo
    .insertUser({
      id: ApiToken.ApiTokenId.make(crypto.randomUUID()),
      name: ApiToken.mcpTokenName,
      hash: yield* ApiTokenSecret.hash(token),
      createdAt: yield* DateTime.now,
    })
    .pipe(Effect.provideService(Security.CurrentUser, user));
  return { ...info, token } satisfies ApiToken.CreatedApiToken;
});
