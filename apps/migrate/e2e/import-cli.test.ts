import { spawnSync } from "node:child_process";
import * as Path from "node:path";
import * as CraftTesting from "@stash/migrate-craft/testing";
import * as ZenTesting from "@stash/migrate-zen/testing";
import { describe, expect, it } from "vitest";

// The CLI as `pnpm --filter @stash/migrate import` runs it: `src/main.ts` in its own Node process.
// Only `--dry-run`, so nothing needs the api, env or network. The import itself is tested in
// `@stash/migrate-importer` (`import-command.test.ts`). The fixtures are synthetic.

const appDir = Path.resolve(import.meta.dirname, "..");

const runCli = (args: ReadonlyArray<string>) =>
  spawnSync(process.execPath, ["src/main.ts", ...args], {
    cwd: appDir,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] },
  });

describe("import CLI", () => {
  it("counts a Zen session without sending anything", () => {
    const result = runCli(["--zen", ZenTesting.sessionFixture, "--dry-run", "--batch-size", "3"]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("links: 4\n");
    expect(result.stdout).toContain("batches: 2\n");
    expect(result.stdout).toContain("dry run: nothing sent");
  });

  it("counts a Craft export without sending anything", () => {
    const result = runCli(["--craft", CraftTesting.exportFixture, "--dry-run"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("links: 8\n");
  });

  it("exits with an error for two sources", () => {
    const result = runCli([
      "--zen",
      ZenTesting.sessionFixture,
      "--craft",
      CraftTesting.exportFixture,
      "--dry-run",
    ]);
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain("Pass exactly one of --zen or --craft");
  });
});
