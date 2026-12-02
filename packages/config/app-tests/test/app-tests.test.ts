import { describe, expect, it } from "vitest";
import * as AppTests from "../src/app-tests.ts";

// A synthetic `apps/` tree: every file is `[app/path, source]`, and the app's other files exist
// only by name.

const otherFiles = ["web/public/favicon.svg", "web/public", "api/migrations", "api/src"];

const repoOf = (files: ReadonlyArray<readonly [string, string]>): AppTests.Repo => {
  const appFiles = files.map(([path, source]) => {
    const [app = "", ...rest] = path.split("/");
    return { app, path: rest.join("/"), source };
  });
  const names = new Set([...files.map(([path]) => path), ...otherFiles]);
  return { files: appFiles, exists: (app, path) => names.has(`${app}/${path}`) };
};

const problems = (files: ReadonlyArray<readonly [string, string]>) =>
  AppTests.check(repoOf(files)).map(({ file, message }) => `${file}: ${message}`);

describe("where tests live", () => {
  it("rejects a test outside smoke/ and e2e/", () => {
    const found = problems([["api/test/queue-handler.test.ts", ""]]);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("apps/api/test/queue-handler.test.ts: a test in apps/");
    expect(found[0]).toContain("apps/api/smoke/ or apps/api/e2e/");
  });

  it("rejects spec files and tests next to the code too", () => {
    const found = problems([
      ["web/src/main.spec.ts", ""],
      ["mcp/src/worker.test.ts", ""],
    ]);
    expect(found).toHaveLength(2);
  });

  it("leaves other files of the app alone", () => {
    expect(problems([["api/src/worker.ts", 'import "./smoke-routes.ts";']])).toEqual([]);
  });

  it("rejects a Vitest config that includes anything but smoke/ and e2e/", () => {
    const config = 'include: ["smoke/**/*.test.ts", "src/**/*.check.ts"],';
    const found = problems([["api/vitest.config.ts", config]]);
    expect(found).toEqual([expect.stringContaining('Vitest includes "src/**/*.check.ts"')]);
  });
});

describe("smoke tests", () => {
  it("accept a test that imports an entry", () => {
    const source = 'import Worker from "../src/web-worker.ts";';
    expect(problems([["web/smoke/web-worker.test.ts", source]])).toEqual([]);
  });

  it("accept an entry under a folder pattern, and a dynamic import", () => {
    const source = 'const background = await import("../entrypoints/background.ts");';
    expect(problems([["extension/smoke/background.test.ts", source]])).toEqual([]);
  });

  it("accept a test that checks the app's own files by path", () => {
    const fromTest = 'const dir = Path.resolve(import.meta.dirname, "../migrations");';
    const fromRoot = 'readFileSync(Path.join(appDir, "public", "/favicon.svg"));';
    expect(problems([["api/smoke/d1-schema.test.ts", fromTest]])).toEqual([]);
    expect(problems([["web/smoke/icons.test.ts", fromRoot]])).toEqual([]);
  });

  it("reject a test that imports app code other than an entry", () => {
    const source = 'import * as ApiLayer from "../src/api-layer.ts";';
    const found = problems([["api/smoke/api-layer.test.ts", source]]);
    expect(found[0]).toContain("imports src/api-layer.ts, which is not an entry of apps/api");
    expect(found[0]).toContain("(entries: src/worker.ts)");
  });

  it("reject the same import from a helper in the folder", () => {
    const source = 'export { layer } from "../src/queue-handler.ts";';
    expect(problems([["api/smoke/helper.ts", source]])).toEqual([
      expect.stringContaining("imports src/queue-handler.ts"),
    ]);
  });

  it("allow type-only imports and helpers of the same folder", () => {
    const source = [
      'import type { WorkerEnv } from "../src/worker-env.ts";',
      'import * as Stub from "./cloudflare-workers-stub.ts";',
      'const { default: worker } = await import("../src/worker.ts");',
    ].join("\n");
    expect(problems([["mcp/smoke/worker.test.ts", source]])).toEqual([]);
  });

  it("reject a test that reaches neither an entry nor a file of the app", () => {
    const source = 'import * as Link from "@stash/contracts-domain/link";\nit("parses", () => {});';
    expect(problems([["api/smoke/link.test.ts", source]])).toEqual([
      expect.stringContaining("a smoke test loads an entry of apps/api (src/worker.ts)"),
    ]);
  });

  it("do not count node_modules or the test folders as the app's files", () => {
    const source = '"node_modules/@stash/web-ui"; "smoke"; ".."';
    expect(problems([["web/smoke/kit.test.ts", source]])).toHaveLength(1);
  });

  it("name an app without entries as such", () => {
    const source = 'import * as Thing from "../src/thing.ts";';
    expect(problems([["new-app/smoke/thing.test.ts", source]])[0]).toContain("(entries: none)");
  });
});

describe("end-to-end tests", () => {
  it("accept a test that starts a process", () => {
    const source = 'import { spawn } from "node:child_process";';
    expect(problems([["api/e2e/local-dev.test.ts", source]])).toEqual([]);
  });

  it("accept a test that drives a browser", () => {
    const source = 'import { chromium } from "playwright";';
    expect(problems([["web/e2e/sign-in.test.ts", source]])).toEqual([]);
  });

  it("reject a test that starts nothing", () => {
    const source = 'import Worker from "../src/web-worker.ts";';
    expect(problems([["web/e2e/web-worker.test.ts", source]])).toEqual([
      expect.stringContaining("an end-to-end test starts the app as its own process"),
    ]);
  });
});

describe("Swift", () => {
  const uiTest = [
    "import XCTest",
    "final class SignInUITests: XCTestCase {",
    "  func testSignIn() { let app = XCUIApplication(); app.launch() }",
    "}",
  ].join("\n");

  it("accepts a UI test in e2e/ that launches the app", () => {
    expect(problems([["ios/e2e/SignInUITests.swift", uiTest]])).toEqual([]);
  });

  it("rejects a test anywhere else in the app", () => {
    const unit = "@testable import App\nimport Testing\n@Test func saves() {}";
    const found = problems([
      ["ios/AppTests/QueueTests.swift", unit],
      ["ios/smoke/SignInUITests.swift", uiTest],
    ]);
    expect(found).toHaveLength(2);
    expect(found[0]).toContain("packages/ios/<package>/Tests");
  });

  it("rejects a test case in e2e/ that does not launch the app", () => {
    const source = "import XCTest\nfinal class QueueTests: XCTestCase {}";
    expect(problems([["ios/e2e/QueueTests.swift", source]])).toEqual([
      expect.stringContaining("launches the built app with XCUIApplication"),
    ]);
  });

  it("rejects @testable import in e2e/", () => {
    const source = `@testable import App\n${uiTest}`;
    expect(problems([["ios/e2e/SignInUITests.swift", source]])).toEqual([
      expect.stringContaining("@testable import loads the app's code"),
    ]);
  });

  it("leaves the app's own Swift alone", () => {
    const source = "import SwiftUI\n@main struct StashApp: App {}";
    expect(problems([["ios/App/StashApp.swift", source]])).toEqual([]);
  });
});
