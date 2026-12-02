import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { execFileSync } from "node:child_process";

// End to end: `src/main.ts` in its own Node process, as `pnpm codegen` runs it, writes a Swift
// package's generated folders and fixtures from scratch, and replaces what an earlier run left.

const appDir = new URL("..", import.meta.url);

const runCodegen = (args: ReadonlyArray<string>) =>
  Effect.sync(() =>
    execFileSync(process.execPath, ["src/main.ts", ...args], { cwd: appDir, encoding: "utf8" }),
  );

describe("pnpm codegen", () => {
  it.effect("writes the Swift sources, the conformance table and the fixtures", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const stale = path.join(root, "Sources/StashAPI/Generated/Stale.swift");
      yield* fs.makeDirectory(path.dirname(stale), { recursive: true });
      yield* fs.writeFileString(stale, "// left by an earlier run\n");

      const output = yield* runCodegen(["--out", root]);
      expect(output).toContain(`to ${root}`);

      const models = yield* fs.readFileString(
        path.join(root, "Sources/StashAPI/Generated/Models.swift"),
      );
      expect(models).toContain("public struct Link: Codable, Sendable, Hashable {");
      const endpoints = yield* fs.readFileString(
        path.join(root, "Sources/StashAPI/Generated/Endpoints.swift"),
      );
      expect(endpoints).toContain("public struct LinksClient: Sendable {");
      const table = yield* fs.readFileString(
        path.join(root, "Tests/StashAPITests/Generated/ConformanceRoundTrips.swift"),
      );
      expect(table).toContain('"LinkEvent": { try roundTrip(LinkEvent.self, $0) },');
      const fixtures = JSON.parse(
        yield* fs.readFileString(path.join(root, "Tests/StashAPITests/Generated/fixtures.json")),
      ) as ReadonlyArray<{ readonly schema: string }>;
      expect(fixtures.map(({ schema }) => schema)).toContain("LinkEvent");
      expect(yield* fs.exists(stale)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
