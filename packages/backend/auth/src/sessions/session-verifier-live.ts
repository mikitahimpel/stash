import * as Errors from "@stash/contracts-domain/errors";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SessionVerifier from "../authorization/session-verifier.ts";
import * as SessionToken from "./session-token.ts";
import * as SessionsRepo from "./sessions-repo.ts";

const unauthorized = (message: string) => new Errors.Unauthorized({ message });

/**
 * Accepts a session cookie whose session exists, has not expired and whose user still exists.
 * Expired sessions are deleted on sight. Database failures are defects.
 */
export const layer: Layer.Layer<SessionVerifier.SessionVerifier, never, SessionsRepo.SessionsRepo> =
  Layer.effect(SessionVerifier.SessionVerifier)(
    Effect.gen(function* () {
      const repo = yield* SessionsRepo.SessionsRepo;
      return SessionVerifier.SessionVerifier.of({
        verify: Effect.fn("SessionVerifier.verify")(function* (session) {
          const id = yield* SessionToken.hash(session);
          const stored = yield* repo.find(id).pipe(Effect.orDie);
          if (Option.isNone(stored)) return yield* unauthorized("Unknown session");
          if (DateTime.isLessThanOrEqualTo(stored.value.expiresAt, yield* DateTime.now)) {
            yield* repo.remove(id).pipe(Effect.orDie);
            return yield* unauthorized("Session expired");
          }
          const { userId, role } = stored.value;
          return {
            principal: { kind: "user" },
            user: { id: userId, role },
          } satisfies SessionVerifier.Verified;
        }),
      });
    }),
  );
