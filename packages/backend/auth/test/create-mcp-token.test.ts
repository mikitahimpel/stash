import { describe, expect, it } from "@effect/vitest";
import * as D1Database from "@stash/backend-platform/d1-database";
import * as Testing from "@stash/backend-platform/testing";
import * as ApiToken from "@stash/contracts-domain/api-token";
import * as Errors from "@stash/contracts-domain/errors";
import * as InternalApi from "@stash/contracts-api/internal-api";
import * as Effect from "effect/Effect";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApiTest from "effect/http-api/HttpApiTest";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as ApiTokenSecret from "../src/api-tokens/api-token-secret.ts";
import * as ApiTokensRepo from "../src/api-tokens/api-tokens-repo.ts";
import * as ListApiTokens from "../src/api-tokens/list-api-tokens.ts";
import * as CreateMcpToken from "../src/mcp-tokens/create-mcp-token.ts";
import * as InternalHandlers from "../src/mcp-tokens/internal-handlers.ts";
import * as SessionVerifierLive from "../src/sessions/session-verifier-live.ts";
import * as SessionsRepo from "../src/sessions/sessions-repo.ts";
import * as StartSession from "../src/sessions/start-session.ts";
import * as AuthTestLayer from "./auth-test-layer.ts";

const TestLayer = Layer.mergeAll(
  ApiTokensRepo.layer,
  SessionVerifierLive.layer.pipe(Layer.provideMerge(SessionsRepo.layer)),
).pipe(Layer.provideMerge(AuthTestLayer.layerDatabase));

describe("createMcpTokenForSession", () => {
  it.effect("mints a user token named Claude (MCP) for the session's user, storing its hash", () =>
    Effect.gen(function* () {
      const session = yield* StartSession.startSession(Testing.owner.id, { method: "google" });
      const created = yield* CreateMcpToken.createMcpTokenForSession(session.token);
      expect(created.userId).toBe(Testing.owner.id);
      expect(created.deviceId).toBeNull();
      expect(created.name).toBe(ApiToken.mcpTokenName);
      expect(Redacted.value(created.token).startsWith(ApiTokenSecret.prefix)).toBe(true);

      const rows = yield* D1Database.Database.use((db) =>
        db.all(D1Database.sql`SELECT device_id, name, user_id, hash FROM api_tokens`),
      );
      expect(rows).toEqual([
        {
          device_id: null,
          name: ApiToken.mcpTokenName,
          user_id: Testing.owner.id,
          hash: yield* ApiTokenSecret.hash(created.token),
        },
      ]);
      expect(yield* ListApiTokens.listApiTokens).toEqual([
        {
          id: created.id,
          deviceId: null,
          name: ApiToken.mcpTokenName,
          createdAt: created.createdAt,
          revokedAt: null,
          lastUsedAt: null,
        },
      ]);
      expect(yield* ListApiTokens.listApiTokens.pipe(Testing.as(Testing.member))).toEqual([]);
    }).pipe(Effect.provide(TestLayer)),
  );
});

describe("internal handlers", () => {
  const server = InternalHandlers.layer.pipe(
    Layer.provideMerge(TestLayer),
    Layer.merge(HttpServer.layerServices),
  );

  it.effect("serves the session mint without any credential, and refuses an unknown session", () =>
    Effect.gen(function* () {
      const session = yield* StartSession.startSession(Testing.member.id, { method: "passkey" });
      const client = yield* HttpApiTest.groups(InternalApi.InternalApi, ["internal"]);
      const created = yield* client.internal.createMcpTokenForSession({
        payload: { session: Redacted.value(session.token) },
      });
      expect(created.userId).toBe(Testing.member.id);
      expect(created.name).toBe(ApiToken.mcpTokenName);
      expect(
        (yield* ListApiTokens.listApiTokens.pipe(Testing.as(Testing.member))).map((t) => t.id),
      ).toEqual([created.id]);
      expect(yield* ListApiTokens.listApiTokens).toEqual([]);

      const error = yield* client.internal
        .createMcpTokenForSession({ payload: { session: "synthetic-unknown-session" } })
        .pipe(Effect.flip);
      expect(error).toBeInstanceOf(Errors.Unauthorized);
    }).pipe(Effect.provide(server)),
  );
});
