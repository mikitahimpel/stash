// The OAuth provider on Node: OAuth 2.1 metadata, the bearer check on `/mcp`, consent, one api
// token per grant, revocation, a server that moved hosts, and the sign-in through the web app's
// session cookie. KV is in memory, the api is a stub that mints numbered tokens, and the MCP
// handler echoes the api token it was called with. All values are synthetic.
import { beforeEach, describe, expect, it } from "vitest";
import * as OAuthHandler from "../src/oauth-handler.ts";
import * as OAuthProvider from "../src/oauth-provider.ts";
import * as Testing from "../src/testing.ts";

const origin = "https://mcp.example.com";
const mcpPath = "/mcp";
const webSession = "synthetic-web-session";

/** The api's side: tokens minted for a web session, and which of them are still active. */
const makeApi = () => {
  const minted: Array<string> = [];
  const active = new Set<string>();
  const mintForSession: OAuthProvider.Options["mintForSession"] = async (session) => {
    if (session !== webSession) return null;
    const token = `synthetic-api-token-${minted.length + 1}`;
    minted.push(token);
    active.add(token);
    return { token, userId: "synthetic-user", revoke: async () => void active.delete(token) };
  };
  return {
    minted,
    active,
    mintForSession,
    isApiTokenActive: async (token: string) => active.has(token),
  };
};

/** The MCP endpoint behind the provider: answers with the api token it was given. */
const echoMcp = async (_request: Request, apiToken: string) => Response.json({ apiToken });

let api = makeApi();
let kvStore = new Map<string, string>();
let env = { OAUTH_KV: Testing.makeKv(kvStore) } as OAuthProvider.Bindings;

const makeProvider = (options: Partial<OAuthProvider.Options> = {}) =>
  OAuthProvider.make({
    // On a custom domain the MCP server shares the web app's host, so it sees the session cookie.
    env: { MCP_ORIGIN: origin, WEB_ORIGIN: origin },
    mcpPath,
    mcp: echoMcp,
    mintForSession: api.mintForSession,
    isApiTokenActive: api.isApiTokenActive,
    ...options,
  });

let provider = makeProvider();

beforeEach(() => {
  api = makeApi();
  kvStore = new Map();
  env = { OAUTH_KV: Testing.makeKv(kvStore) } as OAuthProvider.Bindings;
  provider = makeProvider();
});

const ctx = (): ExecutionContext =>
  ({ waitUntil: () => {}, passThroughOnException: () => {}, props: {} }) as never;

const sendTo = (at: string, path: string, init?: RequestInit) =>
  provider.fetch(new Request(new URL(path, at), init), env as OAuthProvider.ProviderEnv, ctx());

const send: Testing.Send = (path, init) => sendTo(origin, path, init);
const client = Testing.makeClient(origin, send);
const grants = () => Testing.grants(kvStore);

/** A request to `/mcp` with `token`, as a connector sends it. */
const callMcp = (token: string) =>
  send(mcpPath, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });

describe("OAuth metadata", () => {
  it("serves authorization server metadata (RFC 8414)", async () => {
    const response = await send("/.well-known/oauth-authorization-server");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      issuer: origin,
      authorization_endpoint: `${origin}/authorize`,
      token_endpoint: `${origin}/token`,
      registration_endpoint: `${origin}/register`,
      code_challenge_methods_supported: ["S256"],
    });
  });

  it("serves protected resource metadata for /mcp (RFC 9728)", async () => {
    const response = await send("/.well-known/oauth-protected-resource/mcp");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resource: client.resource,
      authorization_servers: [origin],
    });
  });
});

