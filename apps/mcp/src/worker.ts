import { handleLoginNotConfigured } from "@stash/mcp-auth/login-not-configured";
import * as OAuthProvider from "@stash/mcp-auth/oauth-provider";
import * as ApiClient from "@stash/mcp-platform/api-client";
import { env } from "cloudflare:workers";
import { Context, Effect, Layer, Redacted, Scheduler } from "effect";
import { HttpRouter } from "effect/http";
import * as McpServer from "./mcp-server.ts";
import type { WorkerEnv } from "./worker-env.ts";

const workerEnv = env as unknown as WorkerEnv;

// Built once per isolate at module scope, as Workers require: fibers started inside `fetch` would
// capture that request's context. Global scope allows no timers, so fibers run on a sync scheduler.
const syncScheduler = Layer.succeed(Scheduler.Scheduler)(new Scheduler.MixedScheduler("sync"));
// One api client for every grant: each request provides its grant's token as `GrantApiToken`.
const mcp = HttpRouter.toWebHandler(
  McpServer.layer(ApiClient.layer(workerEnv)).pipe(Layer.provideMerge(syncScheduler)),
);

const provider = OAuthProvider.make({
  env: workerEnv,
  mcpPath: McpServer.path,
  mcp: (request, apiToken) =>
    mcp.handler(request, Context.make(ApiClient.GrantApiToken, Redacted.make(apiToken))),
  mintForSession: (session) =>
    Effect.runPromise(
      ApiClient.createMcpTokenForSession(workerEnv, Redacted.make(session)).pipe(
        Effect.map(({ id, token, userId }) => ({
          token: Redacted.value(token),
          userId,
          revoke: () =>
            Effect.runPromise(ApiClient.revokeOwnToken(workerEnv, token, id).pipe(Effect.ignore)),
        })),
        // The session is unknown or expired: sign in again.
        Effect.catchTag("Unauthorized", () => Effect.succeed(null)),
      ),
    ),
  isApiTokenActive: (apiToken) =>
    Effect.runPromise(ApiClient.isTokenActive(workerEnv, Redacted.make(apiToken))),
});

export default {
  fetch: (request, env, ctx) =>
    handleLoginNotConfigured(request, workerEnv) ?? provider.fetch(request, env, ctx),
} satisfies ExportedHandler<OAuthProvider.ProviderEnv>;
