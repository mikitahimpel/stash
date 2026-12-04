// The `Web` Worker in front of the SPA's Static Assets (see `alchemy.run.ts`). It runs for every
// path but the static files under `/assets/` and `/downloads/`, and does three things:
//
// 1. It serves the api same-origin: `/api/*` goes to the `Api` Worker through the `API` Service
//    Binding with the `/api` prefix stripped, so the api keeps its root paths for every other
//    client. The session cookie it sets is then first-party on the web origin. This holds on every
//    host, so clients that still call an old address keep working.
// 2. On the site's own host and on its former domains it serves the MCP server and its OAuth
//    endpoints (`/mcp`, `/authorize`, `/token`, `/register`, `/.well-known/oauth-*`) from the `Mcp`
//    Worker through the `MCP` Service Binding, with the URL unchanged. The binding exists only on
//    a stage with a custom domain.
// 3. On an old host of a stage that moved (its `*.workers.dev` address, or a former domain in
//    `STASH_FORMER_HOSTS`), it answers a GET of anything else with a 301 to the same path on the
//    new host.
// 4. It answers `/.well-known/apple-app-site-association`, which lets the iPhone app use the site's
//    passkeys (`webcredentials`). The app id in it needs the Apple Team ID, which comes from env
//    (`APPLE_TEAM_ID`, public repo hygiene); without one the file is a 404.
//
// Everything else is the assets layer's: a file, or `index.html` for the client router.

/** The part of a Workers `Fetcher` (Service Binding or `ASSETS`) this Worker calls. */
export interface Fetcher {
  readonly fetch: (request: Request) => Promise<Response>;
}

/** Bindings declared for the `Web` Worker in the root `alchemy.run.ts`. Keep the two in sync. */
export interface WorkerEnv {
  /** Service Binding to the `Api` Worker. */
  readonly API: Fetcher;
  /** Service Binding to the `Mcp` Worker, when the MCP server shares the site's host. */
  readonly MCP?: Fetcher;
  /**
   * The site's own origin. The Worker redirects pages of an old `*.workers.dev` host to it, and
   * the build bakes it into the extension it puts under `/downloads/` (see `alchemy.run.ts`).
   */
  readonly STASH_WEB_ORIGIN?: string;
  /**
   * Hostnames the site was served on before `STASH_WEB_ORIGIN`, comma-separated. They still reach
   * this Worker: pages redirect to the site, `/api` and the MCP paths keep answering.
   */
  readonly STASH_FORMER_HOSTS?: string;
  /** The Apple Team ID (10 letters and digits) the iPhone app is signed with. */
  readonly APPLE_TEAM_ID?: string;
  /** The iPhone app's bundle id, when it is not `defaultAppleBundleId`. */
  readonly APPLE_BUNDLE_ID?: string;
  /** The built SPA (`apps/web/dist`), with the SPA fallback to `index.html`. */
  readonly ASSETS: Fetcher;
}

// A Workers entry may export only handlers (`workerd` rejects any other value), so the helpers
// stay private.

/** The path prefix the api is served under on the web origin. */
const apiPrefix = "/api";

/** The api path for a web path under `/api`, or `undefined` when it isn't one. */
const apiPath = (pathname: string): string | undefined => {
  if (pathname === apiPrefix) return "/";
  return pathname.startsWith(`${apiPrefix}/`) ? pathname.slice(apiPrefix.length) : undefined;
};

// The paths of the `Mcp` Worker: its endpoint, the sign-in pages, and the OAuth 2.1 endpoints and
// metadata of `@cloudflare/workers-oauth-provider`. A copy of what `apps/mcp` serves (contexts
// share no code). No route of the SPA may start with one of them (`smoke/web-worker.test.ts`).
const mcpPaths = ["/mcp", "/authorize", "/token", "/register"];
const mcpMetadataPrefix = "/.well-known/oauth-";

const isMcpPath = (pathname: string): boolean =>
  pathname.startsWith(mcpMetadataPrefix) ||
  mcpPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));

const appleAssociationPath = "/.well-known/apple-app-site-association";

