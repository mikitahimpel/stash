import { describe, expect, it } from "@effect/vitest";
import * as D1Database from "@stash/backend-platform/d1-database";
import * as Testing from "@stash/backend-platform/testing";
import * as Api from "@stash/contracts-api/api";
import * as Security from "@stash/contracts-api/security";
import * as Device from "@stash/contracts-domain/device";
import * as Errors from "@stash/contracts-domain/errors";
import * as Link from "@stash/contracts-domain/link";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApiMiddleware from "effect/http-api/HttpApiMiddleware";
import * as HttpApiTest from "effect/http-api/HttpApiTest";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import * as DevicesHandlers from "../src/devices-handlers.ts";
import * as TabsHandlers from "../src/tabs-handlers.ts";
import * as TabsTestLayer from "./tabs-test-layer.ts";

// End to end through the contracts `StashApi`: request encoding, routing and the `tabs` and
// `devices` handlers, on an in-memory D1, queue and KV. `Authorization` is stubbed: a bearer token
// names a synthetic device, and anything else is `Unauthorized`.

const tokens: Record<
  string,
  { readonly principal: Security.Principal; readonly user: Security.CurrentUser["Service"] }
> = {
  "token-zen-a": { principal: TabsTestLayer.asDevice(TabsTestLayer.zenA), user: Testing.owner },
  "token-zen-b": { principal: TabsTestLayer.asDevice(TabsTestLayer.zenB), user: Testing.owner },
  "token-owner": { principal: { kind: "user" }, user: Testing.owner },
  "token-member": { principal: { kind: "user" }, user: Testing.member },
  "token-member-zen": {
    principal: TabsTestLayer.asDevice(TabsTestLayer.memberZen),
    user: Testing.member,
  },
};

const unauthorized = new Errors.Unauthorized({ message: "Invalid token" });

const layerAuthorizationStub = Layer.succeed(Security.Authorization)({
  bearer: (handler, { credential }) => {
    const known = tokens[Redacted.value(credential)];
    return known === undefined
      ? Effect.fail(unauthorized)
      : handler.pipe(
          Effect.provideService(Security.CurrentPrincipal, known.principal),
          Effect.provideService(Security.CurrentUser, known.user),
        );
  },
  session: () => Effect.fail(unauthorized),
});

const server = Layer.mergeAll(TabsHandlers.layer, DevicesHandlers.layer).pipe(
  Layer.provideMerge(layerAuthorizationStub),
  Layer.provideMerge(TabsTestLayer.layer),
  Layer.merge(HttpServer.layerServices),
);

/** A client that sends `token` as its bearer token, or no credential at all. */
const clientAs = (token?: string) =>
  HttpApiTest.groups(Api.StashApi, ["tabs", "devices"]).pipe(
    Effect.provide(
      HttpApiMiddleware.layerClient(Security.Authorization, ({ next, request }) =>
        next(token === undefined ? request : HttpClientRequest.bearerToken(request, token)),
      ),
    ),
  );

const url = (value: string) => Link.Url.make(value);
const takenAt = DateTime.makeUnsafe("2026-02-01T10:00:00.000Z");
const tab = (value: string) => ({
  url: url(value),
  title: null,
  openedAt: null,
  lastSeenAt: takenAt,
});

