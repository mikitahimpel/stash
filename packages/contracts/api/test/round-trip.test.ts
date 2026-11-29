import { assert, describe, layer } from "@effect/vitest";
import * as Command from "@stash/contracts-domain/command";
import * as Device from "@stash/contracts-domain/device";
import * as Errors from "@stash/contracts-domain/errors";
import * as Link from "@stash/contracts-domain/link";
import * as Space from "@stash/contracts-domain/space";
import * as Tab from "@stash/contracts-domain/tab";
import * as Tag from "@stash/contracts-domain/tag";
import * as User from "@stash/contracts-domain/user";
import { DateTime, Effect, Layer, Option, Redacted, Schema } from "effect";
import { HttpClientRequest, HttpServer } from "effect/http";
import { HttpApiBuilder, HttpApiMiddleware, HttpApiTest } from "effect/http-api";
import * as Auth from "../src/auth-group.ts";
import * as Api from "../src/stash-api.ts";
import * as Security from "../src/security.ts";

// Synthetic placeholder, not a real token.
const deviceToken = "synthetic-test-token";
const deviceId = Device.DeviceId.make("device-1");
const userId = User.UserId.make("owner");
const economics = Tag.TagName.make("economics");
const now = DateTime.makeUnsafe("2026-01-02T03:04:05.000Z");

// --- Stub server: in-memory handlers that only prove the wire format. ---

const AuthorizationStub = Layer.succeed(
  Security.Authorization,
  Security.Authorization.of({
    bearer: (handler, { credential }) =>
      Redacted.value(credential) === deviceToken
        ? handler.pipe(
            Effect.provideService(Security.CurrentPrincipal, { kind: "device", deviceId }),
            Effect.provideService(Security.CurrentUser, { id: userId, role: "owner" }),
          )
        : Effect.fail(new Errors.Unauthorized({ message: "Invalid token" })),
    session: () => Effect.fail(new Errors.Unauthorized({ message: "No session" })),
  }),
);

const links = new Map<Link.LinkId, Link.Link>();
const snapshots = new Map<Device.DeviceId, Tab.TabsSnapshot>();

const makeLink = (
  input: Link.SaveLinkInput,
  sourceDeviceId: Device.DeviceId | null,
): Link.Link => ({
  id: Link.LinkId.make(`link-${links.size + 1}`),
  url: input.url,
  canonicalUrl: null,
  title: input.title ?? null,
  status: "new",
  type: null,
  summary: null,
  language: null,
  tags: input.tags ?? [],
  sourceDeviceId,
  createdAt: now,
  imageUrl: null,
  author: null,
  enrichedAt: null,
  space: input.space ?? null,
});

const store = (link: Link.Link) => {
  links.set(link.id, link);
  return link;
};

const sourceDevice = Effect.map(Security.CurrentPrincipal, (principal) =>
  principal.kind === "device" ? principal.deviceId : null,
);

const find = (id: Link.LinkId) =>
  Option.fromNullishOr(links.get(id)).pipe(
    Effect.fromOption,
    Effect.mapError(() => new Errors.NotFound({ resource: "link", id })),
  );

const LinksStub = HttpApiBuilder.group(Api.StashApi, "links", (handlers) =>
  handlers
    .handle("save", ({ payload }) =>
      payload.url.includes("rate-limited")
        ? Effect.fail(new Errors.RateLimited({ retryAfterSeconds: 30 }))
        : Effect.map(sourceDevice, (device) => ({
            ...store(makeLink(payload, device)),
            created: true,
          })),
    )
    .handle("saveBatch", ({ payload }) =>
      Effect.map(sourceDevice, (device) => ({
        links: payload.links.map((input) => store(makeLink(input, device))),
      })),
    )
    .handle("list", ({ query }) =>
      Effect.succeed({
        items: [...links.values()].filter(
          (link) =>
            (query.status === undefined || link.status === query.status) &&
            (query.space === undefined ||
              link.space?.name.toLowerCase() === query.space.toLowerCase()) &&
            (query.seen === undefined || (link.status !== "new") === query.seen) &&
            (query.done === undefined || (link.status === "done") === query.done),
        ),
        nextCursor: null,
      }),
    )
    .handle("spaces", () => {
      const byKey = new Map<string, Space.SpaceSummary>();
      for (const link of links.values()) {
        if (link.space == null) continue;
        const key = link.space.name.toLowerCase();
        const count = byKey.get(key)?.linkCount ?? 0;
        byKey.set(key, { ...link.space, linkCount: count + 1 });
      }
      return Effect.succeed({ spaces: [...byKey.values()] });
    })
    .handle("get", ({ params }) => find(params.id))
    .handle("update", ({ params, payload }) =>
      Effect.map(find(params.id), (link) => store({ ...link, ...payload })),
    )
    .handle("remove", ({ params }) =>
      Effect.map(find(params.id), (link) => {
        links.delete(link.id);
      }),
    ),
);

