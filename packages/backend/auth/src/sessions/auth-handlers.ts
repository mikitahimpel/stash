import * as ServiceContext from "@stash/backend-platform/service-context";
import * as Api from "@stash/contracts-api/api";
import * as Security from "@stash/contracts-api/security";
import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as Redacted from "effect/Redacted";
import * as EndSession from "./end-session.ts";
import type * as SessionsRepo from "./sessions-repo.ts";

/** Attributes of every cookie the sign-in groups set. */
export const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
} as const;

/** Cloudflare puts the client's address in this header. */
export const clientIpHeader = "cf-connecting-ip";

/**
 * The `auth` group of the `StashApi`: who is signed in, and signing out (which deletes the
 * session and expires its cookie). Needs `SessionsRepo` and the `Authorization` middleware.
 * Database failures are defects: the endpoints declare no error for them.
 */
export const layer = HttpApiBuilder.group(Api.StashApi, "auth", (handlers) =>
  Effect.gen(function* () {
    const context = yield* ServiceContext.capture<SessionsRepo.SessionsRepo>();
    const withContext = Effect.provideContext(context);

    return handlers
      .handle("me", () => Effect.service(Security.CurrentPrincipal))
      .handle("logout", ({ request }) =>
        Effect.gen(function* () {
          const session = request.cookies[Security.sessionCookieName];
          if (session !== undefined && session !== "") {
            yield* EndSession.endSession(Redacted.make(session)).pipe(withContext, Effect.orDie);
          }
          return yield* HttpServerResponse.empty({ status: 204 }).pipe(
            HttpServerResponse.expireCookie(Security.sessionCookieName, cookieOptions),
            Effect.orDie,
          );
        }),
      );
  }),
);