describe("tabs and devices handlers", () => {
  it.effect("reports a snapshot and lists it grouped by device", () =>
    Effect.gen(function* () {
      const { tabs } = yield* clientAs("token-zen-a");
      yield* tabs.report({
        params: { id: TabsTestLayer.zenA },
        payload: { takenAt, tabs: [tab("https://example.com/a")] },
      });
      const { devices } = yield* tabs.list();
      expect(
        devices.map((entry) => [entry.device.id, entry.snapshot?.tabs.length ?? null]),
      ).toEqual([
        [TabsTestLayer.zenA, 1],
        [TabsTestLayer.zenB, null],
        [TabsTestLayer.macAgent, null],
        [TabsTestLayer.iphone, null],
      ]);
    }).pipe(Effect.provide(server)),
  );

  it.effect("answers 403 when a device writes another device's tabs or reads its commands", () =>
    Effect.gen(function* () {
      const asA = yield* clientAs("token-zen-a");
      const asB = yield* clientAs("token-zen-b");

      const report = yield* asB.tabs
        .report({ params: { id: TabsTestLayer.zenA }, payload: { takenAt, tabs: [] } })
        .pipe(Effect.flip);
      expect(report).toBeInstanceOf(Errors.Forbidden);

      const command = yield* asA.devices.sendCommand({
        params: { id: TabsTestLayer.zenA },
        payload: { kind: "close-tab", url: url("https://example.com/a") },
      });
      const list = yield* asB.devices
        .listCommands({ params: { id: TabsTestLayer.zenA }, query: {} })
        .pipe(Effect.flip);
      expect(list).toBeInstanceOf(Errors.Forbidden);
      const ack = yield* asB.devices
        .ackCommand({ params: { id: command.id }, payload: { status: "done" } })
        .pipe(Effect.flip);
      expect(ack).toBeInstanceOf(Errors.Forbidden);
    }).pipe(Effect.provide(server)),
  );

  it.effect("answers 401 without a valid credential", () =>
    Effect.gen(function* () {
      for (const token of [undefined, "token-unknown"]) {
        const { tabs, devices } = yield* clientAs(token);
        expect(
          yield* tabs
            .report({ params: { id: TabsTestLayer.zenA }, payload: { takenAt, tabs: [] } })
            .pipe(Effect.flip),
        ).toBeInstanceOf(Errors.Unauthorized);
        expect(yield* tabs.list().pipe(Effect.flip)).toBeInstanceOf(Errors.Unauthorized);
        expect(
          yield* devices
            .listCommands({ params: { id: TabsTestLayer.zenA }, query: {} })
            .pipe(Effect.flip),
        ).toBeInstanceOf(Errors.Unauthorized);
      }
    }).pipe(Effect.provide(server)),
  );

  it.effect("runs a command from pending to done over HTTP", () =>
    Effect.gen(function* () {
      const { devices } = yield* clientAs("token-zen-a");
      const command = yield* devices.sendCommand({
        params: { id: TabsTestLayer.zenA },
        payload: { kind: "close-tab", url: url("https://example.com/a") },
      });
      expect(command.status).toBe("pending");
      const pending = { params: { id: TabsTestLayer.zenA }, query: { status: "pending" } } as const;
      expect(yield* devices.listCommands(pending)).toEqual([command]);

      const done = yield* devices.ackCommand({
        params: { id: command.id },
        payload: { status: "done" },
      });
      expect(done.status).toBe("done");
      expect(yield* devices.listCommands(pending)).toEqual([]);

      const again = yield* devices
        .ackCommand({ params: { id: command.id }, payload: { status: "done" } })
        .pipe(Effect.flip);
      expect(again).toBeInstanceOf(Errors.Conflict);
    }).pipe(Effect.provide(server)),
  );

  it.effect("registers and lists devices", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-03-01T00:00:00.000Z"));
      const { devices } = yield* clientAs("token-zen-a");
      const registered = yield* devices.register({
        payload: { name: "Synthetic iPad", kind: "ios" },
      });
      expect(registered).toMatchObject({ name: "Synthetic iPad", kind: "ios" });
      const listed = yield* devices.list();
      expect(listed.map((device) => device.id)).toEqual([
        TabsTestLayer.zenA,
        TabsTestLayer.zenB,
        TabsTestLayer.macAgent,
        TabsTestLayer.iphone,
        registered.id,
      ]);
    }).pipe(Effect.provide(server)),
  );

  it.effect("marks a tab done: saves the link as done and queues close-tab for its device", () =>
    Effect.gen(function* () {
      const { tabs } = yield* clientAs("token-zen-a");
      const archived = yield* tabs.archive({
        payload: {
          deviceId: TabsTestLayer.zenB,
          url: url("https://www.example.com/read-later?utm_source=x"),
          title: "Read later",
          space: { name: "Learning" },
        },
      });
      expect(archived.link).toMatchObject({
        canonicalUrl: "https://example.com/read-later",
        title: "Read later",
        space: { name: "Learning" },
        status: "done",
        sourceDeviceId: TabsTestLayer.zenA,
      });
      expect(archived.command).toMatchObject({
        deviceId: TabsTestLayer.zenB,
        status: "pending",
        payload: { kind: "close-tab", url: "https://www.example.com/read-later?utm_source=x" },
      });
      const queued = yield* Testing.TestEnrichmentQueue.use((queue) => queue.drain);
      expect(queued).toEqual([{ linkId: archived.link.id }]);

      const asB = yield* clientAs("token-zen-b");
      expect(
        yield* asB.devices.listCommands({
          params: { id: TabsTestLayer.zenB },
          query: { status: "pending" },
        }),
      ).toEqual([archived.command]);

      const unknown = yield* tabs
        .archive({
          payload: {
            deviceId: Device.DeviceId.make("device-unknown"),
            url: url("https://example.com/x"),
          },
        })
        .pipe(Effect.flip);
      expect(unknown).toBeInstanceOf(Errors.NotFound);
    }).pipe(Effect.provide(server)),
  );

  it.effect("starts a new device view only, and its user switches it (#196)", () =>
    Effect.gen(function* () {
      const owner = yield* clientAs("token-owner");
      const registered = yield* owner.devices.register({
        payload: { name: "Synthetic laptop", kind: "zen" },
      });
      expect(registered.mode).toBe("view");

      const control = yield* owner.devices.update({
        params: { id: registered.id },
        payload: { mode: "control" },
      });
      expect(control).toEqual({ ...registered, mode: "control" });
      const listed = yield* owner.devices.list();
      expect(listed.find((device) => device.id === registered.id)?.mode).toBe("control");
      const events = yield* Testing.TestLinkEvents.use((it) => it.publishedTo(Testing.owner.id));
      expect(events.at(-1)).toMatchObject({ type: "device.updated", device: control });

      // A device token changes its own device, never another one.
      const asA = yield* clientAs("token-zen-a");
      const own = yield* asA.devices.update({
        params: { id: TabsTestLayer.zenA },
        payload: { mode: "view" },
      });
      expect(own.mode).toBe("view");
      const other = yield* asA.devices
        .update({ params: { id: TabsTestLayer.zenB }, payload: { mode: "view" } })
        .pipe(Effect.flip);
      expect(other).toBeInstanceOf(Errors.Forbidden);

      // Another user's device does not exist.
      const member = yield* clientAs("token-member");
      const missing = yield* member.devices
        .update({ params: { id: TabsTestLayer.zenB }, payload: { mode: "view" } })
        .pipe(Effect.flip);
      expect(missing).toBeInstanceOf(Errors.NotFound);
      expect((yield* owner.devices.list()).find((d) => d.id === TabsTestLayer.zenB)?.mode).toBe(
        "control",
      );
    }).pipe(Effect.provide(server)),
  );

  it.effect("queues nothing for a view-only device: 409, and Done only saves (#196)", () =>
    Effect.gen(function* () {
      const owner = yield* clientAs("token-owner");
      yield* owner.devices.update({
        params: { id: TabsTestLayer.zenB },
        payload: { mode: "view" },
      });

      const refused = yield* owner.devices
        .sendCommand({
          params: { id: TabsTestLayer.zenB },
          payload: { kind: "close-tab", url: url("https://example.com/a") },
        })
        .pipe(Effect.flip);
      expect(refused).toBeInstanceOf(Errors.Conflict);
      expect(refused).toMatchObject({
        message: expect.stringContaining("Synthetic Zen B is view only"),
      });

      const archived = yield* owner.tabs.archive({
        payload: { deviceId: TabsTestLayer.zenB, url: url("https://example.com/b") },
      });
      expect(archived.link.status).toBe("done");
      expect(archived.command).toBeNull();
      expect(
        yield* owner.devices.listCommands({ params: { id: TabsTestLayer.zenB }, query: {} }),
      ).toEqual([]);
    }).pipe(Effect.provide(server)),
  );

  it.effect("reports each device's activity: token use, tabs snapshot and last save", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-03-01T00:00:00.000Z"));
      const { devices, tabs } = yield* clientAs("token-zen-a");
      const none = yield* devices.activity();
      expect(none.map((it) => [it.deviceId, it.lastSeenAt, it.lastSave])).toEqual([
        [TabsTestLayer.zenA, null, null],
        [TabsTestLayer.zenB, null, null],
        [TabsTestLayer.macAgent, null, null],
        [TabsTestLayer.iphone, null, null],
      ]);

      // A tabs snapshot from zen A, a save from zen B, a token use by the Mac.
      yield* tabs.report({
        params: { id: TabsTestLayer.zenA },
        payload: { takenAt, tabs: [tab("https://example.com/open")] },
      });
      const archived = yield* (yield* clientAs("token-zen-b")).tabs.archive({
        payload: {
          deviceId: TabsTestLayer.zenB,
          url: url("https://example.com/saved"),
          title: "A synthetic save",
        },
      });
      yield* D1Database.Database.use((db) =>
        db.run(
          D1Database.sql`INSERT INTO api_tokens (user_id, id, device_id, hash, last_used_at)
            VALUES ('owner', 'token-mac', ${TabsTestLayer.macAgent}, 'hash-mac', '2026-02-15T00:00:00.000Z')`,
        ),
      );

      const [zenA, zenB, mac, iphone] = yield* devices.activity();
      expect(zenA?.lastSeenAt).toEqual(takenAt);
      expect(zenA?.lastSave).toBeNull();
      expect(zenB?.lastSave).toEqual({
        at: DateTime.makeUnsafe("2026-03-01T00:00:00.000Z"),
        linkId: archived.link.id,
        url: "https://example.com/saved",
        title: "A synthetic save",
      });
      expect(mac?.lastSeenAt).toEqual(DateTime.makeUnsafe("2026-02-15T00:00:00.000Z"));
      expect(iphone).toEqual({ deviceId: TabsTestLayer.iphone, lastSeenAt: null, lastSave: null });
    }).pipe(Effect.provide(server)),
  );

  it.effect("calls a Zen silent once it is out of touch for longer than silentAfter (#224)", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(takenAt));
      const owner = yield* clientAs("token-owner");
      yield* (yield* clientAs("token-zen-a")).tabs.report({
        params: { id: TabsTestLayer.zenA },
        payload: { takenAt, tabs: [tab("https://example.com/open")] },
      });
      const zenA = Effect.map(owner.tabs.list(), (all) =>
        all.devices.find((entry) => entry.device.id === TabsTestLayer.zenA),
      );
      expect(yield* zenA).toMatchObject({ lastSeenAt: takenAt, silent: false });

      // Exactly `silentAfter` (15 minutes) is not longer than it.
      yield* TestClock.adjust("15 minutes");
      expect((yield* zenA)?.silent).toBe(false);
      yield* TestClock.adjust("1 second");
      expect(yield* zenA).toMatchObject({ lastSeenAt: takenAt, silent: true });

      // Any use of its token is contact: a command poll makes it live again.
      const now = DateTime.formatIso(yield* DateTime.now);
      yield* D1Database.Database.use((db) =>
        db.run(
          D1Database.sql`INSERT INTO api_tokens (user_id, id, device_id, hash, last_used_at)
            VALUES ('owner', 'token-a', ${TabsTestLayer.zenA}, 'hash-a',
              ${now})`,
        ),
      );
      expect((yield* zenA)?.silent).toBe(false);
    }).pipe(Effect.provide(server)),
  );

  it.effect("never calls a device silent that has no snapshot or no heartbeat", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(takenAt));
      const owner = yield* clientAs("token-owner");
      // A Mac agent posts an iPhone's tabs only when they change: a quiet iPhone is not silent.
      yield* owner.tabs.report({
        params: { id: TabsTestLayer.iphone },
        payload: { takenAt, tabs: [tab("https://example.com/phone")] },
      });
      yield* TestClock.adjust("30 days");
      const all = yield* owner.tabs.list();
      expect(all.devices.map((entry) => [entry.device.id, entry.silent])).toEqual([
        [TabsTestLayer.zenA, false],
        [TabsTestLayer.zenB, false],
        [TabsTestLayer.macAgent, false],
        [TabsTestLayer.iphone, false],
      ]);
    }).pipe(Effect.provide(server)),
  );

  it.effect("removes a device with its tabs and commands; only the signed-in user may", () =>
    Effect.gen(function* () {
      const owner = yield* clientAs("token-owner");
      const zenB = yield* clientAs("token-zen-b");
      yield* zenB.tabs.report({
        params: { id: TabsTestLayer.zenB },
        payload: { takenAt, tabs: [tab("https://example.com/b")] },
      });
      yield* owner.devices.sendCommand({
        params: { id: TabsTestLayer.zenB },
        payload: { kind: "close-tab", url: url("https://example.com/b") },
      });

      const refused = yield* zenB.devices
        .remove({ params: { id: TabsTestLayer.zenB } })
        .pipe(Effect.flip);
      expect(refused._tag).toBe("Forbidden");

      yield* owner.devices.remove({ params: { id: TabsTestLayer.zenB } });
      const ids = (yield* owner.devices.list()).map((device) => device.id);
      expect(ids).not.toContain(TabsTestLayer.zenB);
      const tabs = yield* owner.tabs.list();
      expect(tabs.devices.map((entry) => entry.device.id)).not.toContain(TabsTestLayer.zenB);
      const left = yield* D1Database.Database.use((db) =>
        db.all(
          D1Database.sql`SELECT (SELECT COUNT(*) FROM open_tabs WHERE device_id = ${TabsTestLayer.zenB})
            + (SELECT COUNT(*) FROM commands WHERE device_id = ${TabsTestLayer.zenB}) AS n`,
        ),
      );
      expect(left).toEqual([{ n: 0 }]);

      const again = yield* owner.devices
        .remove({ params: { id: TabsTestLayer.zenB } })
        .pipe(Effect.flip);
      expect(again._tag).toBe("NotFound");
    }).pipe(Effect.provide(server)),
  );
});

