import { describe, expect, it } from "@effect/vitest";
import { DateTime, Effect, Exit, Layer } from "effect";
import { HttpClient, type HttpClientRequest } from "effect/http";
import { HttpApiClient, HttpApiMiddleware, HttpApiSecurity, OpenApi } from "effect/http-api";
import * as Api from "../src/stash-api.ts";
import * as Security from "../src/security.ts";

const routes = [
  ["links", "save", "POST", "/links"],
  ["links", "saveBatch", "POST", "/links/batch"],
  ["links", "list", "GET", "/links"],
  ["links", "spaces", "GET", "/spaces"],
  ["links", "get", "GET", "/links/:id"],
  ["links", "update", "PATCH", "/links/:id"],
  ["links", "remove", "DELETE", "/links/:id"],
  ["search", "search", "GET", "/search"],
  ["tabs", "report", "PUT", "/devices/:id/tabs"],
  ["tabs", "list", "GET", "/tabs"],
  ["tabs", "archive", "POST", "/tabs/archive"],
  ["devices", "list", "GET", "/devices"],
  ["devices", "activity", "GET", "/devices/activity"],
  ["devices", "register", "POST", "/devices"],
  ["devices", "sendCommand", "POST", "/devices/:id/commands"],
  ["devices", "listCommands", "GET", "/devices/:id/commands"],
  ["devices", "ackCommand", "POST", "/commands/:id/ack"],
  ["tokens", "list", "GET", "/tokens"],
  ["tokens", "create", "POST", "/tokens"],
  ["tokens", "revoke", "DELETE", "/tokens/:id"],
  ["auth", "me", "GET", "/auth/me"],
  ["auth", "deviceStart", "POST", "/auth/device/start"],
  ["auth", "devicePoll", "POST", "/auth/device/poll"],
  ["auth", "logout", "POST", "/auth/logout"],
  ["digest", "latest", "GET", "/digest/latest"],
  ["pairings", "approve", "POST", "/pairings"],
  ["pairings", "claim", "POST", "/pairings/claim"],
  ["connect", "info", "GET", "/connect/info"],
  ["events", "stream", "GET", "/events"],
  ["members", "me", "GET", "/members/me"],
  ["members", "list", "GET", "/members"],
  ["members", "remove", "DELETE", "/members/:id"],
  ["invites", "list", "GET", "/invites"],
  ["invites", "create", "POST", "/invites"],
  ["invites", "revoke", "DELETE", "/invites/:id"],
  ["invites", "check", "POST", "/invites/check"],
  ["signIn", "providers", "GET", "/auth/providers"],
  ["signIn", "passkeyOptions", "POST", "/auth/passkey/options"],
  ["signIn", "passkeySignIn", "POST", "/auth/passkey/sign-in"],
  ["signIn", "passkeySignUpOptions", "POST", "/auth/passkey/sign-up/options"],
  ["signIn", "passkeySignUp", "POST", "/auth/passkey/sign-up"],
  ["signIn", "googleStart", "GET", "/auth/google/start"],
  ["signIn", "googleCallback", "GET", "/auth/google/callback"],
  ["signIn", "methods", "GET", "/auth/methods"],
  ["signIn", "passkeyAddOptions", "POST", "/auth/passkeys/options"],
  ["signIn", "passkeyAdd", "POST", "/auth/passkeys"],
  ["signIn", "passkeyRemove", "DELETE", "/auth/passkeys/:id"],
  ["signIn", "googleLink", "POST", "/auth/google/link"],
  ["signIn", "githubLink", "POST", "/auth/github/link"],
  ["signIn", "accountRemove", "DELETE", "/auth/accounts/:id"],
] as const;

// Loosely typed view of the definition, for reflection only.
interface EndpointShape {
  readonly method: string;
  readonly path: string;
  readonly middlewares: ReadonlySet<unknown>;
}
interface GroupShape {
  readonly endpoints: Record<string, EndpointShape>;
}
const groups = Api.StashApi.groups as unknown as Record<string, GroupShape>;

const endpoint = (group: string, name: string): EndpointShape => {
  const found = groups[group]?.endpoints[name];
  if (found === undefined) throw new Error(`missing endpoint ${group}.${name}`);
  return found;
};

// Group-level middleware is copied onto each endpoint, so the endpoint is the place to look.
const isGuarded = (group: string, name: string) =>
  endpoint(group, name).middlewares.has(Security.Authorization);

const spec = OpenApi.fromApi(Api.StashApi);

// Response statuses as published in the OpenAPI document, without the generic 400 for bad input.
const statuses = (group: string, name: string) => {
  const { method, path } = endpoint(group, name);
  const operation = (spec.paths as Record<string, Record<string, { responses: object }>>)[
    path.replace(/:(\w+)/g, "{$1}")
  ]?.[method.toLowerCase()];
  return Object.keys(operation?.responses ?? {})
    .filter((status) => status !== "400")
    .sort();
};

