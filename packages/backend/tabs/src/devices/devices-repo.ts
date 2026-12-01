import * as D1Database from "@stash/backend-platform/d1-database";
import * as Security from "@stash/contracts-api/security";
import * as Device from "@stash/contracts-domain/device";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** The `devices` table: the current user's devices (`CurrentUser`), and nobody else's. */
export class DevicesRepo extends Context.Service<
  DevicesRepo,
  {
    readonly findById: (
      id: Device.DeviceId,
    ) => Effect.Effect<
      Option.Option<Device.Device>,
      D1Database.DatabaseError,
      Security.CurrentUser
    >;
    /** Oldest first. */
    readonly list: Effect.Effect<
      ReadonlyArray<Device.Device>,
      D1Database.DatabaseError,
      Security.CurrentUser
    >;
    readonly insert: (
      device: Device.Device,
    ) => Effect.Effect<void, D1Database.DatabaseError, Security.CurrentUser>;
    /** Sets the device's mode: the device as it is now, or `None` when it is not the user's. */
    readonly setMode: (
      id: Device.DeviceId,
      mode: Device.DeviceMode,
    ) => Effect.Effect<
      Option.Option<Device.Device>,
      D1Database.DatabaseError,
      Security.CurrentUser
    >;
    /**
     * Removes the device. Its tokens, open tabs, commands and pairings go with it (the foreign
     * keys cascade), and its saved links stay without a source device. `false` when it is not
     * the user's.
     */
    readonly remove: (
      id: Device.DeviceId,
    ) => Effect.Effect<boolean, D1Database.DatabaseError, Security.CurrentUser>;
    /** What each device did last, oldest device first. */
    readonly activity: Effect.Effect<
      ReadonlyArray<Contact>,
      D1Database.DatabaseError,
      Security.CurrentUser
    >;
  }
>()("@stash/backend-tabs/DevicesRepo") {}

const deviceColumns = "id, name, kind, mode, created_at AS createdAt";

/**
 * What a device did last: its `Device.DeviceActivity`, with its kind and the time of its tabs
 * snapshot, which tell whether it went silent (`device-silence.ts`).
 */
export interface Contact extends Device.DeviceActivity {
  readonly kind: Device.DeviceKind;
  readonly tabsTakenAt: DateTime.Utc | null;
}

const ActivityRow = Schema.Struct({
  deviceId: Device.DeviceId,
  kind: Device.DeviceKind,
  tokenUsedAt: Schema.NullOr(Schema.String),
  tabsTakenAt: Schema.NullOr(Schema.String),
  lastSaveAt: Schema.NullOr(Schema.String),
  linkId: Schema.NullOr(Schema.String),
  url: Schema.NullOr(Schema.String),
  title: Schema.NullOr(Schema.String),
});

// The latest of the device's token uses (`api_tokens.last_used_at`, written by the auth
// middleware), its tabs snapshot and its last save. A save whose link was deleted since still
// counts as contact, but has no link to show.
const activitySql = `SELECT d.id AS deviceId, d.kind AS kind,
    (SELECT MAX(t.last_used_at) FROM api_tokens t WHERE t.device_id = d.id) AS tokenUsedAt,
    d.tabs_taken_at AS tabsTakenAt, d.last_save_at AS lastSaveAt,
    l.id AS linkId, l.url AS url, l.title AS title
  FROM devices d LEFT JOIN links l ON l.id = d.last_save_link_id AND l.user_id = d.user_id
  WHERE d.user_id = ?
  ORDER BY d.created_at, d.rowid`;

const toActivity = (row: typeof ActivityRow.Type): Contact => {
  // ISO 8601 UTC strings sort as text.
  const seen = [row.tokenUsedAt, row.tabsTakenAt, row.lastSaveAt]
    .filter((at): at is string => at !== null)
    .sort()
    .at(-1);
  return {
    deviceId: row.deviceId,
    kind: row.kind,
    tabsTakenAt: row.tabsTakenAt === null ? null : DateTime.makeUnsafe(row.tabsTakenAt),
    lastSeenAt: seen === undefined ? null : DateTime.makeUnsafe(seen),
    lastSave:
      row.lastSaveAt === null || row.linkId === null || row.url === null
        ? null
        : {
            at: DateTime.makeUnsafe(row.lastSaveAt),
            linkId: row.linkId,
            url: row.url,
            title: row.title,
          },
  };
};

export const make = Effect.gen(function* () {
  const db = yield* D1Database.Database;
  const provide = Effect.provideService(D1Database.Database, db);
  const currentUser = Effect.service(Security.CurrentUser);
  return DevicesRepo.of({
    findById: (id) =>
      Effect.flatMap(currentUser, (user) =>
        D1Database.queryFirst(Device.Device)(
          D1Database.statement(
            `SELECT ${deviceColumns} FROM devices WHERE id = ? AND user_id = ?`,
            id,
            user.id,
          ),
        ).pipe(provide),
      ),
    list: Effect.flatMap(currentUser, (user) =>
      D1Database.query(Device.Device)(
        D1Database.statement(
          `SELECT ${deviceColumns} FROM devices WHERE user_id = ? ORDER BY created_at, rowid`,
          user.id,
        ),
      ).pipe(provide),
    ),
    remove: (id) =>
      Effect.flatMap(currentUser, (user) =>
        db.run(D1Database.sql`DELETE FROM devices WHERE id = ${id} AND user_id = ${user.id}`),
      ).pipe(Effect.map((result) => result.changes > 0)),
    activity: Effect.flatMap(currentUser, (user) =>
      D1Database.query(ActivityRow)(D1Database.statement(activitySql, user.id)).pipe(
        provide,
        Effect.map((rows) => rows.map(toActivity)),
      ),
    ),
    insert: (device) =>
      Effect.flatMap(currentUser, (user) =>
        db.run(
          D1Database.sql`INSERT INTO devices (id, user_id, name, kind, mode, created_at)
            VALUES (${device.id}, ${user.id}, ${device.name}, ${device.kind}, ${device.mode},
              ${DateTime.formatIso(device.createdAt)})`,
        ),
      ).pipe(Effect.asVoid),
    setMode: (id, mode) =>
      Effect.flatMap(currentUser, (user) =>
        D1Database.queryFirst(Device.Device)(
          D1Database.statement(
            `UPDATE devices SET mode = ? WHERE id = ? AND user_id = ? RETURNING ${deviceColumns}`,
            mode,
            id,
            user.id,
          ),
        ).pipe(provide),
      ),
  });
});

/** The repo over the D1 `Database`. */
export const layer: Layer.Layer<DevicesRepo, never, D1Database.Database> =
  Layer.effect(DevicesRepo)(make);
