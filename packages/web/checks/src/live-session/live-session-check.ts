// `pnpm --filter @stash/web check:live`: checks a deployed web origin end to end with plain HTTP
// requests (no browser), and exits 1 on the first failure:
//
// 1. `GET <web>/api/auth/providers` answers 200 with whether Google is on, so the api is served
//    same-origin under `/api`.
// 2. No script or stylesheet the page loads names a `stash-api.` origin.
// 3. The session cookie round-trips on the web origin. A real session needs a person with a
//    passkey or a Google account, so the check seeds a synthetic one instead: the SHA-256 hash of a
//    random token goes straight into the deployed D1 `sessions` table through the Cloudflare API,
//    with the deploy's own credentials (the same row a passkey sign-in writes). No route or code
//    path is added to the api, so prod auth is unchanged. The cookie the api sets from
//    `/api/auth/logout` carries the same attributes as the one a sign-in sets (`cookieOptions` in
//    `@stash/backend-auth`), so a
//    small RFC 6265 cookie jar stores the session under them, as a browser would. The jar must then
//    send it on `<web>/api/auth/me` (answered 200 with the user), and `<web>/api/members/me` must
//    say it is the owner's (#177). Logging out ends the session,
//    and the row is deleted in any case.
// 4. The live stream works on the web origin: with that session, `<web>/api/events` upgrades to a
//    WebSocket through the `Web` Worker and the api to the user's `LinkEvents` Durable Object,
//    which says `stream.ready` and answers `ping` with `pong`. The stream is opened as a browser
//    on the site opens it, with `Origin: <web>`: the api accepts a cookie only from that origin, so
//    this fails when the api's `WEB_ORIGIN` is not the address checked. Without a session it
//    answers 401, and from another origin 403. The check changes no link, so it reads no
//    `link.updated` event.
// 5. With `STASH_MCP_URL` (the connector URL, `<web>/mcp` on a custom domain): the OAuth discovery
//    documents on its host name that host as the issuer and the URL as the resource, and the
//    endpoint challenges a request without a token (401) instead of serving the SPA.
// 6. With `STASH_OLD_WEB_URL` (the web Worker's `workers.dev` address, after a move to a custom
//    domain): a GET of a page answers 301 to the same path on `<web>`, and the api under `/api`
//    is still served there.
//
// Env: `STASH_WEB_URL` (the deployed web origin), `STASH_D1_DATABASE` (the api's D1 database name,
// `PROD_NAMES.Database` in `alchemy.run.ts` for stage `prod`), and `CLOUDFLARE_ACCOUNT_ID` /
// `CLOUDFLARE_API_TOKEN` through `pp run` (see docs/deploy.md). Nothing secret is printed: neither
// the account id, the token nor the session.
import * as Crypto from "node:crypto";
import * as Https from "node:https";

interface Answer {
  readonly status: number;
  readonly headers: Record<string, string | Array<string> | undefined>;
  readonly body: string;
}

