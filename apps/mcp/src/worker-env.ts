import type * as ApiClient from "@stash/mcp-platform/api-client";

// Bindings and vars declared for the `Mcp` Worker in the root `alchemy.run.ts`. Keep the two in
// sync. Only the entry reads `env`.
export interface WorkerEnv extends ApiClient.ApiEnv {
  /** OAuth clients, grants and tokens. The provider requires exactly this binding name. */
  readonly OAUTH_KV: KVNamespace;
  /** Public origin of this Worker (`https://…`, or `http://localhost:<port>` in dev). */
  readonly MCP_ORIGIN: string;
  /**
   * The origin this Worker was reached at before it moved to `MCP_ORIGIN` (its `workers.dev`
   * address, on a stage with a custom domain). It keeps answering there for old connectors.
   */
  readonly MCP_LEGACY_ORIGIN?: string;
  /**
   * The web app's origin. When it is `MCP_ORIGIN` too (a custom domain), the sign-in pages use the
   * web app's sign-in (passkey or Google) through its session cookie; on other origins they answer
   * 503 (`login-not-configured.ts`).
   */
  readonly WEB_ORIGIN?: string;
}
