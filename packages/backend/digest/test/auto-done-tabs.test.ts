import { describe, expect, it } from "@effect/vitest";
import * as LinksRepo from "@stash/backend-links/links-repo";
import * as SaveLinksBatch from "@stash/backend-links/save-links-batch";
import * as CommandsRepo from "@stash/backend-tabs/commands-repo";
import * as D1Database from "@stash/backend-platform/d1-database";
import * as OpenTabsRepo from "@stash/backend-tabs/open-tabs-repo";
import type * as Device from "@stash/contracts-domain/device";
import * as Link from "@stash/contracts-domain/link";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import * as AutoDoneTabs from "../src/auto-done-tabs.ts";
import * as DigestTestLayer from "./digest-test-layer.ts";

const url = (value: string) => Link.Url.make(value);
const openedAt = DateTime.makeUnsafe("2026-03-01T09:00:00.000Z");
const day = 24 * 60 * 60 * 1000;

/** Reports a snapshot with the tabs, each opened at its time, as of `openedAt`. */
const report = (
  deviceId: Device.DeviceId,
  tabs: ReadonlyArray<{ readonly url: string; readonly openedAt: DateTime.Utc | null }>,
) =>
  OpenTabsRepo.OpenTabsRepo.use((repo) =>
    repo.replace(
      deviceId,
      openedAt,
      tabs.map((tab) => ({
        url: url(tab.url),
        title: `Tab ${tab.url}`,
        openedAt: tab.openedAt,
        lastSeenAt: openedAt,
      })),
    ),
  );

const pendingUrls = (deviceId: Device.DeviceId) =>
  CommandsRepo.CommandsRepo.use((repo) => repo.listByDevice(deviceId, "pending")).pipe(
    Effect.map((commands) => commands.map((command) => command.payload.url)),
  );

const linkStatuses = LinksRepo.LinksRepo.use((repo) => repo.list({ limit: 100 })).pipe(
  Effect.map((links) =>
    Object.fromEntries(links.map(({ link }) => [link.url, link.status] as const)),
  ),
);

/** Auto-done as the cron runs it, with the Zen in touch (not silent) at the time it runs. */
const autoDone = () =>
  Effect.andThen(DigestTestLayer.inTouch(DigestTestLayer.zen), AutoDoneTabs.autoDoneTabs());

describe("autoDoneTabs", () => {
  it.effect("marks Zen tabs done only once they are older than archiveAfterDays", () =>
    Effect.gen(function* () {
      yield* report(DigestTestLayer.zen, [
        { url: "https://example.com/old", openedAt },
        { url: "https://example.com/newer", openedAt: DateTime.add(openedAt, { days: 1 }) },
      ]);

      // Exactly 30 days old is not older than 30 days.
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 30 * day);
      expect(yield* autoDone()).toBe(0);
      expect(yield* pendingUrls(DigestTestLayer.zen)).toEqual([]);
      expect(yield* linkStatuses).toEqual({});

      yield* TestClock.adjust("1 millis");
      expect(yield* autoDone()).toBe(1);
      expect(yield* pendingUrls(DigestTestLayer.zen)).toEqual(["https://example.com/old"]);
      expect(yield* linkStatuses).toEqual({ "https://example.com/old": "done" });

      // A day later the second tab is stale too. The first still waits for its device to close it.
      yield* TestClock.adjust("1 day");
      expect(yield* autoDone()).toBe(1);
      expect(yield* pendingUrls(DigestTestLayer.zen)).toEqual([
        "https://example.com/old",
        "https://example.com/newer",
      ]);
      expect(yield* linkStatuses).toEqual({
        "https://example.com/old": "done",
        "https://example.com/newer": "done",
      });
    }).pipe(Effect.provide(DigestTestLayer.layer())),
  );

  it.effect("follows the configured threshold", () =>
    Effect.gen(function* () {
      yield* report(DigestTestLayer.zen, [{ url: "https://example.com/week", openedAt }]);
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 7 * day);
      expect(yield* autoDone()).toBe(0);
      yield* TestClock.adjust("1 second");
      expect(yield* autoDone()).toBe(1);
    }).pipe(Effect.provide(DigestTestLayer.layer({ archiveAfterDays: 7 }))),
  );

  it.effect("ignores devices that are not Zen", () =>
    Effect.gen(function* () {
      yield* report(DigestTestLayer.iphone, [{ url: "https://example.com/phone", openedAt }]);
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 365 * day);
      expect(yield* autoDone()).toBe(0);
      expect(yield* pendingUrls(DigestTestLayer.iphone)).toEqual([]);
    }).pipe(Effect.provide(DigestTestLayer.layer())),
  );

  it.effect("leaves a view-only device alone: nothing done, nothing closed (#196)", () =>
    Effect.gen(function* () {
      const db = yield* D1Database.Database;
      yield* db.run(
        D1Database.sql`UPDATE devices SET mode = 'view' WHERE id = ${DigestTestLayer.zen}`,
      );
      yield* report(DigestTestLayer.zen, [{ url: "https://example.com/old", openedAt }]);
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 365 * day);
      expect(yield* autoDone()).toBe(0);
      expect(yield* pendingUrls(DigestTestLayer.zen)).toEqual([]);
      expect(yield* linkStatuses).toEqual({});
    }).pipe(Effect.provide(DigestTestLayer.layer())),
  );

  it.effect("leaves a silent device alone: its snapshot may be out of date (#224)", () =>
    Effect.gen(function* () {
      yield* report(DigestTestLayer.zen, [{ url: "https://example.com/old", openedAt }]);
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt));
      yield* DigestTestLayer.inTouch(DigestTestLayer.zen);
      // Not in touch for 31 days: the Zen is silent.
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 31 * day);
      expect(yield* AutoDoneTabs.autoDoneTabs()).toBe(0);
      expect(yield* pendingUrls(DigestTestLayer.zen)).toEqual([]);
      expect(yield* linkStatuses).toEqual({});
    }).pipe(Effect.provide(DigestTestLayer.layer())),
  );

  it.effect("uses lastSeenAt when the tab has no openedAt", () =>
    Effect.gen(function* () {
      yield* report(DigestTestLayer.zen, [{ url: "https://example.com/unknown", openedAt: null }]);
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 31 * day);
      expect(yield* autoDone()).toBe(1);
    }).pipe(Effect.provide(DigestTestLayer.layer())),
  );

  it.effect("keeps the status of a link that was already seen", () =>
    Effect.gen(function* () {
      const [saved] = yield* SaveLinksBatch.saveLinks({ kind: "user" }, [
        { url: url("https://example.com/read") },
      ]);
      yield* LinksRepo.LinksRepo.use((repo) => repo.update(saved!.id, { status: "seen" }));
      yield* report(DigestTestLayer.zen, [{ url: "https://example.com/read", openedAt }]);
      yield* TestClock.setTime(DateTime.toEpochMillis(openedAt) + 31 * day);

      expect(yield* autoDone()).toBe(1);
      expect(yield* linkStatuses).toEqual({ "https://example.com/read": "seen" });
      expect(yield* pendingUrls(DigestTestLayer.zen)).toEqual(["https://example.com/read"]);
    }).pipe(Effect.provide(DigestTestLayer.layer())),
  );
});