const request = (
  method: string,
  url: string,
  options: { readonly headers?: Record<string, string>; readonly body?: string } = {},
): Promise<Answer> =>
  new Promise((resolve, reject) => {
    const req = Https.request(url, { method, headers: options.headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    // The URL may carry the account id, so only the error code is reported.
    req.on("error", (error: NodeJS.ErrnoException) =>
      reject(new Error(`request failed: ${error.code ?? "unknown error"}`)),
    );
    req.end(options.body);
  });

/**
 * Opens `url` as a WebSocket with `headers` (the global `WebSocket` takes none). It resolves with
 * the status when the server does not upgrade, else with the text messages it sends, a way to send
 * one, and a way to close. Server frames are not masked, and the ones read here are short text.
 */
const openStream = (
  url: URL,
  headers: Record<string, string>,
): Promise<
  | number
  | {
      readonly messages: Array<string>;
      readonly send: (text: string) => void;
      readonly close: () => void;
    }
> =>
  new Promise((resolve, reject) => {
    const req = Https.request(url, {
      headers: {
        ...headers,
        connection: "Upgrade",
        upgrade: "websocket",
        "sec-websocket-version": "13",
        "sec-websocket-key": Crypto.randomBytes(16).toString("base64"),
      },
    });
    req.on("response", (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", (error: NodeJS.ErrnoException) =>
      reject(new Error(`stream failed: ${error.code ?? "unknown error"}`)),
    );
    req.on("upgrade", (_res, socket, head) => {
      const messages: Array<string> = [];
      let buffer = Buffer.from(head);
      const read = () => {
        while (buffer.length >= 2) {
          const opcode = buffer[0]! & 0x0f;
          const length = buffer[1]! & 0x7f;
          // Longer frames are not expected here: stop reading rather than misread.
          if (length > 125 || buffer.length < 2 + length) return;
          if (opcode === 1) messages.push(buffer.toString("utf8", 2, 2 + length));
          buffer = buffer.subarray(2 + length);
        }
      };
      socket.on("data", (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        read();
      });
      socket.on("error", () => {});
      read();
      resolve({
        messages,
        // A client frame is masked: one short text frame.
        send: (text) => {
          const payload = Buffer.from(text, "utf8");
          const mask = Crypto.randomBytes(4);
          const masked = Buffer.from(payload.map((byte, i) => byte ^ mask[i % 4]!));
          socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, masked]));
        },
        close: () => socket.destroy(),
      });
    });
    req.end();
  });

