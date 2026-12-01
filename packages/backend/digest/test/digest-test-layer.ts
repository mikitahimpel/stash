import * as LinksRepo from "@stash/backend-links/links-repo";
import * as D1Database from "@stash/backend-platform/d1-database";
import * as Testing from "@stash/backend-platform/testing";
import * as CommandsRepo from "@stash/backend-tabs/commands-repo";
import * as DevicesRepo from "@stash/backend-tabs/devices-repo";
import * as OpenTabsRepo from "@stash/backend-tabs/open-tabs-repo";
import type * as StashConfig from "@stash/backend-platform/stash-config";
import * as Device from "@stash/contracts-domain/device";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as DigestsRepo from "../src/digests-repo.ts";

/** Synthetic devices that exist in every test database. */
export const zen = Device.DeviceId.make("device-zen");
export const iphone = Device.DeviceId.make("device-iphone");
/** A Zen of the second user (`Testing.member`). */
export const memberZen = Device.DeviceId.make("device-member-zen");

/**
 * A fresh in-memory D1 with the schema, the testing users and the synthetic devices, which let
 * Stash control their browser (`Device.mode`).
 */
export const layerDatabase: Layer.Layer<D1Database.Database> = Layer.effectDiscard(
  Effect.gen(function* () {
    const db = yield* D1Database.Database;
    yield* db.batch([
      D1Database.sql`INSERT INTO devices (user_id, id, name, kind, mode)
        VALUES ('owner', ${zen}, 'Synthetic Zen', 'zen', 'control')`,
      D1Database.sql`INSERT INTO devices (user_id, id, name, kind, mode)
        VALUES ('owner', ${iphone}, 'Synthetic iPhone', 'ios', 'control')`,
      D1Database.sql`INSERT INTO devices (user_id, id, name, kind, mode)
        VALUES (${Testing.member.id}, ${memberZen}, 'Synthetic member Zen', 'zen', 'control')`,
    ]);
  }).pipe(Effect.orDie),
).pipe(Layer.provideMerge(Testing.layerDatabase));

/**
 * Records a use of the device's token now (the test clock's), as the auth middleware does on
 * every request: the device is in touch, not silent (`DeviceSilence`). `userId` owns the device.
 */
export const inTouch = (deviceId: Device.DeviceId, userId: string = Testing.owner.id) =>
  Effect.gen(function* () {
    const db = yield* D1Database.Database;
    const now = DateTime.formatIso(yield* DateTime.now);
    yield* db.run(
      D1Database.sql`INSERT INTO api_tokens (id, user_id, device_id, hash, last_used_at)
        VALUES (${`token-${deviceId}`}, ${userId}, ${deviceId}, ${`hash-${deviceId}`}, ${now})
        ON CONFLICT (id) DO UPDATE SET last_used_at = excluded.last_used_at`,
    );
  }).pipe(Effect.orDie);

/**
 * The repos this package uses, over in-memory platform services. Everything runs as the owner
 * unless a test says otherwise (`Testing.as(Testing.member)`).
 */
export const layer = (config: Partial<StashConfig.StashConfig["Service"]> = {}) =>
  Layer.mergeAll(
    DigestsRepo.layer,
    LinksRepo.layer,
    DevicesRepo.layer,
    OpenTabsRepo.layer,
    CommandsRepo.layer,
  ).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        layerDatabase,
        Testing.layerEnrichmentQueue,
        Testing.layerKv,
        Testing.layerLinkEvents,
        Testing.layerCurrentUser(),
        Testing.layerStashConfig(config),
      ),
    ),
  );
