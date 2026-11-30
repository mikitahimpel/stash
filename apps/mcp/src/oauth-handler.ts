import {
  AuthorizationError,
  CimdFetchError,
  authorizationErrorRedirect,
  type AuthRequest,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import * as Security from "@stash/contracts-api/security";
import * as Pages from "./authorize-pages.ts";

// The interactive part of OAuth 2.1, served by the provider's `defaultHandler`:
//
//   GET  /authorize          consent page for the client (name, redirect host)
//   POST /authorize          Allow → the web sign-in (below), Deny → access_denied to the client
//   GET  /authorize/session  the web sign-in: grant for the user of the web session cookie, or
//                            send the browser to the web app's login page, which returns here
//
// The MCP server shares the web app's host (a custom domain), so it sees the web session cookie
// (`webSignIn`): the user signs in there with a passkey or Google, in the same browser (the Claude
// iOS sheet included) by redirects alone, and the api mints the grant's token for that session's
// user. An origin without the web sign-in never gets here: `login-not-configured.ts` answers its
// sign-in pages with 503.
//
// The approved request waits in the provider's upstream transaction (bound to the browser by a
// cookie), keyed by the upstream `state`. The provider itself serves metadata, `/register`,
// `/token` and the bearer check on `/mcp`.

export const authorizePath = "/authorize";
export const sessionPath = "/authorize/session";

/** The web app's login page; it opens `redirect` (a path on this host) once signed in. */
export const loginPath = "/login";

/**
 * Props stored with the grant, encrypted by the provider. The MCP handler sees them as
 * `ctx.props`. `apiToken` is the api token minted for this grant (`Claude (MCP)` in Settings): the
 * tools call the api with it.
 */
export interface Props {
  /** The Stash user the grant acts for. */
  readonly userId: string;
  readonly apiToken: string;
}

export interface Options {
  readonly origin: string;
  /**
   * The web sign-in, when this origin is the web app's (a custom domain): mints the grant's api
   * token for the user of a web session cookie, with that user's id. `null` when the session is
   * unknown or expired (the browser is sent to sign in). Rejects if the api is unreachable.
   */
  readonly webSignIn?: {
    readonly mintForSession: (session: string) => Promise<{
      readonly token: string;
      readonly userId: string;
      /** Revokes the token again: the sign-in it was minted for did not finish. Never fails. */
      readonly revoke: () => Promise<void>;
    } | null>;
  };
}

/** A cookie's value from a request's `Cookie` header. */
const cookieOf = (request: Request, name: string): string | undefined => {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
};

const html = (body: string, headers = new Headers(), status = 200) => {
  headers.set("content-type", "text/html; charset=utf-8");
  return new Response(body, { status, headers });
};

const text = (message: string, status: number) =>
  new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

const redirect = (location: string, headers = new Headers(), status = 302) => {
  headers.set("location", location);
  return new Response(null, { status, headers });
};

export const make = (options: Options) => {
  const showConsent = async (request: Request, oauth: OAuthHelpers) => {
    const authRequest = await oauth.parseAuthRequest(request);
    // Describe first: a failed client lookup leaves nothing in KV.
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return html(Pages.consent(details, consent.handle), consent.headers);
  };

  // Sends the approved request on to the web sign-in, which comes back to `sessionPath`.
  const toWebSignIn = async (
    oauth: OAuthHelpers,
    approved: { request: AuthRequest; headers: Headers },
  ) => {
    const upstream = await oauth.beginUpstream(approved.request, { headers: approved.headers });
    const location = new URL(sessionPath, options.origin);
    location.searchParams.set("state", upstream.state);
    return redirect(location.toString(), upstream.headers, 303);
  };

  const decide = async (request: Request, oauth: OAuthHelpers) => {
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    if (form.get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const approved = await oauth.approveConsent(request, handle);
    if (options.webSignIn === undefined) {
      return redirect(
        authorizationErrorRedirect(approved.request, "server_error", "Sign-in is not configured"),
        approved.headers,
      );
    }
    return toWebSignIn(oauth, approved);
  };

  const grant = async (
    oauth: OAuthHelpers,
    request: AuthRequest,
    userId: string,
    apiToken: string,
  ) => {
    const { redirectTo } = await oauth.completeAuthorization({
      request,
      userId,
      metadata: {},
      scope: request.scope,
      props: { userId, apiToken } satisfies Props,
    });
    return redirectTo;
  };

  // The web sign-in's return: grant for the session's user, or sign in first. The session is
  // checked (by minting) before the upstream transaction is taken, which works only once.
  const finishSession = async (request: Request, oauth: OAuthHelpers) => {
    const webSignIn = options.webSignIn;
    if (webSignIn === undefined) return text("Not found", 404);
    const state = new URL(request.url).searchParams.get("state") ?? "";
    const here = `${sessionPath}?${new URLSearchParams({ state })}`;
    const login = new URL(loginPath, options.origin);
    login.searchParams.set("redirect", here);
    const session = cookieOf(request, Security.sessionCookieName);
    if (session === undefined || session === "") return redirect(login.toString());
    const minted = await webSignIn.mintForSession(session).catch(() => undefined);
    if (minted === null) return redirect(login.toString());
    // The upstream transaction works once, so it is taken only with a token in hand. When it can't
    // be (a forged or stale `state`, another browser), the token goes again: none stays unused.
    const resumed = await oauth
      .finishUpstream(
        new Request(new URL(here, options.origin), {
          headers: { cookie: request.headers.get("cookie") ?? "" },
        }),
      )
      .catch(async (error: unknown) => {
        await minted?.revoke();
        throw error;
      });
    if (minted === undefined) {
      return redirect(
        authorizationErrorRedirect(
          resumed.request,
          "server_error",
          "Stash could not issue a token",
        ),
        resumed.headers,
      );
    }
    return redirect(
      await grant(oauth, resumed.request, minted.userId, minted.token),
      resumed.headers,
    );
  };

  return async (request: Request, oauth: OAuthHelpers): Promise<Response> => {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === authorizePath && request.method === "GET") {
        return await showConsent(request, oauth);
      }
      if (pathname === authorizePath && request.method === "POST") {
        return await decide(request, oauth);
      }
      if (pathname === sessionPath && request.method === "GET") {
        return await finishSession(request, oauth);
      }
      return text("Not found", 404);
    } catch (error) {
      // See the provider's docs/consent-page.md: redirect only to a validated client.
      if (error instanceof AuthorizationError && error.redirectTo !== undefined) {
        return redirect(error.redirectTo);
      }
      if (error instanceof AuthorizationError) return text(error.description, 400);
      if (error instanceof CimdFetchError) return text("This app could not be verified.", 400);
      throw error;
    }
  };
};
