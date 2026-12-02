import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Storage from "../src/browser-storage.ts";
import * as ExtensionConfig from "../src/extension-config.ts";
import * as Testing from "../src/testing.ts";

// Synthetic placeholder, not a real token.
const deviceToken = "synthetic-device-token";

const run = <A, E>(
  effect: Effect.Effect<A, E, ExtensionConfig.ExtensionConfig | Storage.Storage>,
  initial: Record<string, unknown> = {},
) =>
  effect.pipe(
    Effect.provide(
      ExtensionConfig.layer.pipe(Layer.provideMerge(Testing.layerStorage({ initial }))),
    ),
  );

describe("ExtensionConfig", () => {
  it.effect("fails with Missing before anything is saved", () =>
    run(
      Effect.gen(function* () {
        const error = yield* Effect.flip((yield* ExtensionConfig.ExtensionConfig).get);
        expect(error).toMatchObject({ _tag: "ConfigError", reason: "Missing" });
      }),
    ),
  );

  it.effect("saves trimmed values and reads them back", () =>
    run(
      Effect.gen(function* () {
        const config = yield* ExtensionConfig.ExtensionConfig;
        yield* config.set({
          apiBaseUrl: " https://api.example.com ",
          deviceToken: Redacted.make(` ${deviceToken} `),
        });
        const saved = yield* config.get;
        expect(saved.apiBaseUrl.href).toBe("https://api.example.com/");
        expect(Redacted.value(saved.deviceToken)).toBe(deviceToken);
        expect(String(saved.deviceToken)).not.toContain(deviceToken);

        const stored = yield* (yield* Storage.Storage).get(ExtensionConfig.storageKey);
        expect(stored).toEqual(Option.some({ apiBaseUrl: "https://api.example.com", deviceToken }));

        yield* config.clear;
        expect(yield* Effect.flip(config.get)).toMatchObject({ reason: "Missing" });
      }),
    ),
  );

  it.effect("rejects invalid values without saving them", () =>
    run(
      Effect.gen(function* () {
        const config = yield* ExtensionConfig.ExtensionConfig;
        for (const apiBaseUrl of ["ftp://api.example.com", "not a url", ""]) {
          const error = yield* Effect.flip(
            config.set({ apiBaseUrl, deviceToken: Redacted.make(deviceToken) }),
          );
          expect(error).toMatchObject({ _tag: "ConfigError", reason: "Invalid" });
        }
        const empty = yield* Effect.flip(
          config.set({ apiBaseUrl: "https://api.example.com", deviceToken: Redacted.make(" ") }),
        );
        expect(empty).toMatchObject({ reason: "Invalid" });
        expect(yield* Effect.flip(config.get)).toMatchObject({ reason: "Missing" });
      }),
    ),
  );

  it.effect("fails with Invalid when storage holds a broken value", () =>
    run(
      Effect.gen(function* () {
        const error = yield* Effect.flip((yield* ExtensionConfig.ExtensionConfig).get);
        expect(error).toMatchObject({ _tag: "ConfigError", reason: "Invalid" });
      }),
      { [ExtensionConfig.storageKey]: { apiBaseUrl: 42 } },
    ),
  );
});

describe("ExtensionConfig.layerHostApp", () => {
  const runHostApp = <A, E>(
    effect: Effect.Effect<A, E, ExtensionConfig.ExtensionConfig | Testing.TestHostApp>,
    answer: unknown,
  ) =>
    effect.pipe(
      Effect.provide(
        ExtensionConfig.layerHostApp.pipe(Layer.provideMerge(Testing.layerHostApp(() => answer))),
      ),
    );

  it.effect("asks the host app on every get and reads its token", () =>
    runHostApp(
      Effect.gen(function* () {
        const config = yield* ExtensionConfig.ExtensionConfig;
        const first = yield* config.get;
        yield* config.get;
        expect(first.apiBaseUrl.href).toBe("https://stash.example.com/api");
        expect(Redacted.value(first.deviceToken)).toBe(deviceToken);
        const messages = yield* (yield* Testing.TestHostApp).messages;
        expect(messages).toEqual([ExtensionConfig.hostAppRequest, ExtensionConfig.hostAppRequest]);
      }),
      { state: "signed-in", apiBaseUrl: "https://stash.example.com/api", deviceToken },
    ),
  );

  it.effect("fails with Missing while the app is signed out", () =>
    runHostApp(
      Effect.gen(function* () {
        const error = yield* Effect.flip((yield* ExtensionConfig.ExtensionConfig).get);
        expect(error).toMatchObject({ _tag: "ConfigError", reason: "Missing" });
      }),
      { state: "signed-out" },
    ),
  );

  it.effect("fails with Invalid on an answer it doesn't know", () =>
    runHostApp(
      Effect.gen(function* () {
        const error = yield* Effect.flip((yield* ExtensionConfig.ExtensionConfig).get);
        expect(error).toMatchObject({ _tag: "ConfigError", reason: "Invalid" });
      }),
      { state: "signed-in", apiBaseUrl: "ftp://stash.example.com", deviceToken },
    ),
  );

  it.effect("leaves the config to the app: set fails with Managed, clear does nothing", () =>
    runHostApp(
      Effect.gen(function* () {
        const config = yield* ExtensionConfig.ExtensionConfig;
        const error = yield* Effect.flip(
          config.set({
            apiBaseUrl: "https://other.example.com/api",
            deviceToken: Redacted.make(deviceToken),
          }),
        );
        expect(error).toMatchObject({ _tag: "ConfigError", reason: "Managed" });
        yield* config.clear;
        expect((yield* config.get).apiBaseUrl.host).toBe("stash.example.com");
      }),
      { state: "signed-in", apiBaseUrl: "https://stash.example.com/api", deviceToken },
    ),
  );
});