const until = async (what: string, done: () => boolean, timeoutMs = 10_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`FAIL ${what} (timed out)`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set`);
  return value;
};

const check = (ok: boolean, message: string) => {
  if (!ok) throw new Error(`FAIL ${message}`);
  console.log(`ok   ${message}`);
};

// --- A minimal RFC 6265 cookie jar: host-only cookies, path match, Secure, Max-Age 0 deletes ---

interface Cookie {
  readonly name: string;
  readonly value: string;
  readonly host: string;
  readonly hostOnly: boolean;
  readonly path: string;
  readonly secure: boolean;
  readonly attributes: ReadonlyArray<string>;
}

const parseSetCookie = (header: string, from: URL): Cookie | "delete" => {
  const [pair = "", ...rest] = header.split(";").map((part) => part.trim());
  const name = pair.slice(0, pair.indexOf("="));
  const attribute = (key: string) =>
    rest.find((a) => a.toLowerCase().startsWith(`${key.toLowerCase()}=`))?.slice(key.length + 1);
  if (attribute("Max-Age") === "0") return "delete";
  const domain = attribute("Domain");
  const path = attribute("Path");
  return {
    name,
    value: pair.slice(name.length + 1),
    host: domain === undefined ? from.hostname : domain.replace(/^\./, ""),
    hostOnly: domain === undefined,
    path: path?.startsWith("/") ? path : from.pathname.replace(/\/[^/]*$/, "") || "/",
    secure: rest.some((a) => a.toLowerCase() === "secure"),
    attributes: rest,
  };
};

const pathMatches = (cookiePath: string, requestPath: string) =>
  requestPath === cookiePath ||
  (requestPath.startsWith(cookiePath) &&
    (cookiePath.endsWith("/") || requestPath[cookiePath.length] === "/"));

const cookieHeader = (jar: ReadonlyArray<Cookie>, to: URL): string =>
  jar
    .filter(
      (c) =>
        (c.hostOnly
          ? to.hostname === c.host
          : to.hostname === c.host || to.hostname.endsWith(`.${c.host}`)) &&
        pathMatches(c.path, to.pathname) &&
        (!c.secure || to.protocol === "https:"),
    )
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

// --- D1 through the Cloudflare API ---

const d1 = async () => {
  const accountId = required("CLOUDFLARE_ACCOUNT_ID");
  const token = required("CLOUDFLARE_API_TOKEN");
  const name = required("STASH_D1_DATABASE");
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const list = await request("GET", `${base}?name=${encodeURIComponent(name)}`, { headers });
  const found = (
    JSON.parse(list.body) as { result?: Array<{ uuid: string; name: string }> }
  ).result?.find((db) => db.name === name);
  if (list.status !== 200 || found === undefined) {
    throw new Error(`D1 database ${name} not found (Cloudflare API answered ${list.status})`);
  }
  return async (sql: string, params: ReadonlyArray<string>) => {
    const answer = await request("POST", `${base}/${found.uuid}/query`, {
      headers,
      body: JSON.stringify({ sql, params }),
    });
    if (answer.status !== 200) throw new Error(`D1 query answered ${answer.status}`);
  };
};

const main = async () => {
  const web = new URL(required("STASH_WEB_URL"));
  const at = (path: string) => new URL(path, web);

  // 1. The api is same-origin under /api.
  const providers = await request("GET", at("/api/auth/providers").href);
  const answered =
    providers.status === 200 ? (JSON.parse(providers.body) as { google?: unknown }) : {};
  check(
    providers.status === 200 && typeof answered.google === "boolean",
    `GET /api/auth/providers on the web origin: ${providers.status} with the providers`,
  );

  // 2. The bundle names no api origin.
  const page = await request("GET", web.href);
  const assets = [...page.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]!);
  check(assets.length > 0, `the page loads ${assets.length} bundled assets`);
  for (const asset of assets) {
    const file = await request("GET", at(asset).href);
    check(
      file.status === 200 && !file.body.includes("stash-api."),
      `${asset}: no stash-api. origin`,
    );
  }

  // 3. The session cookie round-trips on the web origin.
  const query = await d1();
  const hash = (token: string) => Crypto.createHash("sha256").update(token).digest("hex");
  const tokens = [0, 1].map(() => Crypto.randomBytes(32).toString("base64url"));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  try {
    for (const token of tokens) {
      // The owner's session (#177): the user `owner`, as a passkey sign-in writes it.
      await query(
        "INSERT INTO sessions (id, user_id, method, expires_at) VALUES (?, 'owner', 'passkey', ?)",
        [hash(token), expiresAt],
      );
    }
    const [first = "", second = ""] = tokens;

    // The cookie the api sets on the web origin, from a response to `/api/...`.
    const logoutUrl = at("/api/auth/logout");
    const ended = await request("POST", logoutUrl.href, {
      headers: { cookie: `stash_session=${first}` },
    });
    const setCookie = [ended.headers["set-cookie"] ?? []]
      .flat()
      .find((h) => h.startsWith("stash_session="));
    check(ended.status === 204 && setCookie !== undefined, "/api/auth/logout sets stash_session");
    const attributes = setCookie!.split(";").map((a) => a.trim().toLowerCase());
    for (const expected of ["path=/", "samesite=lax", "secure", "httponly"]) {
      check(attributes.includes(expected), `the cookie carries ${expected}`);
    }
    check(!attributes.some((a) => a.startsWith("domain=")), "the cookie has no Domain (host-only)");

    // Stored as `poll` would set it: the same attributes, the session's value and lifetime.
    const stored = parseSetCookie(
      setCookie!
        .replace(/^stash_session=[^;]*/, `stash_session=${second}`)
        .replace(/Max-Age=0/i, "Max-Age=2592000"),
      logoutUrl,
    );
    if (stored === "delete") throw new Error("FAIL the stored cookie would be deleted");
    const jar = [stored];

    const meUrl = at("/api/auth/me");
    const sent = cookieHeader(jar, meUrl);
    check(sent === `stash_session=${second}`, "the jar sends the cookie on /api/auth/me");
    const me = await request("GET", meUrl.href, { headers: { cookie: sent } });
    check(
      me.status === 200 && JSON.parse(me.body).kind === "user",
      `/api/auth/me: ${me.status} user`,
    );
    // The session is the owner's, and the owner still has their links after the migration to
    // users (#177): Settings → Members counts them.
    const account = await request("GET", at("/api/members/me").href, { headers: { cookie: sent } });
    const role = account.status === 200 ? JSON.parse(account.body).role : undefined;
    check(role === "owner", `/api/members/me: ${account.status} ${role}`);
    const people = await request("GET", at("/api/members").href, { headers: { cookie: sent } });
    const owner =
      people.status === 200
        ? (JSON.parse(people.body) as Array<{ role: string; links: number }>).find(
            (member) => member.role === "owner",
          )
        : undefined;
    check(
      owner !== undefined,
      `/api/members: ${people.status}, the owner has ${owner?.links} links`,
    );

    // 4. The live stream, with the same session.
    const eventsUrl = at("/api/events");
    check((await openStream(eventsUrl, {})) === 401, "/api/events without a session: 401");
    check(
      (await openStream(eventsUrl, { cookie: sent, origin: "https://other.example.com" })) === 403,
      "/api/events with the session from another origin: 403",
    );
    const stream = await openStream(eventsUrl, { cookie: sent, origin: web.origin });
    if (typeof stream === "number") throw new Error(`FAIL /api/events did not upgrade: ${stream}`);
    try {
      const types = () =>
        stream.messages.flatMap((text) => {
          try {
            return [(JSON.parse(text) as { type?: string }).type];
          } catch {
            return [];
          }
        });
      await until("the stream says stream.ready", () => types().includes("stream.ready"));
      check(true, "/api/events upgrades for the site's own Origin and says stream.ready");
      stream.send("ping");
      await until("the stream answers ping", () => stream.messages.includes("pong"));
      check(true, "the stream answers ping with pong");
    } finally {
      stream.close();
    }

    const out = await request("POST", logoutUrl.href, { headers: { cookie: sent } });
    const after = await request("GET", meUrl.href, { headers: { cookie: sent } });
    check(out.status === 204 && after.status === 401, "logout ends the session: /api/auth/me 401");
  } finally {
    for (const token of tokens) await query("DELETE FROM sessions WHERE id = ?", [hash(token)]);
  }

  // 5. The MCP server and its OAuth discovery, where the connector URL says.
  const mcpUrl = process.env["STASH_MCP_URL"];
  if (mcpUrl !== undefined && mcpUrl !== "") {
    const mcp = new URL(mcpUrl);
    const json = async (path: string) => {
      const answer = await request("GET", new URL(path, mcp).href);
      return answer.status === 200 ? (JSON.parse(answer.body) as Record<string, unknown>) : {};
    };
    const server = await json("/.well-known/oauth-authorization-server");
    check(
      server["issuer"] === mcp.origin &&
        server["authorization_endpoint"] === `${mcp.origin}/authorize` &&
        server["token_endpoint"] === `${mcp.origin}/token` &&
        server["registration_endpoint"] === `${mcp.origin}/register`,
      "the OAuth issuer and endpoints are on the connector URL's host",
    );
    const resource = await json(`/.well-known/oauth-protected-resource${mcp.pathname}`);
    check(
      resource["resource"] === mcp.href &&
        JSON.stringify(resource["authorization_servers"]) === JSON.stringify([mcp.origin]),
      "the protected resource is the connector URL",
    );
    const call = await request("POST", mcp.href, {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    check(
      call.status === 401 &&
        String(call.headers["www-authenticate"]).includes(
          `${mcp.origin}/.well-known/oauth-protected-resource${mcp.pathname}`,
        ),
      `${mcp.pathname} without a token: 401 with the resource metadata of this host`,
    );
  }

  // 6. The old workers.dev address: pages move, the api stays.
  const oldWebUrl = process.env["STASH_OLD_WEB_URL"];
  if (oldWebUrl !== undefined && oldWebUrl !== "") {
    const old = new URL(oldWebUrl);
    for (const path of ["/", "/links?q=check"]) {
      const moved = await request("GET", new URL(path, old).href);
      check(
        moved.status === 301 && moved.headers["location"] === at(path).href,
        `GET ${path} on the old host: 301 to the new host`,
      );
    }
    const health = await request("GET", new URL("/api/health", old).href);
    // A passkey challenge, as the login page asks for one: an open POST that changes no data.
    const oldPost = await request("POST", new URL("/api/auth/passkey/options", old).href);
    check(
      health.status === 200 && oldPost.status === 200,
      "the old host still serves the api under /api (GET and POST)",
    );
  }
};

/** Checks the deployed origin the env names, and sets the exit code on a failure. */
export const run = async (): Promise<void> => {
  try {
    await main();
    console.log("live session check passed");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
};
