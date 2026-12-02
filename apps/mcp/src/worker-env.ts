import type * as OAuthProvider from "@stash/mcp-auth/oauth-provider";
import type * as ApiClient from "@stash/mcp-platform/api-client";

// Bindings and vars declared for the `Mcp` Worker in the root `alchemy.run.ts`. Keep the two in
// sync. Only the entry reads `env`.
export interface WorkerEnv extends ApiClient.ApiEnv, OAuthProvider.Bindings {}