// Two users (#177): the owner's devices and the member's one Zen. Whatever a user asks about a
// device, a tab or a command of the other, the answer is the one for a thing that does not exist.
describe("tabs and devices of two users", () => {
  it.effect("each user lists their own devices, tabs and activity only", () =>
    Effect.gen(function* () {
      const owner = yield* clientAs("token-owner");
      const member = yield* clientAs("token-member");
      const memberZen = yield* clientAs("token-member-zen");
      yield* memberZen.tabs.report({
        params: { id: TabsTestLayer.memberZen },
        payload: { takenAt, tabs: [tab("https://example.com/member-tab")] },
      });
      yield* (yield* clientAs("token-zen-a")).tabs.report({
        params: { id: TabsTestLayer.zenA },
        payload: { takenAt, tabs: [tab("https://example.com/owner-tab")] },
      });

      const ownerIds = [
        TabsTestLayer.zenA,
        TabsTestLayer.zenB,
        TabsTestLayer.macAgent,
        TabsTestLayer.iphone,
      ];
      expect((yield* owner.devices.list()).map((device) => device.id)).toEqual(ownerIds);
      expect((yield* owner.devices.activity()).map((entry) => entry.deviceId)).toEqual(ownerIds);
      expect((yield* member.devices.list()).map((device) => device.id)).toEqual([
        TabsTestLayer.memberZen,
      ]);
      expect((yield* member.devices.activity()).map((entry) => entry.deviceId)).toEqual([
        TabsTestLayer.memberZen,
      ]);

      const ownerTabs = JSON.stringify(yield* owner.tabs.list());
      expect(ownerTabs).toContain("owner-tab");
      expect(ownerTabs).not.toContain("member");
      const memberTabs = yield* member.tabs.list();
      expect(memberTabs.devices.map((entry) => entry.device.id)).toEqual([TabsTestLayer.memberZen]);
      expect(JSON.stringify(memberTabs)).not.toContain("owner-tab");
    }).pipe(Effect.provide(server)),
  );

  it.effect("answers 404 for another user's device, tabs and commands, and changes nothing", () =>
    Effect.gen(function* () {
      const owner = yield* clientAs("token-owner");
      const member = yield* clientAs("token-member");
      const closeTab = { kind: "close-tab", url: url("https://example.com/member-tab") } as const;
      const theirs = yield* member.devices.sendCommand({
        params: { id: TabsTestLayer.memberZen },
        payload: closeTab,
      });

      const attempts = [
        owner.devices.sendCommand({ params: { id: TabsTestLayer.memberZen }, payload: closeTab }),
        owner.devices.listCommands({ params: { id: TabsTestLayer.memberZen }, query: {} }),
        owner.devices.ackCommand({ params: { id: theirs.id }, payload: { status: "done" } }),
        owner.tabs.report({
          params: { id: TabsTestLayer.memberZen },
          payload: { takenAt, tabs: [] },
        }),
        owner.tabs.archive({
          payload: { deviceId: TabsTestLayer.memberZen, url: url("https://example.com/x") },
        }),
        // And the other way round: a member and the owner's device.
        member.devices.sendCommand({ params: { id: TabsTestLayer.zenA }, payload: closeTab }),
        member.devices.listCommands({ params: { id: TabsTestLayer.zenA }, query: {} }),
      ];
      for (const attempt of attempts) {
        expect(yield* Effect.flip(attempt as Effect.Effect<unknown, unknown>)).toBeInstanceOf(
          Errors.NotFound,
        );
      }

      // The member's command is as it was, and the only one.
      const commands = yield* member.devices.listCommands({
        params: { id: TabsTestLayer.memberZen },
        query: {},
      });
      expect(commands.map((command) => [command.id, command.status])).toEqual([
        [theirs.id, "pending"],
      ]);
    }).pipe(Effect.provide(server)),
  );

  it.effect("a device token of one user is no way into another user's device", () =>
    Effect.gen(function* () {
      const memberZen = yield* clientAs("token-member-zen");
      const error = yield* memberZen.tabs
        .report({ params: { id: TabsTestLayer.zenA }, payload: { takenAt, tabs: [] } })
        .pipe(Effect.flip);
      // Not even 403, which would say the device exists: for this user it does not.
      expect(error).toBeInstanceOf(Errors.NotFound);
      const { devices } = yield* (yield* clientAs("token-owner")).tabs.list();
      expect(devices.find((entry) => entry.device.id === TabsTestLayer.zenA)?.snapshot).toBeNull();
    }).pipe(Effect.provide(server)),
  );
});