describe("StashApi", () => {
  it("has exactly the documented groups", () => {
    expect(Object.keys(groups).sort()).toEqual(
      [
        "auth",
        "connect",
        "devices",
        "digest",
        "events",
        "invites",
        "links",
        "members",
        "pairings",
        "search",
        "signIn",
        "tabs",
        "tokens",
      ].sort(),
    );
  });

  it.each(routes)("%s.%s is %s %s", (group, name, method, path) => {
    expect(endpoint(group, name).method).toBe(method);
    expect(endpoint(group, name).path).toBe(path);
  });

  it("has no undocumented endpoints", () => {
    const all = Object.entries(groups).flatMap(([group, { endpoints }]) =>
      Object.keys(endpoints).map((name) => `${group}.${name}`),
    );
    expect(all.sort()).toEqual(routes.map(([group, name]) => `${group}.${name}`).sort());
  });

  it("guards every endpoint except the sign-in flows, the pairing claim and the invite check", () => {
    const open = routes
      .filter(([group, name]) => !isGuarded(group, name))
      .map(([group, name]) => `${group}.${name}`);
    expect(open).toEqual([
      "auth.deviceStart",
      "auth.devicePoll",
      "pairings.claim",
      "invites.check",
      "signIn.providers",
      "signIn.passkeyOptions",
      "signIn.passkeySignIn",
      "signIn.passkeySignUpOptions",
      "signIn.passkeySignUp",
      "signIn.googleStart",
      "signIn.googleCallback",
    ]);
  });

  it.each([
    ["links", "save", ["201", "401", "429"]],
    ["links", "saveBatch", ["201", "401", "429"]],
    ["links", "list", ["200", "401"]],
    ["links", "get", ["200", "401", "404"]],
    ["links", "remove", ["204", "401", "404"]],
    ["tabs", "report", ["204", "401", "403", "404", "429"]],
    ["tabs", "archive", ["201", "401", "404", "429"]],
    ["devices", "listCommands", ["200", "401", "403", "404"]],
    ["devices", "ackCommand", ["200", "401", "403", "404", "409"]],
    ["tokens", "create", ["201", "401", "404"]],
    ["auth", "deviceStart", ["200", "429"]],
    ["auth", "devicePoll", ["200", "403", "410"]],
    ["auth", "logout", ["204", "401"]],
    ["digest", "latest", ["200", "401", "404"]],
    ["devices", "activity", ["200", "401"]],
    ["pairings", "approve", ["201", "401", "409"]],
    ["pairings", "claim", ["201", "404"]],
    ["events", "stream", ["204", "401", "426"]],
    ["members", "me", ["200", "401"]],
    ["members", "list", ["200", "401", "403"]],
    ["members", "remove", ["204", "401", "403", "404", "409"]],
    ["invites", "list", ["200", "401", "403"]],
    ["invites", "create", ["201", "401", "403"]],
    ["invites", "revoke", ["204", "401", "403", "404", "409"]],
    ["invites", "check", ["200", "404"]],
    ["signIn", "passkeySignIn", ["200", "403", "429"]],
    ["signIn", "passkeySignUp", ["200", "403", "404", "429"]],
    ["signIn", "googleStart", ["302", "429"]],
    ["signIn", "googleCallback", ["302"]],
    ["signIn", "passkeyAdd", ["201", "401", "403", "409"]],
    ["signIn", "passkeyRemove", ["204", "401", "403", "404", "409"]],
    ["signIn", "accountRemove", ["204", "401", "403", "404", "409"]],
  ] as const)("%s.%s responds with %j", (group, name, expected) => {
    expect(statuses(group, name)).toEqual(expected);
  });

  it("builds an OpenAPI document with both security schemes", () => {
    expect(spec.info.title).toBe("Stash API");
    expect(Object.keys(spec.paths).sort()).toEqual(
      [...new Set(routes.map(([, , , path]) => path.replace(/:(\w+)/g, "{$1}")))].sort(),
    );
    expect(spec.components.securitySchemes).toMatchObject({
      bearer: { type: "http", scheme: "Bearer" },
      session: { type: "apiKey", in: "cookie", name: Security.sessionCookieName },
    });
  });

  it("authorizes by bearer token first, then by session cookie", () => {
    expect(Object.keys(Security.Authorization.security)).toEqual(["bearer", "session"]);
    expect(Security.Authorization.security.bearer).toBe(HttpApiSecurity.bearer);
    expect(Security.Authorization.requiredForClient).toBe(true);
  });
});

describe("HttpApiClient", () => {
  it.effect("can be derived and encodes requests from the definition", () =>
    Effect.gen(function* () {
      const sent: Array<HttpClientRequest.HttpClientRequest> = [];
      // Records each request and never answers: this test is about encoding, not transport.
      const recorder = HttpClient.make((request) => {
        sent.push(request);
        return Effect.die("stub transport");
      });
      const client = yield* HttpApiClient.make(Api.StashApi, {
        baseUrl: "https://api.example.com",
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, recorder),
            HttpApiMiddleware.layerClient(Security.Authorization, ({ next, request }) =>
              next(request),
            ),
          ),
        ),
      );

      expect(Object.keys(client).sort()).toEqual(
        [
          "auth",
          "connect",
          "devices",
          "digest",
          "events",
          "invites",
          "links",
          "members",
          "pairings",
          "search",
          "signIn",
          "tabs",
          "tokens",
        ].sort(),
      );

      const exit = yield* client.links
        .list({ query: { seen: false, limit: 10, sort: "recent" } })
        .pipe(Effect.exit);
      expect(Exit.isFailure(exit)).toBe(true);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.method).toBe("GET");
      expect(sent[0]!.url).toBe("https://api.example.com/links");
      expect(Object.fromEntries(sent[0]!.urlParams)).toEqual({
        seen: "false",
        limit: "10",
        sort: "recent",
      });

      // The catch-up filters travel as one parameter each.
      yield* client.links
        .list({
          query: {
            ids: ["link-1" as never, "link-2" as never],
            updatedSince: DateTime.makeUnsafe("2026-01-02T03:04:05.000Z"),
          },
        })
        .pipe(Effect.exit);
      expect(Object.fromEntries(sent[1]!.urlParams)).toEqual({
        ids: "link-1,link-2",
        updatedSince: "2026-01-02T03:04:05.000Z",
      });
    }),
  );
});
