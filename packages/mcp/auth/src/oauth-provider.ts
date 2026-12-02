import { OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import * as OAuthHandler from "./oauth-handler.ts";

/** The Worker bindings and vars the provider reads. The Worker's own `env` extends these. */
export interface Bindings {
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

/** The provider adds its helpers to the `env` its `defaultHandler` sees. */
export type ProviderEnv = Bindings & { readonly OAUTH_PROVIDER: OAuthHelpers };

export interface Options {
  readonly env: Pick<Bindings, "MCP_ORIGIN" | "MCP_LEGACY_ORIGIN" | "WEB_ORIGIN">;
  /** The MCP endpoint (`/mcp`). The provider protects this path and everything under it. */
  readonly mcpPath: string;
  /** Serves an authenticated MCP request, calling the api with the grant's `apiToken`. */
  readonly mcp: (request: Request, apiToken: string) => Promise<Response>;
  /**
   * Mints a grant's api token for a web session's user (see `OAuthHandler.Options.webSignIn`).
   * Used only by the provider of the origin that is also `WEB_ORIGIN`.
   */
  readonly mintForSession: NonNullable<OAuthHandler.Options["webSignIn"]>["mintForSession"];
  /** Whether the api still accepts a grant's token: `false` once it is revoked in Settings. */
  readonly isApiTokenActive: (apiToken: string) => Promise<boolean>;
}

/** Whether `origin` is the web app's too, so its sign-in pages see the web session cookie. */
export const sharesWebOrigin = (
  origin: string,
  env: { readonly WEB_ORIGIN?: string | undefined },
) =>
  env.WEB_ORIGIN !== undefined &&
  env.WEB_ORIGIN !== "" &&
  new URL(env.WEB_ORIGIN).origin === origin;

/**
 * The Worker's `fetch`. A deploy that moved the server to another host keeps answering on the old
 * one (`MCP_LEGACY_ORIGIN`), so connectors added with the old URL keep working: the provider
 * serves only its own resource (a request for `/mcp` on any other origin gets 404) and names its
 * origin as the issuer, so each origin gets a provider of its own. Both read the same KV, and a
 * grant stays bound to the resource it was made for. A request on any other host gets the
 * provider of `MCP_ORIGIN`.
 */
export const make = (options: Options) => {
  const { MCP_ORIGIN, MCP_LEGACY_ORIGIN } = options.env;
  const current = makeFor(new URL(MCP_ORIGIN).origin, options);
  if (MCP_LEGACY_ORIGIN === undefined || MCP_LEGACY_ORIGIN === "") return current;
  const legacyOrigin = new URL(MCP_LEGACY_ORIGIN).origin;
  if (legacyOrigin === new URL(MCP_ORIGIN).origin) return current;
  const legacy = makeFor(legacyOrigin, options);
  return {
    fetch: (request: Request, env: ProviderEnv, ctx: ExecutionContext) =>
      (new URL(request.url).origin === legacyOrigin ? legacy : current).fetch(
        request as never,
        env,
        ctx,
      ),
  };
};

/**
 * The provider of one origin: OAuth 2.1 metadata, dynamic client registration and tokens from
 * `@cloudflare/workers-oauth-provider`, the bearer check on `/mcp`, and the consent page that
 * signs in through the web app (on the origin that is also `WEB_ORIGIN`).
 */
const makeFor = (origin: string, options: Options) => {
  const { mcp, mcpPath, isApiTokenActive, mintForSession } = options;
  const handleOAuth = OAuthHandler.make({
    origin,
    ...(sharesWebOrigin(origin, options.env) ? { webSignIn: { mintForSession } } : {}),
  });

  // The bearer challenge the provider sends for an invalid token, so the client signs in again.
  const reauthorize = () =>
    new Response(null, {
      status: 401,
      headers: {
        "cache-control": "no-store",
        "www-authenticate": `Bearer realm="OAuth", resource_metadata="${origin}/.well-known/oauth-protected-resource${mcpPath}", error="invalid_token", error_description="The Stash token was revoked. Sign in again."`,
      },
    });

  // The provider has checked the bearer and decrypted the grant's props. A grant whose api token
  // is gone (revoked in Settings, or a grant from before tokens were minted) is revoked here too:
  // a refresh would only bring the same token back, so the client must run the sign-in again.
  const serveMcp = async (request: Request, env: ProviderEnv, ctx: ExecutionContext) => {
    const { props, auth } = ctx as ExecutionContext & {
      readonly props?: Partial<OAuthHandler.Props>;
      readonly auth?: { readonly token?: string };
    };
    const apiToken = props?.apiToken;
    if (apiToken !== undefined && (await isApiTokenActive(apiToken))) {
      return mcp(request, apiToken);
    }
    const token =
      auth?.token === undefined ? null : await env.OAUTH_PROVIDER.unwrapToken(auth.token);
    if (token !== null) await env.OAUTH_PROVIDER.revokeGrant(token.grantId, token.userId);
    return reauthorize();
  };

  return new OAuthProvider<ProviderEnv>({
    apiRoute: mcpPath,
    apiHandler: {
      fetch: (request, env, ctx) => serveMcp(request as unknown as Request, env, ctx) as never,
    },
    defaultHandler: {
      fetch: (request, env) =>
        handleOAuth(request as unknown as Request, env.OAUTH_PROVIDER) as never,
    },
    authorizeEndpoint: OAuthHandler.authorizePath,
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    resourceMetadata: {
      resource: `${origin}${mcpPath}`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      resource_name: "Stash",
    },
  });
};
