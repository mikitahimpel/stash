import * as ConformanceFixtures from "@stash/contracts-api/conformance-fixtures";
import spec from "@stash/contracts-api/openapi.json" with { type: "json" };
import * as Generate from "@stash/contracts-swift-gen/generate";
import type * as OpenApi from "@stash/contracts-swift-gen/open-api";
import { Console, Effect, FileSystem, Option, Path } from "effect";
import { CliError, Command, Flag } from "effect/cli";

/**
 * `generate [--out <dir>]`: writes the generated Swift and the conformance fixtures into the
 * Swift package (packages/ios/api by default). The generated folders are emptied first, so a type
 * that left the spec leaves the package too.
 */

/** Where the Swift test reads the fixtures (see packages/ios/api/Tests/StashAPITests). */
const fixturesPath = "Tests/StashAPITests/Generated/fixtures.json";

const defaultOut = Effect.gen(function* () {
  const path = yield* Path.Path;
  const here = yield* path.fromFileUrl(new URL(".", import.meta.url));
  return path.resolve(here, "../../../packages/ios/api");
});

const writeFile = (root: string, relative: string, contents: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(root, relative);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFileString(target, contents);
  });

const clearGenerated = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    for (const folder of Generate.generatedFolders) {
      yield* fs.remove(path.join(root, folder), { recursive: true, force: true });
    }
  });

export const generateInto = (root: string) =>
  Effect.gen(function* () {
    const files = yield* Generate.generate(spec as OpenApi.Spec);
    yield* clearGenerated(root);
    for (const file of files) {
      yield* writeFile(root, file.path, file.contents);
    }
    const fixtures = `${JSON.stringify(ConformanceFixtures.fixtures, null, 2)}\n`;
    yield* writeFile(root, fixturesPath, fixtures);
    yield* Console.log(`wrote ${files.length} Swift files and ${fixturesPath} to ${root}`);
  });

const userError = (error: { readonly message: string }) =>
  new CliError.UserError({ cause: error, userMessage: error.message });

export const command = Command.make(
  "generate",
  {
    out: Flag.String("out").pipe(
      Flag.withDescription("The Swift package to write into (default: packages/ios/api)"),
      Flag.optional,
    ),
  },
  ({ out }) =>
    Effect.gen(function* () {
      const root = Option.isSome(out) ? out.value : yield* defaultOut;
      yield* generateInto(root);
    }).pipe(Effect.mapError(userError)),
).pipe(Command.withDescription("Generate the Swift API client from openapi.json"));
