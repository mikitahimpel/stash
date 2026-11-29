import * as ServiceContext from "@stash/backend-platform/service-context";
import * as InternalApi from "@stash/contracts-api/internal-api";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type * as SessionVerifier from "../authorization/session-verifier.ts";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as ApiTokensRepo from "../api-tokens/api-tokens-repo.ts";
import * as CreateMcpToken from "./create-mcp-token.ts";

/**
 * The `internal` group of the `InternalApi`. Needs `ApiTokensRepo` and `SessionVerifier`. Serve
 * it only where a Service Binding is the sole caller: it has no auth middleware.
 */
export const layer = HttpApiBuilder.group(InternalApi.InternalApi, "internal", (handlers) =>
  Effect.gen(function* () {
    const context = yield* ServiceContext.capture<
      ApiTokensRepo.ApiTokensRepo | SessionVerifier.SessionVerifier
    >();
    return handlers.handle("createMcpTokenForSession", ({ payload }) =>
      CreateMcpToken.createMcpTokenForSession(Redacted.make(payload.session)).pipe(
        Effect.provideContext(context),
        Effect.catchTag("DatabaseError", Effect.die),
      ),
    );
  }),
);
