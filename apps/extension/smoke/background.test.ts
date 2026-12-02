import { describe, expect, it } from "@effect/vitest";
import * as SaveAllAndClose from "@stash/ext-capture/save-all-and-close";
import * as SaveCurrentTab from "@stash/ext-capture/save-current-tab";
import * as CommandsPoller from "@stash/ext-device-commands/commands-poller";
import * as Alarms from "@stash/ext-platform/browser-alarms";
import * as Testing from "@stash/ext-platform/testing";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import { existsSync, readFileSync } from "node:fs";
import * as Background from "../entrypoints/background.ts";
import type { UserManifest } from "wxt";
import config from "../wxt.config.ts";

/** The manifest `wxt.config.ts` gives a production build for `browser`. */
const manifestFor = (browser: "firefox" | "safari"): UserManifest => {
  const manifest = config.manifest;
  if (typeof manifest !== "function") throw new Error("Expected a manifest per browser");
  const result = manifest({ browser, manifestVersion: 2, mode: "production", command: "build" });
  if (result instanceof Promise) throw new Error("Expected a synchronous manifest");
  return result;
};

describe("background", () => {
  it.effect("builds its layer on the platform services", () =>
    Effect.scoped(Effect.asVoid(Effect.provide(Effect.void, Background.layer))).pipe(
      Effect.provide(Testing.layer),
    ),
  );

  it.effect("keeps running until interrupted", () =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Background.main(Testing.layer));
      yield* Effect.yieldNow;
      expect(fiber.pollUnsafe()).toBeUndefined();
      yield* Fiber.interrupt(fiber);
    }),
  );

  it.effect("opens the options page on a fresh install", () =>
    Effect.gen(function* () {
      yield* Layer.build(Background.layer);
      const pages = yield* Testing.TestExtensionPages;
      yield* Effect.repeat(Effect.yieldNow, { times: 20 });
      expect(yield* pages.optionsOpened).toBe(0);
      yield* pages.install;
      yield* Effect.repeat(Effect.yieldNow, { times: 20 });
      expect(yield* pages.optionsOpened).toBe(1);
    }).pipe(Effect.scoped, Effect.provide(Testing.layer)),
  );

  it.effect("polls device commands on an alarm", () => {
    const requests: Array<string> = [];
    const platform = Testing.make({
      // Synthetic placeholders, not real tokens.
      config: { apiBaseUrl: "https://api.example.com", deviceToken: "synthetic-token" },
      handler: (request) =>
        Effect.sync(() => {
          requests.push(`${request.method} ${new URL(request.url).pathname}`);
          return request.url.endsWith("/auth/me")
            ? Response.json({ kind: "device", deviceId: "device-1" })
            : Response.json([]);
        }),
    });
    return Effect.gen(function* () {
      yield* Layer.build(Background.layer);
      yield* Effect.repeat(Effect.yieldNow, { times: 20 });
      const alarms = yield* (yield* Alarms.Alarms).list;
      expect(alarms.map((alarm) => alarm.name)).toContain(CommandsPoller.alarmName);
      // Tab sync runs too; only the poller's request is checked here.
      expect(requests).toContain("GET /devices/device-1/commands");
    }).pipe(Effect.scoped, Effect.provide(platform));
  });

  it.effect("runs tab sync: reports the open tabs on start", () =>
    Effect.gen(function* () {
      const reported: Array<string> = [];
      // Synthetic config, tabs and API.
      const platform = Testing.make({
        tabs: [Testing.tab({ id: 1, url: "https://example.com/a" })],
        config: { apiBaseUrl: "https://api.example.com", deviceToken: "synthetic-token" },
        handler: (request) =>
          Effect.sync(() => {
            const path = new URL(request.url).pathname;
            if (path === "/auth/me") return Response.json({ kind: "device", deviceId: "device-1" });
            if (request.method === "PUT") reported.push(`${request.method} ${path}`);
            return request.method === "PUT"
              ? new Response(null, { status: 204 })
              : Response.json([]);
          }),
      });
      const fiber = yield* Effect.forkChild(Background.main(platform));
      yield* Effect.repeat(Effect.yieldNow, { times: 50 });
      expect(reported).toEqual(["PUT /devices/device-1/tabs"]);
      yield* Fiber.interrupt(fiber);
    }),
  );

  it("declares the capture commands, the popup hotkey and a toolbar button", () => {
    const manifest = manifestFor("firefox");
    expect(Object.keys(manifest.commands ?? {})).toContain(SaveCurrentTab.commandName);
    expect(Object.keys(manifest.commands ?? {})).toContain(SaveAllAndClose.commandName);
    // The browser's own command opens the toolbar popup, which WXT builds from this entrypoint.
    expect(manifest.commands?.["_execute_browser_action"]?.suggested_key).toEqual({
      default: "Alt+Shift+A",
    });
    expect(manifest.browser_action).toEqual({
      default_title: "Stash",
      default_icon: { 16: "icon/16.png", 32: "icon/32.png" },
    });
    // Every icon the manifest names is a file `scripts/icons.ts` drew into `public/`.
    expect(Object.keys(manifest.icons ?? {})).toEqual(["16", "32", "48", "96", "128"]);
    for (const file of Object.values(manifest.icons ?? {})) {
      expect(existsSync(new URL(`../public/${file}`, import.meta.url)), file).toBe(true);
    }
    expect(existsSync(new URL("../entrypoints/popup/index.html", import.meta.url))).toBe(true);
  });

  it.effect("the capture hotkey saves the current tab through the API", () => {
    const sent: Array<string> = [];
    const handler = (request: HttpClientRequest.HttpClientRequest) =>
      Effect.sync(() => {
        // Tab sync and the commands poller call the API too; only the save is checked here.
        if (request.method === "POST") sent.push(`${request.method} ${request.url}`);
        return new Response(null, { status: 503 });
      });
    const wait = Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 10)));
    return Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(Background.layer);
        yield* wait;
        yield* (yield* Testing.TestCommands).trigger(SaveCurrentTab.commandName);
        const deadline = Date.now() + 5_000;
        while (sent.length === 0 && Date.now() < deadline) yield* wait;
        expect(sent).toEqual(["POST https://api.example.com/links"]);
      }),
    ).pipe(
      Effect.provide(
        Testing.make({
          tabs: [Testing.tab({ id: 1, active: true })],
          // Synthetic placeholders, not real values.
          config: { apiBaseUrl: "https://api.example.com", deviceToken: "synthetic-token" },
          handler,
        }),
      ),
    );
  });

  it("the save-all confirm page is a WXT entrypoint", () => {
    const name = Background.saveAllConfirmPage.replace(/^\/(.*)\.html$/, "$1");
    expect(existsSync(new URL(`../entrypoints/${name}/index.html`, import.meta.url))).toBe(true);
  });

  it.effect("the save-all hotkey opens the confirm popup and closes nothing", () => {
    const tabs = [Testing.tab({ id: 1, active: true })];
    return Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(Background.layer);
        yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        yield* (yield* Testing.TestCommands).trigger(SaveAllAndClose.commandName);
        yield* Effect.repeat(Effect.yieldNow, { times: 20 });
        const testTabs = yield* Testing.TestTabs;
        expect(yield* testTabs.popups).toEqual([Background.saveAllConfirmPage]);
        expect(yield* testTabs.all).toEqual(tabs);
      }),
    ).pipe(Effect.provide(Testing.make({ tabs })));
  });

  it.effect("in Safari, reports the open tabs and does nothing else", () =>
    Effect.gen(function* () {
      const requests: Array<string> = [];
      // Synthetic config, tabs and API.
      const platform = Testing.make({
        tabs: [Testing.tab({ id: 1, url: "https://example.com/a" })],
        config: { apiBaseUrl: "https://api.example.com", deviceToken: "synthetic-token" },
        handler: (request) =>
          Effect.sync(() => {
            const path = new URL(request.url).pathname;
            requests.push(`${request.method} ${path}`);
            if (path === "/auth/me") return Response.json({ kind: "device", deviceId: "device-1" });
            return new Response(null, { status: 204 });
          }),
      });
      yield* Layer.build(Background.safariLayer).pipe(Effect.provide(platform));
      yield* Effect.repeat(Effect.yieldNow, { times: 50 });
      expect(requests).toEqual(["GET /auth/me", "PUT /devices/device-1/tabs"]);
    }).pipe(Effect.scoped),
  );

  it("the Safari manifest asks the iPhone app for its token and has no pages or hotkeys", () => {
    const manifest = manifestFor("safari");
    expect(manifest.permissions).toContain("nativeMessaging");
    expect(manifest.permissions).toContain("tabs");
    expect(manifest.permissions).not.toContain("contextualIdentities");
    expect(manifest.commands).toBeUndefined();
    expect(manifest.browser_action).toBeUndefined();
    expect(manifest.browser_specific_settings).toBeUndefined();
    for (const page of ["popup", "options", "save-all-and-close"]) {
      const html = readFileSync(new URL(`../entrypoints/${page}/index.html`, import.meta.url));
      expect(String(html), page).toContain(`<meta name="manifest.exclude" content="['safari']" />`);
    }
    expect(manifestFor("firefox").permissions).not.toContain("nativeMessaging");
  });
});
