import * as OAuthHandler from "./oauth-handler.ts";
import * as OAuthProvider from "./oauth-provider.ts";

// Signing in from Claude goes through the web app's own sign-in, whose session cookie only an
// origin that is also `WEB_ORIGIN` sees (a custom domain). On any other origin (the old
// `workers.dev` address of a moved server, a stage without a domain, local dev) the sign-in pages
// answer 503 and say where signing in works, if anywhere. The OAuth metadata, registration and
// token endpoints keep working, and so do grants made before.
export const handleLoginNotConfigured = (
  request: Request,
  env: { readonly MCP_ORIGIN: string; readonly WEB_ORIGIN?: string | undefined },
): Response | undefined => {
  const url = new URL(request.url);
  const { pathname } = url;
  const isSignInPage =
    pathname === OAuthHandler.authorizePath ||
    pathname.startsWith(`${OAuthHandler.authorizePath}/`);
  if (!isSignInPage) return undefined;
  if (OAuthProvider.sharesWebOrigin(url.origin, env)) return undefined;
  const current = new URL(env.MCP_ORIGIN).origin;
  const message = OAuthProvider.sharesWebOrigin(current, env)
    ? `Sign in on Stash's own address: add the connector again with ${current}/mcp.\n`
    : "Signing in from Claude needs the site's own domain, which this deployment has not.\n";
  return new Response(message, {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
};