/** The bundle id in `apps/ios/project.yml` (`STASH_BUNDLE_ID`). Keep the two in sync. */
const defaultAppleBundleId = "link.seelater.ios";

// Apple Team IDs are 10 upper-case letters and digits; anything else would make a file Apple
// rejects, so it is treated as unset.
const appleTeamIdPattern = /^[A-Z0-9]{10}$/;
const bundleIdPattern = /^[A-Za-z0-9.-]+$/;

// Apple's CDN fetches the file again about once a day; an hour keeps a changed Team ID quick.
const appleAssociationMaxAgeSeconds = 3600;

/**
 * The association file for the iPhone app: its app id may use this site's passkeys. `undefined`
 * when the Team ID or the bundle id is missing or malformed.
 */
const appleAssociation = (env: WorkerEnv): string | undefined => {
  const teamId = env.APPLE_TEAM_ID?.trim() ?? "";
  const bundleId = env.APPLE_BUNDLE_ID?.trim() || defaultAppleBundleId;
  if (!appleTeamIdPattern.test(teamId) || !bundleIdPattern.test(bundleId)) return undefined;
  return JSON.stringify({ webcredentials: { apps: [`${teamId}.${bundleId}`] } });
};

const appleAssociationResponse = (request: Request, env: WorkerEnv): Response => {
  const body = appleAssociation(env);
  if (body === undefined) return new Response("Not found", { status: 404 });
  const headers = {
    "content-type": "application/json",
    "cache-control": `public, max-age=${appleAssociationMaxAgeSeconds}`,
  };
  return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
};

const isRead = (request: Request): boolean => request.method === "GET" || request.method === "HEAD";

/** The site's own origin as a URL, or `undefined` when it is unset or not a URL. */
const siteOrigin = (env: WorkerEnv): URL | undefined => {
  try {
    return env.STASH_WEB_ORIGIN === undefined ? undefined : new URL(env.STASH_WEB_ORIGIN);
  } catch {
    return undefined;
  }
};

/** The hostnames in `STASH_FORMER_HOSTS`, lower-cased; blank entries are skipped. */
const formerHosts = (env: WorkerEnv): ReadonlyArray<string> =>
  (env.STASH_FORMER_HOSTS ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== "");

/** Whether `url` is on a former domain of the site. */
const isFormerDomain = (url: URL, env: WorkerEnv): boolean =>
  formerHosts(env).includes(url.hostname);

/** Whether `url` is on a host that the site has moved away from. */
const isOldHost = (url: URL, site: URL, env: WorkerEnv): boolean => {
  if (url.hostname === site.hostname) return false;
  return url.hostname.endsWith(".workers.dev") || isFormerDomain(url, env);
};

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = apiPath(url.pathname);
    if (path !== undefined) {
      url.pathname = path;
      // Method, headers (cookie, `cf-connecting-ip`, a WebSocket `upgrade`), body and redirect mode
      // are kept as they came, and the answer goes back untouched (a 101 keeps its socket).
      return env.API.fetch(new Request(url, request));
    }
    // On every host, so the old `workers.dev` one does not redirect Apple's fetch of it.
    if (url.pathname === appleAssociationPath && isRead(request)) {
      return Promise.resolve(appleAssociationResponse(request, env));
    }
    const site = siteOrigin(env);
    // Connectors added with a former domain keep their issuer and resource there.
    if (env.MCP !== undefined && isFormerDomain(url, env) && isMcpPath(url.pathname)) {
      return env.MCP.fetch(request);
    }
    if (site !== undefined && isOldHost(url, site, env)) {
      if (!isRead(request)) return env.ASSETS.fetch(request);
      const target = new URL(`${url.pathname}${url.search}`, site);
      return Promise.resolve(
        new Response(null, { status: 301, headers: { location: target.href } }),
      );
    }
    // The OAuth issuer and the MCP resource are this host, so the request goes on as it came.
    if (env.MCP !== undefined && site?.host === url.host && isMcpPath(url.pathname)) {
      return env.MCP.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
