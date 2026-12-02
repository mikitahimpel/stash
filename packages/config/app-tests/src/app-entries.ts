// The entries of each app: the files a runtime, a build tool or the deploy loads directly. A test
// in an app may import these and nothing else of the app's code (see `app-tests.ts`). A pattern
// ending in `/**` stands for every file under that folder.
//
// An app that is missing here may not import any of its own code from a test. Add its entries
// when it gets its first smoke test.

export const entries: Readonly<Record<string, ReadonlyArray<string>>> = {
  api: ["src/worker.ts"],
  codegen: ["src/main.ts"],
  // WXT builds every file under `entrypoints/`, from `wxt.config.ts`.
  extension: ["entrypoints/**", "wxt.config.ts"],
  "mac-agent": ["src/main.ts"],
  mcp: ["src/worker.ts"],
  migrate: ["src/main.ts"],
  // `scripts/build-memo.ts` is what the root `alchemy.run.ts` reads to decide when to rebuild.
  web: ["src/main.ts", "src/web-worker.ts", "vite.config.ts", "scripts/build-memo.ts"],
};

/** Whether `path` (relative to the app) is one of `app`'s entries. */
export const isEntry = (app: string, path: string): boolean =>
  (entries[app] ?? []).some((pattern) =>
    pattern.endsWith("/**") ? path.startsWith(pattern.slice(0, -2)) : path === pattern,
  );