const TabsStub = HttpApiBuilder.group(Api.StashApi, "tabs", (handlers) =>
  handlers
    .handle("report", ({ params, payload }) =>
      Effect.sync(() => {
        snapshots.set(params.id, { deviceId: params.id, ...payload });
      }),
    )
    .handle("list", () =>
      Effect.succeed({
        devices: [...snapshots.values()].map((snapshot) => ({
          device: {
            id: snapshot.deviceId,
            name: "Synthetic Zen",
            kind: "zen" as const,
            createdAt: now,
          },
          snapshot,
        })),
      }),
    )
    .handle("archive", ({ payload }) =>
      Effect.succeed({
        link: store(makeLink({ url: payload.url }, payload.deviceId)),
        command: {
          id: Command.CommandId.make("command-1"),
          deviceId: payload.deviceId,
          payload: { kind: "close-tab" as const, url: payload.url },
          status: "pending" as const,
          createdAt: now,
          completedAt: null,
        },
      }),
    ),
);

// Each synthetic flow id answers with one fixed outcome.
const flowId = Auth.DeviceFlowId.make("flow-1");
const AuthStub = HttpApiBuilder.group(Api.StashApi, "auth", (handlers) =>
  handlers
    .handle("me", () => Effect.service(Security.CurrentPrincipal))
    .handle("deviceStart", () =>
      Effect.succeed({
        flowId,
        userCode: "ABCD-1234",
        verificationUri: "https://example.com/login/device",
        expiresIn: 900,
        interval: 5,
      }),
    )
    .handle("devicePoll", ({ payload }) => {
      switch (payload.flowId) {
        case "flow-pending":
          return Effect.succeed({ status: "pending" as const });
        case "flow-slow":
          return Effect.succeed({ status: "slow_down" as const });
        case "flow-denied":
          return Effect.fail(new Errors.DeviceFlowDenied({ message: "Authorization denied" }));
        case "flow-not-allowed":
          return Effect.fail(new Errors.LoginNotAllowed({ message: "Login not allowed" }));
        case flowId:
          return Effect.succeed({ status: "complete" as const, me: { kind: "user" as const } });
        default:
          return Effect.fail(new Errors.DeviceFlowExpired({ message: "Unknown or expired flow" }));
      }
    })
    .handle("logout", () => Effect.void),
);

const ServerStub = Layer.mergeAll(LinksStub, TabsStub, AuthStub).pipe(
  Layer.provideMerge(AuthorizationStub),
  Layer.merge(HttpServer.layerServices),
);

// --- Client side: what a token client (extension, mac-agent, Shortcut) provides. ---

const withToken = (token: string) =>
  HttpApiMiddleware.layerClient(Security.Authorization, ({ next, request }) =>
    next(HttpClientRequest.bearerToken(request, token)),
  );

const makeClient = HttpApiTest.groups(Api.StashApi, ["links", "tabs", "auth"]);

const url = (value: string) => Schema.decodeUnknownSync(Link.Url)(value);