describe("MCP endpoint", () => {
  it("answers 401 with a resource_metadata challenge without a token", async () => {
    const response = await send(mcpPath, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it("answers 401 to an unknown token", async () => {
    expect((await callMcp("unknown-token")).status).toBe(401);
  });
});

describe("consent", () => {
  it("names the client and its redirect host, and signs in with a passkey or Google", async () => {
    const { html } = await client.consent(await client.register());
    expect(html).toContain(Testing.clientName);
    expect(html).toContain("client.example.com");
    expect(html).toContain("passkey or Google");
    expect(html).not.toMatch(/github/i);
  });

  it("sends an approved request to the web sign-in", async () => {
    const approved = await client.approve(await client.register());
    expect(approved.status).toBe(303);
    expect(new URL(approved.headers.get("location")!).pathname).toBe(OAuthHandler.sessionPath);
  });

  it("returns access_denied to the client when consent is denied", async () => {
    const deny = await client.approve(await client.register(), "deny");
    expect(deny.status).toBe(302);
    const redirect = new URL(deny.headers.get("location")!);
    expect(redirect.searchParams.get("error")).toBe("access_denied");
    expect(grants()).toEqual([]);
  });
});

describe("api token per grant", () => {
  it("mints one api token per grant and keeps it only encrypted in the grant", async () => {
    const token = await client.issueToken(webSession);
    expect(api.minted).toHaveLength(1);
    const stored = [...kvStore.entries()].flat().join("\n");
    expect(stored).not.toContain(api.minted[0]);

    // The MCP handler is called with that grant's api token.
    const response = await callMcp(token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ apiToken: api.minted[0] });
  });

  it("gives each grant its own api token", async () => {
    const first = await client.issueToken(webSession);
    const second = await client.issueToken(webSession);
    expect(await (await callMcp(first)).json()).toEqual({ apiToken: api.minted[0] });
    expect(await (await callMcp(second)).json()).toEqual({ apiToken: api.minted[1] });
  });

  it("asks the client to sign in again once the token is revoked in Settings", async () => {
    const token = await client.issueToken(webSession);
    expect((await callMcp(token)).status).toBe(200);

    api.active.delete(api.minted[0]!);

    const response = await callMcp(token);
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate");
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
    // The grant is gone, so a refresh cannot bring the revoked token back.
    expect(grants()).toEqual([]);
    expect((await callMcp(token)).status).toBe(401);
  });

  it("gives no grant when the api cannot mint a token", async () => {
    provider = makeProvider({ mintForSession: () => Promise.reject(new Error("unavailable")) });
    const granted = await client.authorize(await client.register(), webSession);
    expect(granted.status).toBe(302);
    const redirect = new URL(granted.headers.get("location")!);
    expect(redirect.searchParams.get("error")).toBe("server_error");
    expect(grants()).toEqual([]);
  });
});

// A deploy that moved the server to the site's host: the Worker is still reached at its old
// `workers.dev` address and at a former custom domain by connectors added before the move.
describe("a server that moved to another host", () => {
  const legacyOrigins = [
    "https://stash-mcp.example-account.workers.dev",
    "https://old.example.com",
  ];

  beforeEach(() => {
    provider = makeProvider({
      env: { MCP_ORIGIN: origin, MCP_LEGACY_ORIGINS: ` ${legacyOrigins.join(" , ")}, ` },
    });
  });

  it("names each host as its own issuer and resource", async () => {
    for (const at of [origin, ...legacyOrigins]) {
      const server = await sendTo(at, "/.well-known/oauth-authorization-server");
      expect(await server.json()).toMatchObject({
        issuer: at,
        authorization_endpoint: `${at}/authorize`,
        token_endpoint: `${at}/token`,
        registration_endpoint: `${at}/register`,
      });
      const protectedResource = await sendTo(at, "/.well-known/oauth-protected-resource/mcp");
      expect(await protectedResource.json()).toMatchObject({
        resource: `${at}/mcp`,
        authorization_servers: [at],
      });
    }
  });

  it("serves /mcp on every host: a request without a token is challenged, not lost", async () => {
    for (const at of [origin, ...legacyOrigins]) {
      const response = await sendTo(at, mcpPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain(
        `resource_metadata="${at}/.well-known/oauth-protected-resource/mcp"`,
      );
    }
  });
});

// The web app's own sign-in (passkey or Google) through the session cookie, by redirects alone,
// as the Claude iOS in-app sheet needs.
describe("web sign-in on the site's host", () => {
  /** Consent approved: returns where it sends the browser and its cookie. */
  const approveOnWeb = async () => {
    const clientId = await client.register();
    const approved = await client.approve(clientId);
    expect(approved.status).toBe(303);
    return {
      clientId,
      location: new URL(approved.headers.get("location")!),
      cookie: Testing.cookies(approved),
    };
  };

  it("sends a browser without a session to the web login, which returns to grant", async () => {
    const { clientId, location, cookie } = await approveOnWeb();
    expect(location.pathname).toBe(OAuthHandler.sessionPath);
    const back = `${location.pathname}${location.search}`;

    // Not signed in yet: the web app's login page, which comes back here.
    const toLogin = await send(back, { headers: { cookie } });
    expect(toLogin.status).toBe(302);
    const login = new URL(toLogin.headers.get("location")!);
    expect(login.pathname).toBe(OAuthHandler.loginPath);
    expect(login.searchParams.get("redirect")).toBe(back);
    // An unknown or expired session goes there too, and the request still waits.
    const stale = await send(back, { headers: { cookie: `${cookie}; stash_session=expired` } });
    expect(new URL(stale.headers.get("location")!).pathname).toBe(OAuthHandler.loginPath);

    // Signed in on the web app (a passkey, say): the session cookie rides along to this host.
    const signedIn = { cookie: `${cookie}; stash_session=${webSession}` };
    const granted = await send(back, { headers: signedIn });
    expect(granted.status).toBe(302);
    const redirect = new URL(granted.headers.get("location")!);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(Testing.clientRedirectUri);
    expect(redirect.searchParams.get("state")).toBe("client-state");
    const token = await client.exchange(clientId, redirect.searchParams.get("code")!);
    expect((await callMcp(token)).status).toBe(200);
    expect(grants()).toHaveLength(1);

    // The transaction works once.
    const again = await send(back, { headers: signedIn });
    expect(again.status).toBeGreaterThanOrEqual(400);
    expect(grants()).toHaveLength(1);
  });

  /** The minted tokens the api still accepts. */
  const stillActive = () => api.minted.filter((token) => api.active.has(token));

  it("gives no grant without the browser that approved, and leaves no token behind", async () => {
    const { location } = await approveOnWeb();
    const response = await send(`${location.pathname}${location.search}`, {
      headers: { cookie: `stash_session=${webSession}` },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(grants()).toEqual([]);
    // The token minted for it was revoked again: no unused `Claude (MCP)` in Settings.
    expect(api.minted).toHaveLength(1);
    expect(stillActive()).toEqual([]);
  });

  it("revokes the token of a forged or used state link, and keeps the granted one", async () => {
    const { location, cookie } = await approveOnWeb();
    const back = `${location.pathname}${location.search}`;
    const signedIn = { cookie: `${cookie}; stash_session=${webSession}` };
    expect((await send(back, { headers: signedIn })).status).toBe(302);
    const forged = `${OAuthHandler.sessionPath}?state=forged-state-0123456789`;
    expect((await send(forged, { headers: signedIn })).status).toBeGreaterThanOrEqual(400);
    expect((await send(back, { headers: signedIn })).status).toBeGreaterThanOrEqual(400);
    expect(api.minted).toHaveLength(3);
    expect(stillActive()).toHaveLength(1);
    expect(grants()).toHaveLength(1);
  });
});