layer(ServerStub)("HttpApiClient round-trip", (it) => {
  describe("links", () => {
    it.effect("saves, fetches, filters, updates and deletes a link", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;

        const { created, ...saved } = yield* client.links.save({
          payload: { url: url("https://example.com/articles/one"), title: "One" },
        });
        assert.isTrue(created);
        assert.strictEqual(saved.title, "One");
        assert.strictEqual(saved.status, "new");
        assert.strictEqual(saved.sourceDeviceId, deviceId);
        assert.isTrue(DateTime.isDateTime(saved.createdAt));
        assert.isTrue(DateTime.Equivalence(saved.createdAt, now));

        const fetched = yield* client.links.get({ params: { id: saved.id } });
        assert.deepStrictEqual(fetched, saved);

        const updated = yield* client.links.update({
          params: { id: saved.id },
          payload: { status: "seen", tags: [economics] },
        });
        assert.strictEqual(updated.status, "seen");
        assert.deepStrictEqual(updated.tags, [economics]);

        const unseen = yield* client.links.list({ query: { seen: false } });
        assert.isFalse(unseen.items.some((link) => link.id === saved.id));
        const seen = yield* client.links.list({ query: { seen: true, limit: 10 } });
        assert.isTrue(seen.items.some((link) => link.id === saved.id));
        assert.isNull(seen.nextCursor);

        // A done link leaves the Inbox (`done: false`).
        const done = yield* client.links.update({
          params: { id: saved.id },
          payload: { status: "done" },
        });
        assert.strictEqual(done.status, "done");
        const inbox = yield* client.links.list({ query: { done: false } });
        assert.isFalse(inbox.items.some((link) => link.id === saved.id));

        yield* client.links.remove({ params: { id: saved.id } });

        // A space travels on the save, back on the link, and filters the list.
        const learning = yield* client.links.save({
          payload: {
            url: url("https://example.com/problems/two-sum"),
            space: { name: "Learning", color: "green" },
          },
        });
        assert.deepStrictEqual(learning.space, { name: "Learning", color: "green" });
        const inSpace = yield* client.links.list({ query: { space: "learning" } });
        assert.deepStrictEqual(
          inSpace.items.map((link) => link.id),
          [learning.id],
        );
        const { spaces } = yield* client.links.spaces();
        assert.deepStrictEqual(spaces, [{ name: "Learning", color: "green", linkCount: 1 }]);
        yield* client.links.remove({ params: { id: learning.id } });
        const missing = yield* client.links.get({ params: { id: saved.id } }).pipe(Effect.flip);
        assert.strictEqual(missing._tag, "NotFound");
      }).pipe(Effect.provide(withToken(deviceToken))),
    );

    it.effect("saves a batch", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const result = yield* client.links.saveBatch({
          payload: {
            links: [
              { url: url("https://example.com/batch/1") },
              { url: url("https://example.com/batch/2") },
            ],
          },
        });
        assert.deepStrictEqual(
          result.links.map((link) => link.url),
          ["https://example.com/batch/1", "https://example.com/batch/2"],
        );
      }).pipe(Effect.provide(withToken(deviceToken))),
    );

    it.effect("decodes RateLimited with its payload", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const error = yield* client.links
          .save({ payload: { url: url("https://example.com/rate-limited") } })
          .pipe(Effect.flip);
        assert.instanceOf(error, Errors.RateLimited);
        assert.deepStrictEqual(error, new Errors.RateLimited({ retryAfterSeconds: 30 }));
      }).pipe(Effect.provide(withToken(deviceToken))),
    );

    it.effect("rejects an empty batch before it reaches the server", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const error = yield* client.links.saveBatch({ payload: { links: [] } }).pipe(Effect.flip);
        assert.strictEqual(error._tag, "SchemaError");
      }).pipe(Effect.provide(withToken(deviceToken))),
    );

    it.effect("fails with Unauthorized for a wrong token", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const error = yield* client.links.list({ query: {} }).pipe(Effect.flip);
        assert.instanceOf(error, Errors.Unauthorized);
      }).pipe(Effect.provide(withToken("wrong-synthetic-token"))),
    );
  });

  describe("tabs", () => {
    it.effect("reports a snapshot, lists it and archives a tab", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const tab = {
          url: url("https://example.com/open/tab"),
          title: "An open tab",
          openedAt: null,
          lastSeenAt: now,
        };

        yield* client.tabs.report({
          params: { id: deviceId },
          payload: { takenAt: now, tabs: [tab] },
        });

        const all = yield* client.tabs.list();
        assert.strictEqual(all.devices.length, 1);
        const [entry] = all.devices;
        assert.strictEqual(entry!.device.id, deviceId);
        assert.deepStrictEqual(entry!.snapshot, { deviceId, takenAt: now, tabs: [tab] });

        const archived = yield* client.tabs.archive({ payload: { deviceId, url: tab.url } });
        assert.strictEqual(archived.link.url, tab.url);
        assert.deepStrictEqual(archived.command.payload, { kind: "close-tab", url: tab.url });
        assert.strictEqual(archived.command.status, "pending");
      }).pipe(Effect.provide(withToken(deviceToken))),
    );
  });

  describe("auth device flow", () => {
    const poll = (id: string) =>
      Effect.flatMap(makeClient, (client) =>
        client.auth.devicePoll({ payload: { flowId: Auth.DeviceFlowId.make(id) } }),
      );

    it.effect("starts a flow without credentials", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const started = yield* client.auth.deviceStart();
        assert.deepStrictEqual(started, {
          flowId,
          userCode: "ABCD-1234",
          verificationUri: "https://example.com/login/device",
          expiresIn: 900,
          interval: 5,
        });
      }).pipe(Effect.provide(withToken(""))),
    );

    it.effect("decodes every poll status", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* poll("flow-pending"), { status: "pending" });
        assert.deepStrictEqual(yield* poll("flow-slow"), { status: "slow_down" });
        assert.deepStrictEqual(yield* poll(flowId), {
          status: "complete",
          me: { kind: "user" },
        });
      }).pipe(Effect.provide(withToken(""))),
    );

    it.effect("decodes the typed poll errors", () =>
      Effect.gen(function* () {
        assert.instanceOf(yield* Effect.flip(poll("flow-expired")), Errors.DeviceFlowExpired);
        assert.instanceOf(yield* Effect.flip(poll("flow-denied")), Errors.DeviceFlowDenied);
        assert.instanceOf(yield* Effect.flip(poll("flow-not-allowed")), Errors.LoginNotAllowed);
      }).pipe(Effect.provide(withToken(""))),
    );

    it.effect("rejects an empty flow id before it reaches the server", () =>
      Effect.gen(function* () {
        const client = yield* makeClient;
        const error = yield* client.auth
          .devicePoll({ payload: { flowId: "" as Auth.DeviceFlowId } })
          .pipe(Effect.flip);
        assert.strictEqual(error._tag, "SchemaError");
      }).pipe(Effect.provide(withToken(""))),
    );
  });
});
